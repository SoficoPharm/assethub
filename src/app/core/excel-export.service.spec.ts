import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';

import {
  DEFAULT_COLUMN_WIDTH,
  EXCEL_DATE_FORMAT,
  EXCEL_HEADER_FILL,
  ExcelColumn,
  ExcelExportService,
  buildWorkbook,
  exportFileName,
  exportedMessage,
  loadExcelJs,
  toCellValue
} from './excel-export.service';
import { formatAppDateNumeric } from './app-date';

interface Item {
  name: string;
  employeeId: string | null;
  phone?: string | null;
  imei?: string | null;
  count?: number | null;
  at?: string | null;
  active?: boolean | null;
}

const COLUMNS: ExcelColumn<Item>[] = [
  { header: 'Name', value: i => i.name, width: 24 },
  { header: 'Employee ID', value: i => i.employeeId, width: 14 },
  { header: 'Phone Number', value: i => i.phone },
  { header: 'IMEI', value: i => i.imei, width: 18 },
  { header: 'Devices', value: i => i.count, type: 'number' },
  { header: 'Created At', value: i => i.at, type: 'date' },
  { header: 'Active', value: i => i.active, type: 'bool' }
];

const ITEMS: Item[] = [
  // January: Egypt is UTC+2. July: UTC+3 (daylight saving time).
  { name: 'Ahmed Ali', employeeId: '00123', phone: '01012345678', imei: '351234567890123', count: 2, at: '2026-01-15T09:30:00Z', active: true },
  { name: 'Sara Omar', employeeId: '0045', phone: null, imei: '', count: 0, at: '2026-07-01T21:05:00Z', active: false },
  { name: 'No data', employeeId: null, phone: '   ', imei: undefined, count: null, at: null, active: null }
];

describe('Excel export helpers', () => {
  it('keeps text as text, numbers as numbers and leaves empty values empty', () => {
    expect(toCellValue('00123')).toBe('00123');
    expect(toCellValue('351234567890123', 'text')).toBe('351234567890123');
    expect(toCellValue(12345, 'text')).toBe('12345');
    expect(toCellValue(3, 'number')).toBe(3);
    expect(toCellValue('15.6', 'number')).toBe(15.6);
    expect(toCellValue('16 GB', 'number')).toBe('16 GB');

    for (const type of ['text', 'number', 'date', 'bool'] as const) {
      expect(toCellValue(null, type)).toBeNull();
      expect(toCellValue(undefined, type)).toBeNull();
      expect(toCellValue('', type)).toBeNull();
      expect(toCellValue('  ', type)).toBeNull();
    }
  });

  it('writes booleans as Yes / No', () => {
    expect(toCellValue(true, 'bool')).toBe('Yes');
    expect(toCellValue(false, 'bool')).toBe('No');
    expect(toCellValue(null, 'bool')).toBeNull();
  });

  it('writes dates as the Cairo wall-clock time, daylight saving time included', () => {
    expect(toCellValue('2026-01-15T09:30:00Z', 'date')).toEqual(new Date(Date.UTC(2026, 0, 15, 11, 30)));
    expect(toCellValue('2026-07-01T21:05:00Z', 'date')).toEqual(new Date(Date.UTC(2026, 6, 2, 0, 5)));
    expect(toCellValue('not a date', 'date')).toBeNull();
  });

  it('formats dates as dd/MM/yyyy HH:mm in Cairo time', () => {
    expect(formatAppDateNumeric('2026-01-15T09:30:00Z')).toBe('15/01/2026 11:30');
    expect(formatAppDateNumeric('2026-07-01T21:05:00Z')).toBe('02/07/2026 00:05');
    expect(formatAppDateNumeric(null)).toBe('');
  });

  it('names the file with the Cairo date and time', () => {
    expect(exportFileName('Devices', new Date('2026-10-26T09:07:00Z'))).toBe('AssetHub_Devices_2026-10-26_1207.xlsx');
    expect(exportFileName('Employees', new Date('2026-01-31T22:30:00Z'))).toBe('AssetHub_Employees_2026-02-01_0030.xlsx');
  });

  it('builds the toast text', () => {
    expect(exportedMessage(3, 'device')).toBe('Exported 3 devices');
    expect(exportedMessage(1, 'employee')).toBe('Exported 1 employee');
  });
});

describe('buildWorkbook', () => {
  it('writes a bold, filled, frozen and filterable header row with the column widths', async () => {
    const excel = await loadExcelJs();
    const sheet = buildWorkbook(excel, 'Employees', COLUMNS, ITEMS).getWorksheet('Employees')!;

    const header = sheet.getRow(1);
    expect((header.values as unknown[]).slice(1)).toEqual(['Name', 'Employee ID', 'Phone Number', 'IMEI', 'Devices', 'Created At', 'Active']);
    expect(header.getCell(1).font?.bold).toBe(true);
    expect((header.getCell(1).fill as any).fgColor.argb).toBe(EXCEL_HEADER_FILL);
    expect((header.getCell(7).fill as any).fgColor.argb).toBe(EXCEL_HEADER_FILL);

    expect(sheet.views[0]).toMatchObject({ state: 'frozen', ySplit: 1 });
    expect(sheet.autoFilter).toEqual({ from: { row: 1, column: 1 }, to: { row: 1, column: 7 } });

    expect(sheet.getColumn(1).width).toBe(24);
    expect(sheet.getColumn(3).width).toBe(DEFAULT_COLUMN_WIDTH);
    expect(sheet.rowCount).toBe(4);
  });

  it('keeps leading zeros and long digit strings as text, in Text-formatted columns', async () => {
    const excel = await loadExcelJs();
    const sheet = buildWorkbook(excel, 'Employees', COLUMNS, ITEMS).getWorksheet('Employees')!;

    expect(sheet.getCell('B2').value).toBe('00123');
    expect(sheet.getCell('B3').value).toBe('0045');
    expect(sheet.getCell('C2').value).toBe('01012345678');
    expect(sheet.getCell('D2').value).toBe('351234567890123');
    expect(sheet.getCell('B2').numFmt).toBe('@');
    expect(sheet.getCell('D2').numFmt).toBe('@');
  });

  it('writes numbers, Cairo dates shown as dd/mm/yyyy hh:mm, Yes/No and empty cells', async () => {
    const excel = await loadExcelJs();
    const sheet = buildWorkbook(excel, 'Employees', COLUMNS, ITEMS).getWorksheet('Employees')!;

    expect(sheet.getCell('E2').value).toBe(2);
    expect(sheet.getCell('E3').value).toBe(0);
    expect(sheet.getCell('F2').value).toEqual(new Date(Date.UTC(2026, 0, 15, 11, 30)));
    expect(sheet.getCell('F2').numFmt).toBe(EXCEL_DATE_FORMAT);
    expect(sheet.getCell('G2').value).toBe('Yes');
    expect(sheet.getCell('G3').value).toBe('No');

    // Row 4 has only a name: everything else stays empty, never "—" or "null".
    for (const col of ['B', 'C', 'D', 'E', 'F', 'G']) {
      expect(sheet.getCell(`${col}4`).value).toBeNull();
    }
    expect(sheet.getCell('D3').value).toBeNull();
  });

  it('survives a save and reload with the text cells still text', async () => {
    const excel = await loadExcelJs();
    const buffer = await buildWorkbook(excel, 'Devices', COLUMNS, ITEMS).xlsx.writeBuffer();

    const reloaded = new excel.Workbook();
    await reloaded.xlsx.load(buffer);
    const sheet = reloaded.getWorksheet('Devices')!;

    expect(sheet.getCell('B2').value).toBe('00123');
    expect(sheet.getCell('D2').value).toBe('351234567890123');
    expect(sheet.getCell('G3').value).toBe('No');
    expect(sheet.getCell('C4').value).toBeNull();
  });
});

describe('ExcelExportService', () => {
  afterEach(() => vi.restoreAllMocks());

  it('downloads the workbook under the given file name', async () => {
    const service = TestBed.inject(ExcelExportService);
    const createUrl = vi.fn().mockReturnValue('blob:test');
    const revokeUrl = vi.fn();
    Object.assign(URL, { createObjectURL: createUrl, revokeObjectURL: revokeUrl });

    let downloaded: HTMLAnchorElement | null = null;
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      downloaded = this;
    });

    await service.export('AssetHub_Employees_2026-10-26_1200.xlsx', 'Employees', COLUMNS, ITEMS);

    expect(createUrl).toHaveBeenCalledTimes(1);
    const blob = createUrl.mock.calls[0][0] as Blob;
    expect(blob.type).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    expect(blob.size).toBeGreaterThan(0);
    expect(downloaded!.download).toBe('AssetHub_Employees_2026-10-26_1200.xlsx');
    expect(downloaded!.href).toBe('blob:test');
    expect(document.body.contains(downloaded!)).toBe(false);
  });
});
