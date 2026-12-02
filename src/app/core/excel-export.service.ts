import { Injectable } from '@angular/core';
import type { Workbook } from 'exceljs';
import { appDateParts, appFileTimestamp } from './app-date';

/**
 * How a column's values are written:
 * - `text`: always a string, in a column formatted as Text (`@`), so Employee IDs, phone numbers,
 *   IMEIs and serials keep their leading zeros and never turn into 1.23E+14.
 * - `number`: a real number (falls back to text if the value isn't numeric).
 * - `date`: a real Excel date showing the Egypt (Africa/Cairo) wall-clock time as dd/mm/yyyy hh:mm.
 * - `bool`: Yes / No.
 * Empty values (null, undefined, blank strings) always stay empty cells.
 */
export type ExcelCellType = 'text' | 'number' | 'date' | 'bool';

export interface ExcelColumn<T> {
  header: string;
  value: (row: T) => unknown;
  /** In characters; DEFAULT_COLUMN_WIDTH when left out. */
  width?: number;
  /** `text` when left out. */
  type?: ExcelCellType;
}

export type ExcelCellValue = string | number | Date | null;

export const DEFAULT_COLUMN_WIDTH = 16;
export const EXCEL_DATE_FORMAT = 'dd/mm/yyyy hh:mm';
export const EXCEL_HEADER_FILL = 'FF35B77C';
export const EXCEL_HEADER_FONT_COLOR = 'FFFFFFFF';

type ExcelJsModule = typeof import('exceljs');

/** exceljs is loaded on first export only, so it stays out of the initial bundle. */
export async function loadExcelJs(): Promise<ExcelJsModule> {
  const mod: any = await import('exceljs');
  return (mod.default ?? mod) as ExcelJsModule;
}

/** `AssetHub_Devices_2026-10-26_1200.xlsx`, with the time in Egypt time. */
export function exportFileName(name: string, now: Date = new Date()): string {
  return `AssetHub_${name}_${appFileTimestamp(now)}.xlsx`;
}

function isEmpty(value: unknown): boolean {
  return value === null || value === undefined || (typeof value === 'string' && value.trim() === '');
}

/** Converts one value to what is written in the cell, following the column type. */
export function toCellValue(value: unknown, type: ExcelCellType = 'text'): ExcelCellValue {
  if (isEmpty(value)) return null;

  switch (type) {
    case 'bool':
      if (typeof value === 'string') {
        const text = value.trim().toLowerCase();
        if (text === 'true') return 'Yes';
        if (text === 'false') return 'No';
        return value;
      }
      return value ? 'Yes' : 'No';

    case 'number': {
      const n = typeof value === 'number' ? value : Number(String(value).trim());
      return Number.isFinite(n) ? n : String(value);
    }

    case 'date': {
      // The wall-clock time in Cairo, stored as if it were UTC: Excel dates have no time zone,
      // and exceljs writes a Date by its UTC parts.
      const p = appDateParts(value as string | Date);
      return p ? new Date(Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute)) : null;
    }

    default:
      return String(value);
  }
}

/** Builds the workbook: one sheet with a styled, frozen, filterable header row and one row per item. */
export function buildWorkbook<T>(
  excel: ExcelJsModule,
  sheetName: string,
  columns: ExcelColumn<T>[],
  rows: T[]
): Workbook {
  const workbook = new excel.Workbook();
  workbook.creator = 'AssetHub';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet(sheetName, {
    views: [{ state: 'frozen', xSplit: 0, ySplit: 1 }]
  });

  sheet.columns = columns.map(column => ({
    header: column.header,
    width: column.width ?? DEFAULT_COLUMN_WIDTH,
    style: (column.type ?? 'text') === 'text' ? { numFmt: '@' } : column.type === 'date' ? { numFmt: EXCEL_DATE_FORMAT } : {}
  }));

  for (const row of rows) {
    sheet.addRow(columns.map(column => toCellValue(column.value(row), column.type)));
  }

  const header = sheet.getRow(1);
  header.font = { bold: true, color: { argb: EXCEL_HEADER_FONT_COLOR } };
  header.alignment = { vertical: 'middle' };
  header.eachCell(cell => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: EXCEL_HEADER_FILL } };
  });

  if (columns.length > 0) {
    sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns.length } };
  }

  return workbook;
}

@Injectable({ providedIn: 'root' })
export class ExcelExportService {
  /** Builds the .xlsx in the browser and downloads it as `fileName`. */
  async export<T>(fileName: string, sheetName: string, columns: ExcelColumn<T>[], rows: T[]): Promise<void> {
    const excel = await loadExcelJs();
    const workbook = buildWorkbook(excel, sheetName, columns, rows);
    const buffer = await workbook.xlsx.writeBuffer();

    this.download(
      new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
      fileName
    );
  }

  private download(blob: Blob, fileName: string): void {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}

/** "Exported 3 devices" / "Exported 1 employee". */
export function exportedMessage(count: number, singular: string, plural = `${singular}s`): string {
  return `Exported ${count} ${count === 1 ? singular : plural}`;
}
