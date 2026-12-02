import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { vi } from 'vitest';

import { DevicesList } from './devices-list';
import { DeviceRow } from '../../services/devices.service';
import { NotificationService } from '../../core/notification.service';
import { environment } from '../../../environments/environment';
import { BRANCHES_URL, flushBranches } from '../../testing/http-helpers';

const DEVICES_URL = `${environment.apiUrl}/Devices`;
const BULK_URL = `${environment.apiUrl}/Devices/bulk-delete`;

const row = (values: Partial<DeviceRow>) => ({
  id: 1, name: 'Device', code: 'DEV-0000', serial: '', type: 'Laptop', platform: '', brand: '', model: '', ram: '', storage: '',
  status: 'Available', notes: '', assignedUser: '—', initials: '', employeeId: null, ...values
}) as DeviceRow;

const BRANCHES = [
  { id: 1, name: 'Head Office', code: 'HQ', address: null, isActive: true, createdAt: '', devicesCount: 2, employeesCount: 0 },
  { id: 2, name: 'Giza', code: 'GIZA', address: null, isActive: true, createdAt: '', devicesCount: 1, employeesCount: 0 }
];

const DEVICES = [
  row({ id: 1, code: 'DEV-0001', name: 'HQ-LAP-01', branchId: 1, branchName: 'Head Office', branchCode: 'HQ', osName: 'Microsoft Windows 10 Pro', osBuild: '19045.5011', win11Ready: true }),
  row({ id: 2, code: 'DEV-0002', name: 'HQ-LAP-02', branchId: 1, branchName: 'Head Office', branchCode: 'HQ', osName: 'Microsoft Windows 11 Pro', osBuild: '22631.4317', win11Ready: true }),
  row({ id: 3, code: 'DEV-0003', name: 'GIZA-DSK-01', type: 'Desktop', branchId: 2, branchName: 'Giza', branchCode: 'GIZA', osName: 'Microsoft Windows 10 Pro', win11Ready: false }),
  row({ id: 4, code: 'DEV-0004', name: 'Old laptop' }),
  row({ id: 5, code: 'DEV-0005', name: 'Vodafone - 01012345678', type: 'SIM Line' })
];

describe('DevicesList branches, OS and bulk delete (Phase 6)', () => {
  let fixture: ComponentFixture<DevicesList>;
  let component: DevicesList;
  let http: HttpTestingController;
  let el: HTMLElement;

  const codes = () => component.filteredDevices.map(d => d.code);
  const buttons = () => Array.from(el.querySelectorAll<HTMLButtonElement>('button'));
  const button = (text: string) => buttons().find(b => b.textContent!.trim().startsWith(text));
  const rowCheckboxes = () => Array.from(el.querySelectorAll<HTMLInputElement>('.table-row .col-check input[type="checkbox"]'));

  async function setup(role: string, devices = DEVICES) {
    localStorage.setItem('currentUser', JSON.stringify({ id: 1, fullName: 'Test', userName: 'test', role }));

    await TestBed.configureTestingModule({
      imports: [DevicesList],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()]
    }).compileComponents();

    fixture = TestBed.createComponent(DevicesList);
    component = fixture.componentInstance;
    el = fixture.nativeElement;
    http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    http.expectOne(DEVICES_URL).flush(devices);
    http.expectOne(BRANCHES_URL).flush(BRANCHES);
    await fixture.whenStable();
    fixture.detectChanges();
  }

  afterEach(() => {
    flushBranches(http);
    http.verify();
    localStorage.removeItem('currentUser');
  });

  it('shows the Branch and OS columns, with a Win11 ready badge only on upgradable Windows 10 machines', async () => {
    await setup('Admin');

    const head = Array.from(el.querySelectorAll('.table-head > div')).map(d => d.textContent!.trim());
    expect(head).toEqual(expect.arrayContaining(['OS', 'Branch']));

    const os = Array.from(el.querySelectorAll('.table-row .col-os')).map(d => d.textContent!.trim());
    expect(os).toEqual(['Windows 10 22H2Win11 ready', 'Windows 11 23H2', 'Windows 10', '—', '—']);

    const branches = Array.from(el.querySelectorAll('.table-row .col-branch')).map(d => d.textContent!.trim());
    expect(branches).toEqual(['HQ', 'HQ', 'GIZA', '—', '—']);
  });

  it('filters by branch, including "No branch", and finds devices by branch name or code', async () => {
    await setup('Admin');

    component.selectedBranch = '2';
    expect(codes()).toEqual(['DEV-0003']);

    component.selectedBranch = 'none';
    expect(codes()).toEqual(['DEV-0004', 'DEV-0005']);

    component.selectedBranch = 'all';
    component.searchText = 'head off';
    expect(codes()).toEqual(['DEV-0001', 'DEV-0002']);
    component.searchText = 'giza';
    expect(codes()).toEqual(['DEV-0003']);
  });

  it('filters by OS; Unknown lists Laptops and Desktops without a known Windows version', async () => {
    await setup('Admin');

    component.setOs('Windows 10');
    expect(codes()).toEqual(['DEV-0001', 'DEV-0003']);

    component.setOs('Windows 11');
    expect(codes()).toEqual(['DEV-0002']);

    component.setOs('Unknown');
    expect(codes()).toEqual(['DEV-0004']);
  });

  it('counts the checked rows on "Delete selected (N)" and "select all" checks every filtered device', async () => {
    await setup('Admin');
    expect(button('Delete selected')!.textContent!.trim()).toBe('Delete selected (0)');
    expect(button('Delete selected')!.disabled).toBe(true);

    rowCheckboxes()[0].click();
    rowCheckboxes()[2].click();
    fixture.detectChanges();
    expect(button('Delete selected')!.textContent!.trim()).toBe('Delete selected (2)');

    component.selectedBranch = '1';
    fixture.changeDetectorRef.detectChanges();
    await fixture.whenStable();
    el.querySelector<HTMLInputElement>('.table-head input[type="checkbox"]')!.click();
    fixture.changeDetectorRef.detectChanges();
    // DEV-0003 is still checked but hidden by the filter, so it is not counted.
    expect(component.selectedDevices.map(d => d.code)).toEqual(['DEV-0001', 'DEV-0002']);
    expect(button('Delete selected')!.textContent!.trim()).toBe('Delete selected (2)');
  });

  it('confirms with the list of devices, sends their codes, then shows the per-device result', async () => {
    await setup('Admin');
    const notify = TestBed.inject(NotificationService);
    rowCheckboxes()[0].click();
    rowCheckboxes()[2].click();
    fixture.detectChanges();

    button('Delete selected')!.click();
    fixture.detectChanges();
    const listed = Array.from(el.querySelectorAll('.dialog .device-list li')).map(li => li.textContent!.trim());
    expect(listed).toEqual(['DEV-0001 HQ-LAP-01', 'DEV-0003 GIZA-DSK-01']);

    button('Delete 2 devices')!.click();
    const req = http.expectOne(BULK_URL);
    expect(req.request.body).toEqual({ codes: ['DEV-0001', 'DEV-0003'] });
    req.flush({
      deleted: 1,
      skipped: 1,
      results: [
        { code: 'DEV-0001', name: 'HQ-LAP-01', outcome: 'deleted', reason: null },
        { code: 'DEV-0003', name: 'GIZA-DSK-01', outcome: 'skipped', reason: 'DEV-0003 is assigned to Ahmed. Return it from Ahmed first.' }
      ]
    });
    http.expectOne(DEVICES_URL).flush(DEVICES.slice(1));
    fixture.detectChanges();

    expect(el.querySelector('.dialog-summary')!.textContent!.trim()).toBe('1 deleted, 1 skipped: DEV-0003 is assigned to Ahmed');
    expect(el.querySelector('.device-list.skipped .reason')!.textContent!.trim()).toBe('DEV-0003 is assigned to Ahmed. Return it from Ahmed first.');
    expect(notify.toast()?.message).toBe('1 deleted, 1 skipped: DEV-0003 is assigned to Ahmed');

    button('Close')!.click();
    fixture.detectChanges();
    expect(el.querySelector('.dialog')).toBeNull();
  });

  it('cancelling the dialog deletes nothing', async () => {
    await setup('Admin');
    rowCheckboxes()[0].click();
    fixture.detectChanges();

    button('Delete selected')!.click();
    fixture.detectChanges();
    button('Cancel')!.click();
    fixture.detectChanges();

    http.expectNone(BULK_URL);
    expect(el.querySelector('.dialog')).toBeNull();
  });

  it('gives SupportIT no Delete selected button (the checkboxes stay, for Export selected)', async () => {
    await setup('SupportIT');

    expect(rowCheckboxes().length).toBe(5);
    expect(button('Delete selected')).toBeUndefined();
  });

  it('shows "Show deleted" to SuperAdmin only', async () => {
    await setup('Admin');
    expect(el.textContent).not.toContain('Show deleted');
  });
});

describe('DevicesList Show deleted and Restore (Phase 6, SuperAdmin)', () => {
  let fixture: ComponentFixture<DevicesList>;
  let component: DevicesList;
  let http: HttpTestingController;
  let el: HTMLElement;

  beforeEach(async () => {
    localStorage.setItem('currentUser', JSON.stringify({ id: 1, fullName: 'Test', userName: 'test', role: 'SuperAdmin' }));

    await TestBed.configureTestingModule({
      imports: [DevicesList],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()]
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

  it('reloads with includeDeleted, marks deleted rows and restores one', async () => {
    const toggle = Array.from(el.querySelectorAll('label.toggle input')).at(0) as HTMLInputElement;
    toggle.click();

    const list = http.expectOne(r => r.url === DEVICES_URL && r.params.get('includeDeleted') === 'true');
    list.flush([
      row({ id: 1, code: 'DEV-0001' }),
      row({ id: 2, code: 'DEV-0002', name: 'Gone', isDeleted: true, deletedAt: '2026-10-26T09:00:00Z', deletedBy: 'Super Admin' })
    ]);
    fixture.detectChanges();

    const deletedRow = el.querySelector('.table-row.deleted')!;
    expect(deletedRow.querySelector('.status-badge')!.textContent!.trim()).toBe('Deleted');
    // A deleted row can be checked for Export selected, but Delete selected leaves it out.
    deletedRow.querySelector<HTMLInputElement>('.col-check input')!.click();
    fixture.changeDetectorRef.detectChanges();
    expect(component.selectedDevices.map(d => d.code)).toEqual(['DEV-0002']);
    expect(component.deletableSelected).toEqual([]);
    expect(deletedRow.querySelector('.edit-link')).toBeNull();

    vi.spyOn(window, 'confirm').mockReturnValue(true);
    deletedRow.querySelector<HTMLButtonElement>('.restore-btn')!.click();

    const restore = http.expectOne(`${DEVICES_URL}/by-code/DEV-0002/restore`);
    expect(restore.request.method).toBe('PUT');
    restore.flush({ message: 'ok' });
    http.expectOne(r => r.url === DEVICES_URL && r.params.get('includeDeleted') === 'true').flush([]);
    expect(component.showDeleted).toBe(true);
  });
});
