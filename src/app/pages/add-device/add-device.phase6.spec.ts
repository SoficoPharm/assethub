import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { vi } from 'vitest';
import { AddDevice } from './add-device';
import { environment } from '../../../environments/environment';
import { BRANCHES_URL, flushBranches } from '../../testing/http-helpers';

const DEVICES_URL = `${environment.apiUrl}/Devices`;
const CHECK_URL = `${environment.apiUrl}/Devices/check-serial`;

const SCAN = {
  hostName: 'HQ-DEV-SAP-GJAM', serviceTag: 'CL7WNL3', systemManufacturer: 'Dell', systemModel: 'Precision 3571',
  cpu: '12th Gen Intel(R) Core(TM) i7-12800H', totalPhysicalMemory: '32 GB', hardDriveSpace: [{ name: 'SK hynix', sizeGB: 238 }],
  osName: 'Microsoft Windows 10 Pro', osVersion: '10.0.19045', osBuild: '19045.5011',
  tpmVersion: '2.0', secureBoot: true, win11Ready: true, scanDate: '2026-10-26T12:30:00+03:00',
  ipv4: ['10.50.12.103'], gpu: ['Intel(R) Iris(R) Xe Graphics']
};

describe('AddDevice branch and System section (Phase 6)', () => {
  let fixture: ComponentFixture<AddDevice>;
  let component: AddDevice;
  let http: HttpTestingController;
  let el: HTMLElement;

  const card = () => el.querySelector<HTMLElement>('.device-card')!;
  const systemSection = () => card().querySelector('app-device-system-info');

  async function importScan(scan: Record<string, unknown>, fileName = 'assethub-HQ-DEV-SAP-GJAM.json') {
    const file = new File([JSON.stringify(scan)], fileName, { type: 'application/json' });
    const input = document.createElement('input');
    Object.defineProperty(input, 'files', { value: [file] });

    component.onDeviceScanFile({ target: input } as unknown as Event, 0);
    await vi.waitFor(() => http.expectOne(r => r.url === CHECK_URL).flush({ exists: false, deviceCode: null, deviceName: null }));
    fixture.detectChanges();
    await fixture.whenStable();
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AddDevice],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()]
    }).compileComponents();

    fixture = TestBed.createComponent(AddDevice);
    component = fixture.componentInstance;
    el = fixture.nativeElement;
    http = TestBed.inject(HttpTestingController);
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    http.expectOne(BRANCHES_URL).flush([
      { id: 1, name: 'Head Office', code: 'HQ', address: null, isActive: true, createdAt: '', devicesCount: 0, employeesCount: 0 },
      { id: 2, name: 'Closed', code: 'OLD', address: null, isActive: false, createdAt: '', devicesCount: 0, employeesCount: 0 }
    ]);
    component.devicesToAdd[0].kind = 'device';
    fixture.detectChanges();
    await fixture.whenStable();
  });

  afterEach(() => {
    flushBranches(http);
    http.verify();
  });

  it('offers only active branches', () => {
    const options = Array.from(card().querySelectorAll<HTMLOptionElement>('select[id="branchId0"] option')).map(o => o.textContent!.trim());
    expect(options).toEqual(['No branch', 'Head Office (HQ)']);
  });

  it('fills the System section from the scan file and sends the OS fields and the branch', async () => {
    await importScan(SCAN);

    const text = systemSection()!.textContent!;
    expect(text).toContain('Win11 ready');
    expect(text).toContain('Windows 10 22H2');
    expect(text).toContain('19045.5011');
    expect(text).toContain('2.0');
    expect(systemSection()!.querySelector<HTMLInputElement>('input')!.value).toBe('Microsoft Windows 10 Pro');

    component.devicesToAdd[0].branchId = 1;
    component.saveDevices();

    const body = http.expectOne(DEVICES_URL).request.body as FormData;
    expect(body.get('DeviceType')).toBe('Laptop');
    expect(body.get('BranchId')).toBe('1');
    expect(body.get('OsName')).toBe('Microsoft Windows 10 Pro');
    expect(body.get('OsVersion')).toBe('10.0.19045');
    expect(body.get('OsBuild')).toBe('19045.5011');
    expect(body.get('TpmVersion')).toBe('2.0');
    expect(body.get('SecureBoot')).toBe('true');
    expect(body.get('Win11Ready')).toBe('true');
    expect(body.get('LastScanAt')).toBe('2026-10-26T09:30:00.000Z');
  });

  it('sends "Unknown" checks (no admin rights) as empty', async () => {
    await importScan({ ...SCAN, tpmVersion: 'Unknown', secureBoot: 'Unknown', win11Ready: 'Unknown' });

    expect(systemSection()!.textContent).toContain('Unknown');
    component.saveDevices();

    const body = http.expectOne(DEVICES_URL).request.body as FormData;
    expect(body.get('TpmVersion')).toBe('');
    expect(body.get('SecureBoot')).toBe('');
    expect(body.get('Win11Ready')).toBe('');
  });

  it('reads the console user from a file named assethub-<PC name>.json', async () => {
    await importScan({ ...SCAN, userName: 'Sara.Omar', userDomain: 'SOFICOPHARM\\Sara.Omar' }, 'assethub-HQ-PC-17.json');

    expect(component.devicesToAdd[0].deviceName).toBe('HQ-DEV-SAP-GJAM');
    expect(component.devicesToAdd[0].internalNotes).toContain('Username: Sara.Omar');
    expect(component.devicesToAdd[0].internalNotes).toContain('User Domain: SOFICOPHARM\\Sara.Omar');
  });

  it('still reads a file from the old script', async () => {
    const { osBuild, tpmVersion, secureBoot, win11Ready, scanDate, ...old } = SCAN;
    await importScan({ ...old, ipv4: '10.50.12.103', gpu: 'Intel(R) Iris(R) Xe Graphics' }, 'assethub-device-info.json');

    expect(component.devicesToAdd[0].gpu).toBe('Intel(R) Iris(R) Xe Graphics');
    expect(component.devicesToAdd[0].os.osName).toBe('Microsoft Windows 10 Pro');
    expect(component.devicesToAdd[0].os.lastScanAt).toBe('');
  });

  it('has no System section and sends no OS fields for other types', async () => {
    Object.assign(component.devicesToAdd[0], { deviceType: 'Bag', deviceName: 'Bag 1' });
    component.devicesToAdd[0].os.osName = 'Leftover';
    fixture.detectChanges();
    await fixture.whenStable();

    expect(systemSection()).toBeNull();
    component.saveDevices();

    const body = http.expectOne(DEVICES_URL).request.body as FormData;
    expect(body.get('OsName')).toBe('');
    expect(body.get('BranchId')).toBe('');
  });
});
