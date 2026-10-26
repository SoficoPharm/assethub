import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { vi } from 'vitest';

import { EditDevice } from './edit-device';
import { NotificationService } from '../../core/notification.service';
import { environment } from '../../../environments/environment';
import { BRANCHES_URL, flushBranches } from '../../testing/http-helpers';

const DEVICE_URL = `${environment.apiUrl}/Devices/by-code/DEV-0003`;

const LAPTOP = {
  id: 3, name: 'HQ-LAP-03', code: 'DEV-0003', type: 'Laptop', serialNumber: 'CL7WNL3', ram: '16 GB', storage1: '512 GB', cpu: 'i7',
  status: 'Available', assignedUser: '—', branchId: 2,
  osName: 'Microsoft Windows 10 Pro', osVersion: '10.0.19045', osBuild: '19045.5011', tpmVersion: '2.0',
  secureBoot: true, win11Ready: true, lastScanAt: '2026-10-01T08:00:00Z'
};

describe('EditDevice branch, System section and delete dialog (Phase 6)', () => {
  let fixture: ComponentFixture<EditDevice>;
  let component: EditDevice;
  let http: HttpTestingController;
  let notify: NotificationService;
  let router: Router;
  let el: HTMLElement;

  const button = (text: string) => Array.from(el.querySelectorAll<HTMLButtonElement>('button')).find(b => b.textContent!.trim().startsWith(text));

  async function setup(device: Record<string, unknown> = LAPTOP) {
    localStorage.setItem('currentUser', JSON.stringify({ id: 1, fullName: 'Test', userName: 'test', role: 'Admin' }));

    await TestBed.configureTestingModule({
      imports: [EditDevice],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ code: 'DEV-0003' }) } } }
      ]
    }).compileComponents();

    fixture = TestBed.createComponent(EditDevice);
    component = fixture.componentInstance;
    el = fixture.nativeElement;
    http = TestBed.inject(HttpTestingController);
    notify = TestBed.inject(NotificationService);
    router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);

    fixture.detectChanges();
    http.expectOne(DEVICE_URL).flush(device);
    http.expectOne(BRANCHES_URL).flush([
      { id: 1, name: 'Head Office', code: 'HQ', address: null, isActive: true, createdAt: '', devicesCount: 0, employeesCount: 0 },
      { id: 2, name: 'Old Site', code: 'OLD', address: null, isActive: false, createdAt: '', devicesCount: 1, employeesCount: 0 },
      { id: 3, name: 'Closed', code: 'CLS', address: null, isActive: false, createdAt: '', devicesCount: 0, employeesCount: 0 }
    ]);
    await fixture.whenStable();
    fixture.detectChanges();
  }

  afterEach(() => {
    flushBranches(http);
    http.verify();
    localStorage.removeItem('currentUser');
    vi.restoreAllMocks();
  });

  it('keeps the device\'s own inactive branch selectable, but no other inactive branch', async () => {
    await setup();

    const options = Array.from(el.querySelectorAll<HTMLOptionElement>('select#branchId option')).map(o => o.textContent!.trim());
    expect(options).toEqual(['No branch', 'Head Office (HQ)', 'Old Site (OLD) (inactive)']);
    expect(component.branchId).toBe(2);
  });

  it('shows the System section read-only except the OS name, and sends it back', async () => {
    await setup();

    const section = el.querySelector('app-device-system-info')!;
    expect(section.querySelectorAll('input').length).toBe(1);
    expect(section.textContent).toContain('Win11 ready');

    component.os.osName = 'Microsoft Windows 11 Pro';
    button('Save Changes')!.click();

    const req = http.expectOne(DEVICE_URL);
    const body = req.request.body as FormData;
    expect(body.get('OsName')).toBe('Microsoft Windows 11 Pro');
    expect(body.get('Win11Ready')).toBe('true');
    expect(body.get('LastScanAt')).toBe('2026-10-01T08:00:00Z');
    expect(body.get('BranchId')).toBe('2');
    req.flush({ message: 'ok' });
  });

  it('has no System section for a Bag', async () => {
    await setup({ id: 3, name: 'Bag', code: 'DEV-0003', type: 'Bag', status: 'Available', assignedUser: '—' });

    expect(el.querySelector('app-device-system-info')).toBeNull();
    expect(button('Upload System Info')).toBeUndefined();
  });

  it('refreshes the System section from a new scan of the same machine', async () => {
    await setup();
    const file = new File([JSON.stringify({ serviceTag: 'cl7wnl3', osName: 'Microsoft Windows 11 Pro', osBuild: '22631.4317', win11Ready: true })], 'assethub-HQ-LAP-03.json');
    const input = document.createElement('input');
    Object.defineProperty(input, 'files', { value: [file] });

    component.onSystemInfoFile({ target: input } as unknown as Event);

    await vi.waitFor(() => expect(component.os.osName).toBe('Microsoft Windows 11 Pro'));
    expect(component.os.osBuild).toBe('22631.4317');
    expect(component.cpu).toBe('i7');
  });

  it('refuses a scan file from another machine', async () => {
    await setup();
    const file = new File([JSON.stringify({ serviceTag: 'OTHER1', osName: 'Microsoft Windows 11 Pro' })], 'scan.json');
    const input = document.createElement('input');
    Object.defineProperty(input, 'files', { value: [file] });

    component.onSystemInfoFile({ target: input } as unknown as Event);

    await vi.waitFor(() => expect(notify.toast()?.message).toBe('This file is from another machine (service tag OTHER1, this device is CL7WNL3).'));
    expect(component.os.osName).toBe('Microsoft Windows 10 Pro');
  });

  it('deletes through the same confirm dialog as the list, without the browser confirm', async () => {
    await setup();
    const confirmSpy = vi.spyOn(window, 'confirm');

    button('Delete Device')!.click();
    fixture.detectChanges();
    expect(el.querySelector('.dialog .device-list li')!.textContent!.trim()).toBe('DEV-0003 HQ-LAP-03');

    button('Delete device')!.click();
    const req = http.expectOne(DEVICE_URL);
    expect(req.request.method).toBe('DELETE');
    req.flush({ message: 'Device deleted successfully' });

    expect(confirmSpy).not.toHaveBeenCalled();
    expect(router.navigate).toHaveBeenCalledWith(['/devices']);
  });

  it('shows why an assigned device was not deleted', async () => {
    await setup();

    button('Delete Device')!.click();
    fixture.detectChanges();
    button('Delete device')!.click();
    http.expectOne(DEVICE_URL).flush(
      { message: 'This device is assigned to Ahmed Ali. Return it from Ahmed Ali first.' },
      { status: 409, statusText: 'Conflict' }
    );
    fixture.detectChanges();

    expect(el.querySelector('.dialog-summary')!.textContent!.trim()).toBe('0 deleted, 1 skipped: DEV-0003 is assigned to Ahmed Ali');
    expect(el.querySelector('.device-list.skipped .reason')!.textContent!.trim())
      .toBe('DEV-0003 is assigned to Ahmed Ali. Return it from Ahmed Ali first.');
    expect(router.navigate).not.toHaveBeenCalled();
  });
});
