import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { vi } from 'vitest';

import { DevicesList, deviceExportColumns } from './devices-list';
import { DeviceRow } from '../../services/devices.service';
import { NotificationService } from '../../core/notification.service';
import { ExcelColumn, ExcelExportService } from '../../core/excel-export.service';
import { environment } from '../../../environments/environment';
import { BRANCHES_URL, flushBranches } from '../../testing/http-helpers';

const DEVICES_URL = `${environment.apiUrl}/Devices`;

const row = (values: Partial<DeviceRow>) => ({
  id: 1, name: 'Device', code: 'DEV-0000', serial: '', type: 'Laptop', platform: '', brand: '', model: '', ram: '', storage: '',
  status: 'Available', notes: '', assignedUser: '—', initials: '', employeeId: null, ...values
}) as DeviceRow;

const BRANCHES = [
  { id: 1, name: 'Head Office', code: 'HQ', address: null, isActive: true, createdAt: '', devicesCount: 2, employeesCount: 0 },
  { id: 2, name: 'Giza', code: 'GIZA', address: null, isActive: true, createdAt: '', devicesCount: 2, employeesCount: 0 }
];

const DEVICES = [
  row({ id: 1, code: 'DEV-0001', name: 'HQ-LAP-01', branchId: 1, branchName: 'Head Office', status: 'Assigned', assignedUser: 'Ahmed Ali', employeeId: '00123' }),
  row({ id: 2, code: 'DEV-0002', name: 'HQ-LAP-02', branchId: 1, branchName: 'Head Office' }),
  row({ id: 3, code: 'DEV-0003', name: 'GIZA-LAP-01', branchId: 2, branchName: 'Giza' }),
  row({ id: 4, code: 'DEV-0004', name: 'GIZA-LAP-02', branchId: 2, branchName: 'Giza', status: 'Maintenance' }),
  row({
    id: 5, code: 'DEV-0005', name: 'Vodafone - 01012345678', type: 'SIM Line', status: 'Assigned',
    phoneNumber: '01012345678', serialNumber: '0089201234567890123', serial: '0089201234567890123', simCarrier: 'Vodafone'
  })
];

describe('DevicesList Excel export (Phase 7)', () => {
  let fixture: ComponentFixture<DevicesList>;
  let component: DevicesList;
  let http: HttpTestingController;
  let el: HTMLElement;
  let exportSpy: ReturnType<typeof vi.fn>;

  const buttons = () => Array.from(el.querySelectorAll<HTMLButtonElement>('button'));
  const button = (text: string) => buttons().find(b => b.textContent!.trim().startsWith(text));
  const rowCheckbox = (code: string) => el.querySelector<HTMLInputElement>(`.table-row input[aria-label="Select ${code}"]`)!;
  const flush = () => new Promise(resolve => setTimeout(resolve));

  function render() {
    fixture.changeDetectorRef.detectChanges();
    fixture.detectChanges();
  }

  function openMenu() {
    button('Export to Excel')!.click();
    render();
  }

  /** The rows passed to the export service on its last call. */
  const exportedCodes = () => (exportSpy.mock.lastCall![3] as DeviceRow[]).map(d => d.code);

  async function setup(role: string, devices = DEVICES) {
    localStorage.setItem('currentUser', JSON.stringify({ id: 1, fullName: 'Test', userName: 'test', role }));
    exportSpy = vi.fn().mockResolvedValue(undefined);

    await TestBed.configureTestingModule({
      imports: [DevicesList],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: ExcelExportService, useValue: { export: exportSpy } }
      ]
    }).compileComponents();

    fixture = TestBed.createComponent(DevicesList);
    component = fixture.componentInstance;
    el = fixture.nativeElement;
    http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    http.expectOne(r => r.url === DEVICES_URL).flush(devices);
    http.expectOne(BRANCHES_URL).flush(BRANCHES);
    await fixture.whenStable();
    fixture.detectChanges();
  }

  afterEach(() => {
    flushBranches(http);
    http.verify();
    localStorage.removeItem('currentUser');
  });

  it('shows the Export to Excel button and row checkboxes to a Viewer, without Delete selected', async () => {
    await setup('Viewer');

    expect(button('Export to Excel')).toBeDefined();
    expect(el.querySelectorAll('.table-row .col-check input[type="checkbox"]').length).toBe(5);
    expect(el.querySelector('.table-head input[type="checkbox"]')).not.toBeNull();
    expect(button('Delete selected')).toBeUndefined();
    expect(el.textContent).not.toContain('+ Add Device');
  });

  it('disables Export selected with no selection, then exports only the checked rows', async () => {
    await setup('Viewer');
    openMenu();

    expect(button('Export selected')!.textContent!.trim()).toBe('Export selected (0)');
    expect(button('Export selected')!.disabled).toBe(true);
    expect(button('Export all')!.textContent!.trim()).toBe('Export all (5)');

    button('Export selected')!.click();
    await flush();
    expect(exportSpy).not.toHaveBeenCalled();

    rowCheckbox('DEV-0002').click();
    rowCheckbox('DEV-0005').click();
    render();
    // Clicking a row closed the menu (outside click), so open it again.
    expect(button('Export selected')).toBeUndefined();
    openMenu();
    expect(button('Export selected')!.textContent!.trim()).toBe('Export selected (2)');

    button('Export selected')!.click();
    await flush();

    expect(exportSpy).toHaveBeenCalledTimes(1);
    const [fileName, sheetName, columns] = exportSpy.mock.lastCall!;
    expect(fileName).toMatch(/^AssetHub_Devices_\d{4}-\d{2}-\d{2}_\d{4}\.xlsx$/);
    expect(sheetName).toBe('Devices');
    expect((columns as ExcelColumn<DeviceRow>[]).map(c => c.header)).not.toContain('Deleted');
    expect(exportedCodes()).toEqual(['DEV-0002', 'DEV-0005']);
    expect(TestBed.inject(NotificationService).toast()).toEqual({ message: 'Exported 2 devices', type: 'success' });
  });

  it('exports all rows matching the search, branch and status filters', async () => {
    await setup('Viewer');

    component.selectedBranch = '1';
    component.onFiltersChanged();
    render();
    openMenu();
    expect(button('Export all')!.textContent!.trim()).toBe('Export all (2)');
    button('Export all')!.click();
    await flush();
    expect(exportedCodes()).toEqual(['DEV-0001', 'DEV-0002']);

    component.selectedBranch = 'all';
    component.setStatus('Assigned');
    render();
    openMenu();
    button('Export all')!.click();
    await flush();
    expect(exportedCodes()).toEqual(['DEV-0001', 'DEV-0005']);

    component.setStatus('All');
    component.searchText = 'giza';
    component.onFiltersChanged();
    render();
    openMenu();
    button('Export all')!.click();
    await flush();
    expect(exportedCodes()).toEqual(['DEV-0003', 'DEV-0004']);
    expect(TestBed.inject(NotificationService).toast()?.message).toBe('Exported 2 devices');
  });

  it('shares the selection with Delete selected, and unchecks rows a filter hides', async () => {
    await setup('Admin');

    rowCheckbox('DEV-0001').click();
    rowCheckbox('DEV-0003').click();
    render();
    expect(button('Delete selected')!.textContent!.trim()).toBe('Delete selected (2)');
    openMenu();
    expect(button('Export selected')!.textContent!.trim()).toBe('Export selected (2)');

    component.selectedBranch = '1';
    component.onFiltersChanged();
    component.selectedBranch = 'all';
    component.onFiltersChanged();
    render();

    // DEV-0003 was hidden by the Giza filter, so it is no longer checked.
    expect([...component.selectedCodes]).toEqual(['DEV-0001']);
    expect(button('Delete selected')!.textContent!.trim()).toBe('Delete selected (1)');
    expect(button('Export selected')!.textContent!.trim()).toBe('Export selected (1)');
  });

  it('shows "N selected · Clear selection", which empties the selection and keeps the filters', async () => {
    await setup('Admin');
    const info = () => el.querySelector('.selection-info');
    expect(info()).toBeNull();

    component.setStatus('Assigned');
    component.searchText = 'a';
    component.onFiltersChanged();
    render();
    rowCheckbox('DEV-0001').click();
    rowCheckbox('DEV-0005').click();
    render();
    expect(info()!.textContent!.replace(/\s+/g, ' ').trim()).toBe('2 selected · Clear selection');

    el.querySelector<HTMLButtonElement>('.selection-info .link-btn')!.click();
    render();

    expect(component.selectedCodes.size).toBe(0);
    expect(info()).toBeNull();
    expect(button('Delete selected')!.textContent!.trim()).toBe('Delete selected (0)');
    expect(rowCheckbox('DEV-0001').checked).toBe(false);
    // The filters are untouched.
    expect(component.selectedStatus).toBe('Assigned');
    expect(component.searchText).toBe('a');
    expect(component.filteredDevices.map(d => d.code)).toEqual(['DEV-0001', 'DEV-0005']);
  });

  it('header checkbox selects every filtered device and is indeterminate for some', async () => {
    await setup('Viewer');
    component.setStatus('Assigned');
    render();

    rowCheckbox('DEV-0001').click();
    render();
    const header = el.querySelector<HTMLInputElement>('.table-head input[type="checkbox"]')!;
    expect(header.indeterminate).toBe(true);

    header.click();
    render();
    expect(component.selectedDevices.map(d => d.code)).toEqual(['DEV-0001', 'DEV-0005']);
    expect(header.checked).toBe(true);
    expect(header.indeterminate).toBe(false);
  });

  it('shows an error toast when the export fails', async () => {
    await setup('Viewer');
    exportSpy.mockRejectedValueOnce(new Error('boom'));
    vi.spyOn(console, 'error').mockImplementation(() => {});

    openMenu();
    button('Export all')!.click();
    await flush();

    expect(TestBed.inject(NotificationService).toast()).toEqual({ message: 'Failed to export to Excel.', type: 'error' });
    expect(component.exporting).toBe(false);
  });
});

describe('DevicesList export with Show deleted (Phase 7, SuperAdmin)', () => {
  let fixture: ComponentFixture<DevicesList>;
  let component: DevicesList;
  let http: HttpTestingController;
  let el: HTMLElement;
  let exportSpy: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    localStorage.setItem('currentUser', JSON.stringify({ id: 1, fullName: 'Test', userName: 'test', role: 'SuperAdmin' }));
    exportSpy = vi.fn().mockResolvedValue(undefined);

    await TestBed.configureTestingModule({
      imports: [DevicesList],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: ExcelExportService, useValue: { export: exportSpy } }
      ]
    }).compileComponents();

    fixture = TestBed.createComponent(DevicesList);
    component = fixture.componentInstance;
    el = fixture.nativeElement;
    http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    http.expectOne(DEVICES_URL).flush([row({ code: 'DEV-0001' })]);
    flushBranches(http);
    await fixture.whenStable();
    fixture.detectChanges();
  });

  afterEach(() => {
    flushBranches(http);
    http.verify();
    localStorage.removeItem('currentUser');
  });

  it('adds Deleted, Deleted At and Deleted By, and lets deleted rows be exported but not deleted', async () => {
    component.toggleShowDeleted();
    http.expectOne(r => r.url === DEVICES_URL && r.params.get('includeDeleted') === 'true').flush([
      row({ id: 1, code: 'DEV-0001' }),
      row({ id: 2, code: 'DEV-0002', name: 'Gone', isDeleted: true, deletedAt: '2026-10-26T09:00:00Z', deletedBy: 'Super Admin' })
    ]);
    fixture.detectChanges();

    el.querySelector<HTMLInputElement>('.table-row.deleted .col-check input')!.click();
    fixture.changeDetectorRef.detectChanges();
    expect(component.selectedDevices.map(d => d.code)).toEqual(['DEV-0002']);
    expect(component.deletableSelected).toEqual([]);

    await component.exportDevices('selected');

    const columns = exportSpy.mock.lastCall![2] as ExcelColumn<DeviceRow>[];
    expect(columns.slice(-3).map(c => c.header)).toEqual(['Deleted', 'Deleted At', 'Deleted By']);
    const deleted = exportSpy.mock.lastCall![3][0] as DeviceRow;
    expect(columns.slice(-3).map(c => c.value(deleted))).toEqual([true, '2026-10-26T09:00:00Z', 'Super Admin']);
  });

  it('"Delete selected (N)" does not count checked deleted rows, while Export selected does', async () => {
    component.toggleShowDeleted();
    http.expectOne(r => r.url === DEVICES_URL && r.params.get('includeDeleted') === 'true').flush([
      row({ id: 1, code: 'DEV-0001' }),
      row({ id: 2, code: 'DEV-0002', name: 'Gone', isDeleted: true, deletedAt: '2026-10-26T09:00:00Z', deletedBy: 'Super Admin' })
    ]);
    fixture.detectChanges();

    el.querySelector<HTMLInputElement>('.table-head input[type="checkbox"]')!.click();
    fixture.changeDetectorRef.detectChanges();

    const button = (text: string) =>
      Array.from(el.querySelectorAll<HTMLButtonElement>('button')).find(b => b.textContent!.trim().startsWith(text))!;
    expect(button('Delete selected').textContent!.trim()).toBe('Delete selected (1)');
    expect(el.querySelector('.selection-info .selection-count')!.textContent!.trim()).toBe('2 selected');

    button('Export to Excel').click();
    fixture.changeDetectorRef.detectChanges();
    expect(button('Export selected').textContent!.trim()).toBe('Export selected (2)');

    // Opening the dialog lists only the device that isn't deleted.
    button('Delete selected').click();
    fixture.changeDetectorRef.detectChanges();
    expect(component.deleteDialogDevices).toEqual([{ code: 'DEV-0001', name: 'Device' }]);
  });
});

describe('deviceExportColumns', () => {
  it('lists the device columns in order, without Created At (not returned by the list endpoint)', () => {
    expect(deviceExportColumns(false).map(c => c.header)).toEqual([
      'Device Code', 'Device Name', 'Type', 'Brand', 'Model', 'Serial Number', 'IMEI', 'Phone Number', 'Carrier', 'SIM Plan',
      'CPU', 'RAM', 'Storage', 'Screen Size (in)', 'Number of Screens', 'OS Name', 'OS Version', 'OS Build', 'TPM',
      'Secure Boot', 'Win11 Ready', 'Last Scan', 'Branch', 'Status', 'Assigned Employee', 'Employee ID',
      'Printer', 'Printer Serial', 'Scanner', 'Scanner Serial', 'Headphone', 'Headphone Serial'
    ]);
  });

  it('keeps identifiers as text, puts a SIM serial in Serial Number apart from the phone number, and leaves unassigned empty', () => {
    const columns = deviceExportColumns(false);
    const value = (header: string, device: DeviceRow) => columns.find(c => c.header === header)!.value(device);
    const type = (header: string) => columns.find(c => c.header === header)!.type ?? 'text';

    for (const header of ['Device Code', 'Serial Number', 'IMEI', 'Phone Number', 'Employee ID', 'Printer Serial', 'OS Build']) {
      expect(type(header)).toBe('text');
    }
    expect(type('Secure Boot')).toBe('bool');
    expect(type('Last Scan')).toBe('date');
    expect(type('Screen Size (in)')).toBe('number');

    const sim = DEVICES[4];
    expect(value('Serial Number', sim)).toBe('0089201234567890123');
    expect(value('Phone Number', sim)).toBe('01012345678');
    expect(value('Assigned Employee', DEVICES[1])).toBeNull();
    expect(value('Assigned Employee', DEVICES[0])).toBe('Ahmed Ali');
    expect(value('Employee ID', DEVICES[0])).toBe('00123');
  });
});
