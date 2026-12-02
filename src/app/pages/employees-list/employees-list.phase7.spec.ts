import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { vi } from 'vitest';

import { EMPLOYEE_EXPORT_COLUMNS, EmployeesList } from './employees-list';
import { EmployeeRow } from '../../services/employees.service';
import { NotificationService } from '../../core/notification.service';
import { ExcelExportService } from '../../core/excel-export.service';
import { environment } from '../../../environments/environment';
import { BRANCHES_URL, flushBranches } from '../../testing/http-helpers';

const USERS_URL = `${environment.apiUrl}/Users`;

const employee = (values: Partial<EmployeeRow>) => ({
  id: 1, name: 'Employee', email: null, employeeId: 'E-0', department: 'IT', title: 'Engineer', devices: 0, images: 0,
  initials: 'E', userDomain: '', isActive: true, branchId: null, branchName: null, branchCode: null, ...values
}) as EmployeeRow;

const BRANCHES = [
  { id: 1, name: 'Head Office', code: 'HQ', address: null, isActive: true, createdAt: '', devicesCount: 0, employeesCount: 2 },
  { id: 2, name: 'Giza', code: 'GIZA', address: null, isActive: true, createdAt: '', devicesCount: 0, employeesCount: 2 }
];

const EMPLOYEES = [
  employee({ id: 1, name: 'Ahmed Ali', employeeId: '00123', branchId: 1, branchName: 'Head Office', devices: 2 }),
  employee({ id: 2, name: 'Sara Omar', employeeId: '00456', branchId: 1, branchName: 'Head Office', department: 'Finance' }),
  employee({ id: 3, name: 'Mona Adel', employeeId: '00789', branchId: 2, branchName: 'Giza' }),
  employee({ id: 4, name: 'Old Timer', employeeId: '00999', branchId: 2, branchName: 'Giza', isActive: false }),
  employee({ id: 5, name: 'Karim Nabil', employeeId: '01000' })
];

describe('EmployeesList selection and Excel export (Phase 7)', () => {
  let fixture: ComponentFixture<EmployeesList>;
  let component: EmployeesList;
  let http: HttpTestingController;
  let el: HTMLElement;
  let exportSpy: ReturnType<typeof vi.fn>;

  const buttons = () => Array.from(el.querySelectorAll<HTMLButtonElement>('button'));
  const button = (text: string) => buttons().find(b => b.textContent!.trim().startsWith(text));
  const rowCheckboxes = () => Array.from(el.querySelectorAll<HTMLInputElement>('.table-row .col-check input[type="checkbox"]'));
  const rowCheckbox = (employeeId: string) => el.querySelector<HTMLInputElement>(`.table-row input[aria-label="Select ${employeeId}"]`)!;
  const header = () => el.querySelector<HTMLInputElement>('.table-head input[type="checkbox"]')!;
  const flush = () => new Promise(resolve => setTimeout(resolve));
  const exportedIds = () => (exportSpy.mock.lastCall![3] as EmployeeRow[]).map(e => e.employeeId);

  function render() {
    fixture.changeDetectorRef.detectChanges();
    fixture.detectChanges();
  }

  function openMenu() {
    button('Export to Excel')!.click();
    render();
  }

  async function setup(role: string) {
    localStorage.setItem('currentUser', JSON.stringify({ id: 1, fullName: 'Test', userName: 'test', role }));
    exportSpy = vi.fn().mockResolvedValue(undefined);

    await TestBed.configureTestingModule({
      imports: [EmployeesList],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: ExcelExportService, useValue: { export: exportSpy } }
      ]
    }).compileComponents();

    fixture = TestBed.createComponent(EmployeesList);
    component = fixture.componentInstance;
    el = fixture.nativeElement;
    http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    http.expectOne(USERS_URL).flush(EMPLOYEES);
    http.expectOne(BRANCHES_URL).flush(BRANCHES);
    await fixture.whenStable();
    fixture.detectChanges();
  }

  afterEach(() => {
    flushBranches(http);
    http.verify();
    localStorage.removeItem('currentUser');
  });

  it('shows the Export to Excel button and checkboxes to a Viewer', async () => {
    await setup('Viewer');

    expect(button('Export to Excel')).toBeDefined();
    expect(header()).not.toBeNull();
    // The inactive employee is hidden, so four rows.
    expect(rowCheckboxes().length).toBe(4);
    expect(el.textContent).not.toContain('+ Add Employee');
  });

  it('disables Export selected with no selection, then exports only the checked rows', async () => {
    await setup('Viewer');
    openMenu();

    expect(button('Export selected')!.textContent!.trim()).toBe('Export selected (0)');
    expect(button('Export selected')!.disabled).toBe(true);
    expect(button('Export all')!.textContent!.trim()).toBe('Export all (4)');

    rowCheckbox('00456').click();
    rowCheckbox('01000').click();
    render();
    // Clicking a row closed the menu (outside click), so open it again.
    expect(button('Export selected')).toBeUndefined();
    openMenu();
    expect(button('Export selected')!.textContent!.trim()).toBe('Export selected (2)');

    button('Export selected')!.click();
    await flush();

    expect(exportSpy).toHaveBeenCalledTimes(1);
    const [fileName, sheetName, columns] = exportSpy.mock.lastCall!;
    expect(fileName).toMatch(/^AssetHub_Employees_\d{4}-\d{2}-\d{2}_\d{4}\.xlsx$/);
    expect(sheetName).toBe('Employees');
    expect(columns).toBe(EMPLOYEE_EXPORT_COLUMNS);
    expect(exportedIds()).toEqual(['00456', '01000']);
    expect(TestBed.inject(NotificationService).toast()).toEqual({ message: 'Exported 2 employees', type: 'success' });
  });

  it('exports all rows matching the search, branch and Show inactive filters', async () => {
    await setup('Viewer');

    component.selectedBranch = '2';
    component.onFiltersChanged();
    render();
    openMenu();
    button('Export all')!.click();
    await flush();
    expect(exportedIds()).toEqual(['00789']);

    component.showInactive = true;
    component.onFiltersChanged();
    render();
    openMenu();
    expect(button('Export all')!.textContent!.trim()).toBe('Export all (2)');
    button('Export all')!.click();
    await flush();
    expect(exportedIds()).toEqual(['00789', '00999']);

    component.selectedBranch = 'all';
    component.searchText = 'finance';
    component.onFiltersChanged();
    render();
    openMenu();
    button('Export all')!.click();
    await flush();
    expect(exportedIds()).toEqual(['00456']);
    expect(TestBed.inject(NotificationService).toast()?.message).toBe('Exported 1 employee');
  });

  it('select-all checks only the filtered rows and is indeterminate when some are checked', async () => {
    await setup('Viewer');
    component.selectedBranch = '1';
    component.onFiltersChanged();
    render();

    expect(header().checked).toBe(false);
    rowCheckbox('00123').click();
    render();
    expect(header().indeterminate).toBe(true);

    header().click();
    render();
    expect([...component.selectedIds].sort()).toEqual([1, 2]);
    expect(header().checked).toBe(true);
    expect(header().indeterminate).toBe(false);

    header().click();
    render();
    expect(component.selectedIds.size).toBe(0);
  });

  it('unchecks rows hidden by a filter change', async () => {
    await setup('Admin');
    rowCheckbox('00123').click();
    rowCheckbox('00789').click();
    render();
    expect(component.selectedUsers.length).toBe(2);

    component.searchText = 'ahmed';
    component.onFiltersChanged();
    component.searchText = '';
    component.onFiltersChanged();
    render();

    expect([...component.selectedIds]).toEqual([1]);
    expect(rowCheckbox('00789').checked).toBe(false);
  });

  it('shows "N selected · Clear selection", which empties the selection and keeps the filters', async () => {
    await setup('Viewer');
    const info = () => el.querySelector('.selection-info');
    expect(info()).toBeNull();

    component.selectedBranch = '1';
    component.showInactive = true;
    component.onFiltersChanged();
    render();
    header().click();
    render();
    expect(info()!.textContent!.replace(/\s+/g, ' ').trim()).toBe('2 selected · Clear selection');

    el.querySelector<HTMLButtonElement>('.selection-info .link-btn')!.click();
    render();

    expect(component.selectedIds.size).toBe(0);
    expect(info()).toBeNull();
    expect(header().checked).toBe(false);
    expect(rowCheckboxes().every(c => !c.checked)).toBe(true);
    // The filters are untouched.
    expect(component.selectedBranch).toBe('1');
    expect(component.showInactive).toBe(true);
    expect(component.filteredUsers.map(u => u.employeeId)).toEqual(['00123', '00456']);
  });

  it('Clear resets the search, branch and Show inactive filters', async () => {
    await setup('Viewer');
    component.searchText = 'giza';
    component.selectedBranch = '2';
    component.showInactive = true;
    render();

    button('Clear')!.click();
    render();

    expect(component.searchText).toBe('');
    expect(component.selectedBranch).toBe('all');
    expect(component.showInactive).toBe(false);
    expect(component.filteredUsers.length).toBe(4);
  });

  it('exports the employee columns, with Employee ID as text and Status as Active / Inactive', () => {
    expect(EMPLOYEE_EXPORT_COLUMNS.map(c => c.header)).toEqual([
      'Full Name', 'Employee ID', 'User Domain', 'Email', 'Branch', 'Department', 'Job Title', 'Devices', 'Status'
    ]);

    const column = (header: string) => EMPLOYEE_EXPORT_COLUMNS.find(c => c.header === header)!;
    expect(column('Employee ID').type ?? 'text').toBe('text');
    expect(column('Devices').type).toBe('number');
    expect(column('Status').value(EMPLOYEES[0])).toBe('Active');
    expect(column('Status').value(EMPLOYEES[3])).toBe('Inactive');
    expect(column('Email').value(EMPLOYEES[0])).toBeNull();
  });
});
