import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { vi } from 'vitest';

import { AddDevice } from './add-device';
import { NotificationService } from '../../core/notification.service';
import { environment } from '../../../environments/environment';
import { flushBranches } from '../../testing/http-helpers';

const DEVICES_URL = `${environment.apiUrl}/Devices`;
const CHECK_URL = `${environment.apiUrl}/Devices/check-serial`;
const SIM_PLANS_URL = `${environment.apiUrl}/SimPlans`;

describe('AddDevice serial numbers', () => {
  let fixture: ComponentFixture<AddDevice>;
  let component: AddDevice;
  let http: HttpTestingController;
  let router: Router;
  let notify: NotificationService;
  let el: HTMLElement;

  const cards = () => Array.from(el.querySelectorAll<HTMLElement>('.device-card'));
  const serialInputs = () => Array.from(el.querySelectorAll<HTMLInputElement>('input[placeholder="Enter Serial Number"]'));
  const nameInputs = () => Array.from(el.querySelectorAll<HTMLInputElement>('input[placeholder="e.g. Ahmed Laptop"]'));
  const fieldErrors = (card: HTMLElement) => Array.from(card.querySelectorAll('.field-error')).map(e => e.textContent!.trim());
  const saveButton = () => el.querySelector<HTMLButtonElement>('button.primary-btn')!;

  function type(input: HTMLInputElement, value: string) {
    input.value = value;
    input.dispatchEvent(new Event('input'));
  }

  async function addDevices(count: number) {
    // Click like a user: a DOM event is what schedules a render in a zoneless app.
    for (let i = 1; i < count; i++) el.querySelector<HTMLButtonElement>('.add-device-line-btn')!.click();
    component.devicesToAdd.forEach(d => (d.kind ??= 'device'));
    fixture.changeDetectorRef.detectChanges();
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
    router = TestBed.inject(Router);
    notify = TestBed.inject(NotificationService);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);
    component.devicesToAdd[0].kind = 'device'; // these tests are about the "Device" form
    await fixture.whenStable();
  });

  afterEach(() => {
    flushBranches(http);
    http.verify();
  });

  it('checks the normalized serial on blur and shows the error immediately, disabling Save', async () => {
    type(serialInputs()[0], '  cl7wnl3 ');
    serialInputs()[0].dispatchEvent(new Event('blur'));

    const req = http.expectOne(r => r.url === CHECK_URL);
    expect(req.request.params.get('serial')).toBe('CL7WNL3');
    expect(req.request.params.has('excludeCode')).toBe(false);

    req.flush({ exists: true, deviceCode: 'DEV-0012', deviceName: 'Dell Latitude' });

    // No whenStable()/detectChanges() here: the component must render on its own.
    expect(fieldErrors(cards()[0])).toEqual(['Already used by DEV-0012 - Dell Latitude']);
    expect(saveButton().disabled).toBe(true);
  });

  it('clears the error when the serial is edited again', async () => {
    type(serialInputs()[0], 'CL7WNL3');
    serialInputs()[0].dispatchEvent(new Event('blur'));
    http.expectOne(r => r.url === CHECK_URL).flush({ exists: true, deviceCode: 'DEV-0002', deviceName: 'X' });

    type(serialInputs()[0], 'CL7WNL4');
    await fixture.whenStable();

    expect(fieldErrors(cards()[0])).toEqual([]);
  });

  it('does not check an empty serial (devices without a serial are allowed)', async () => {
    type(serialInputs()[0], '   ');
    serialInputs()[0].dispatchEvent(new Event('blur'));

    http.expectNone(r => r.url === CHECK_URL);
    expect(fieldErrors(cards()[0])).toEqual([]);
  });

  it('flags serials repeated inside the batch (ignoring case and spaces) and sends nothing', async () => {
    await addDevices(3);
    nameInputs().forEach((input, i) => type(input, `Laptop ${i + 1}`));
    type(serialInputs()[0], ' abc-1');
    type(serialInputs()[1], 'XYZ-9');
    type(serialInputs()[2], 'ABC-1 ');
    await fixture.whenStable();

    // Device Type is required; Printer also needs the serial these tests are about.
    component.devicesToAdd.forEach(d => (d.deviceType = 'Printer'));
    component.saveDevices();

    http.expectNone(DEVICES_URL);
    expect(fieldErrors(cards()[0])).toEqual(['Same serial as Device #3 in this batch']);
    expect(fieldErrors(cards()[1])).toEqual([]);
    expect(fieldErrors(cards()[2])).toEqual(['Same serial as Device #1 in this batch']);
    expect(notify.toast()?.message).toBe('Some serial numbers are repeated in this batch.');
  });

  it('saves one at a time, keeps only the device that got 409 with its data, and toasts the API message', async () => {
    await addDevices(3);
    nameInputs().forEach((input, i) => type(input, `Laptop ${i + 1}`));
    serialInputs().forEach((input, i) => type(input, `SN-${i + 1}`));
    await fixture.whenStable();

    // Device Type is required; Printer also needs the serial these tests are about.
    component.devicesToAdd.forEach(d => (d.deviceType = 'Printer'));
    component.saveDevices();

    // Sequential: the second request is only sent after the first answers.
    http.expectOne(DEVICES_URL).flush({ deviceCode: 'DEV-0010' });
    http.expectOne(DEVICES_URL).flush(
      { message: 'Serial number SN-2 already exists on device DEV-0002 (HQ-DEV-SAP-GJAM)' },
      { status: 409, statusText: 'Conflict' }
    );
    http.expectOne(DEVICES_URL).flush({ deviceCode: 'DEV-0011' });

    expect(component.devicesToAdd.length).toBe(1);
    expect(component.devicesToAdd[0].deviceName).toBe('Laptop 2');
    expect(component.devicesToAdd[0].serialNumber).toBe('SN-2');

    const card = cards()[0];
    expect(card.classList).toContain('has-error');
    expect(card.querySelector('.save-error')!.textContent!.trim())
      .toBe('Not saved: Serial number SN-2 already exists on device DEV-0002 (HQ-DEV-SAP-GJAM)');
    expect(notify.toast()?.message)
      .toBe('2 saved, 1 not saved. Laptop 2: Serial number SN-2 already exists on device DEV-0002 (HQ-DEV-SAP-GJAM)');
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('sends the normalized serial and navigates when every device saves', async () => {
    type(nameInputs()[0], 'Laptop');
    type(serialInputs()[0], ' cl7wnl3 ');
    await fixture.whenStable();

    // Device Type is required; Printer also needs the serial these tests are about.
    component.devicesToAdd.forEach(d => (d.deviceType = 'Printer'));
    component.saveDevices();

    const req = http.expectOne(DEVICES_URL);
    expect((req.request.body as FormData).get('SerialNumber')).toBe('CL7WNL3');
    req.flush({ deviceCode: 'DEV-0010' });

    expect(router.navigate).toHaveBeenCalledWith(['/devices']);
  });

  it('checks the serial right after a system-info import', async () => {
    const json = JSON.stringify({
      hostName: 'HQ-PC-01', serviceTag: 'cl7wnl3', systemManufacturer: 'Dell',
      cpu: 'Intel Core i7', totalPhysicalMemory: '16 GB', hardDriveSpace: [{ sizeGB: 512 }]
    });
    const file = new File([json], 'info.json', { type: 'application/json' });
    const input = document.createElement('input');
    Object.defineProperty(input, 'files', { value: [file] });

    component.onDeviceScanFile({ target: input } as unknown as Event, 0);
    await vi.waitFor(() => http.expectOne(r => r.url === CHECK_URL && r.params.get('serial') === 'CL7WNL3')
      .flush({ exists: true, deviceCode: 'DEV-0002', deviceName: 'HQ-DEV-SAP-GJAM' }));

    expect(fieldErrors(cards()[0])).toEqual(['Already used by DEV-0002 - HQ-DEV-SAP-GJAM']);
    expect(saveButton().disabled).toBe(true);
  });
});

describe('AddDevice required hardware (Laptop / Desktop)', () => {
  let fixture: ComponentFixture<AddDevice>;
  let component: AddDevice;
  let http: HttpTestingController;
  let notify: NotificationService;
  let el: HTMLElement;

  const cards = () => Array.from(el.querySelectorAll<HTMLElement>('.device-card'));
  const fieldErrors = (card: HTMLElement) => Array.from(card.querySelectorAll('.field-error')).map(e => e.textContent!.trim());
  const requiredLabels = (card: HTMLElement) =>
    Array.from(card.querySelectorAll('label'))
      .filter(l => l.querySelector('span')?.textContent === '*')
      .map(l => l.textContent!.replace('*', '').trim());
  // [name] on an ngModel input feeds NgModel, not the DOM, so fields are identified by placeholder.
  const invalidPlaceholders = (card: HTMLElement) =>
    Array.from(card.querySelectorAll('.invalid')).map(e => e.getAttribute('placeholder'));

  function fill(index: number, values: Partial<AddDevice['devicesToAdd'][number]>) {
    Object.assign(component.devicesToAdd[index], { kind: 'device', ...values });
  }

  async function render() {
    fixture.changeDetectorRef.detectChanges();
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
    notify = TestBed.inject(NotificationService);
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    component.devicesToAdd[0].kind = 'device';
    await fixture.whenStable();
  });

  afterEach(() => {
    flushBranches(http);
    http.verify();
  });

  it('marks RAM, Storage 1 and CPU as required only for Laptop and Desktop', async () => {
    fill(0, { deviceType: 'Bag' });
    await render();
    expect(requiredLabels(cards()[0])).not.toContain('CPU');

    fill(0, { deviceType: 'Laptop' });
    await render();
    expect(requiredLabels(cards()[0])).toEqual(expect.arrayContaining(['CPU', 'RAM', 'Storage 1']));

    fill(0, { deviceType: 'Desktop' });
    await render();
    expect(requiredLabels(cards()[0])).toEqual(expect.arrayContaining(['CPU', 'RAM', 'Storage 1']));
  });

  it('blocks Save for a Laptop without CPU and highlights the field', async () => {
    fill(0, { deviceName: 'HQ laptop', serialNumber: 'SN-L1', deviceType: 'Laptop', ram: '16 GB', storage1: '512 GB', cpu: '  ' });

    component.saveDevices();
    await render();

    http.expectNone(`${environment.apiUrl}/Devices`);
    expect(fieldErrors(cards()[0])).toEqual(['CPU is required for Laptop (N/A is not accepted).']);
    expect(invalidPlaceholders(cards()[0])).toEqual(['e.g. Intel Core i7']);
    expect(cards()[0].classList).toContain('has-error');
    expect(notify.toast()?.message).toBe('Device #1 (Laptop): CPU required.');
  });

  it('checks every device in a multi-device submit and sends nothing until all are complete', async () => {
    component.addAnotherDevice();
    component.addAnotherDevice();
    fill(0, { deviceName: 'Bag', deviceType: 'Bag' });
    fill(1, { deviceName: 'Desk', serialNumber: 'SN-D1', deviceType: 'desktop', cpu: 'i5' });
    fill(2, { deviceName: 'Lap', serialNumber: 'SN-L2', deviceType: 'Laptop', ram: '8 GB', storage1: '256 GB', cpu: 'i7' });

    component.saveDevices();
    await render();

    http.expectNone(`${environment.apiUrl}/Devices`);
    expect(fieldErrors(cards()[0])).toEqual([]);
    expect(fieldErrors(cards()[1])).toEqual(['RAM is required for desktop (N/A is not accepted).', 'Storage is required for desktop (N/A is not accepted).']);
    expect(fieldErrors(cards()[2])).toEqual([]);
    expect(notify.toast()?.message).toBe('Device #2 (desktop): RAM, Storage required.');

    // Storage 2 alone also counts, because it is what is sent as Storage.
    fill(1, { ram: '8 GB', storage2: '1 TB' });
    component.saveDevices();
    for (let i = 0; i < 3; i++) http.expectOne(`${environment.apiUrl}/Devices`).flush({ deviceCode: `DEV-000${i}` });
  });

  it('saves a Bag without CPU, RAM or Storage', async () => {
    fill(0, { deviceName: 'Laptop bag', deviceType: 'Bag' });

    component.saveDevices();

    const req = http.expectOne(`${environment.apiUrl}/Devices`);
    expect((req.request.body as FormData).get('Cpu')).toBe('');
    req.flush({ deviceCode: 'DEV-0010' });
  });

  it('highlights required fields the system-info import did not fill', async () => {
    const json = JSON.stringify({ hostName: 'HQ-PC-02', totalPhysicalMemory: '16 GB', hardDriveSpace: [{ sizeGB: 256 }] });
    const file = new File([json], 'info.json', { type: 'application/json' });
    const input = document.createElement('input');
    Object.defineProperty(input, 'files', { value: [file] });

    component.onDeviceScanFile({ target: input } as unknown as Event, 0);
    await vi.waitFor(() => expect(component.devicesToAdd[0].deviceType).toBe('Laptop'));
    await render();

    expect(fieldErrors(cards()[0])).toEqual(['Serial Number is required for Laptop.', 'CPU is required for Laptop (N/A is not accepted).']);
    expect(notify.toast()?.message).toBe('System info loaded, but Serial Number, CPU are still required for Laptop.');
  });
});

describe('AddDevice required type and serial, N/A and screen size', () => {
  let fixture: ComponentFixture<AddDevice>;
  let component: AddDevice;
  let http: HttpTestingController;
  let notify: NotificationService;
  let el: HTMLElement;

  const card = () => el.querySelector<HTMLElement>('.device-card')!;
  const fieldErrors = () => Array.from(card().querySelectorAll('.field-error')).map(e => e.textContent!.trim());
  const labelText = (start: string) =>
    Array.from(card().querySelectorAll('label')).map(l => l.textContent!.trim()).find(t => t.startsWith(start));
  const fill = (values: Partial<AddDevice['devicesToAdd'][number]>) => Object.assign(component.devicesToAdd[0], { kind: 'device', ...values });

  async function render() {
    fixture.changeDetectorRef.detectChanges();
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
    notify = TestBed.inject(NotificationService);
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    component.devicesToAdd[0].kind = 'device';
    await fixture.whenStable();
  });

  afterEach(() => {
    flushBranches(http);
    http.verify();
  });

  it('always marks Device Type as required and blocks Save without it', async () => {
    fill({ deviceName: 'No type', serialNumber: 'SN-1' });
    await render();
    expect(labelText('Device Type')).toBe('Device Type *');

    component.saveDevices();
    await render();

    http.expectNone(DEVICES_URL);
    expect(fieldErrors()).toEqual(['Device Type is required.']);
    expect(notify.toast()?.message).toBe('Device #1: Device Type required.');
  });

  it('marks Serial Number as required except for Bag', async () => {
    const cases: [string, boolean][] = [['', true], ['Printer', true], ['Laptop', true], ['Bag', false], ['bag', false]];
    for (const [type, required] of cases) {
      fill({ deviceType: type });
      await render();
      expect(labelText('Serial Number')).toBe(required ? 'Serial Number *' : 'Serial Number');
    }
  });

  it('blocks Save for a Printer without serial, but saves a Bag without one', async () => {
    fill({ deviceName: 'HQ printer', deviceType: 'Printer', serialNumber: '   ' });
    component.saveDevices();
    await render();

    http.expectNone(DEVICES_URL);
    expect(fieldErrors()).toEqual(['Serial Number is required for Printer.']);

    fill({ deviceType: 'Bag' });
    component.saveDevices();
    http.expectOne(DEVICES_URL).flush({ deviceCode: 'DEV-0001' });
  });

  it('does not accept N/A for a Laptop, but does for other types', async () => {
    fill({ deviceName: 'Lap', deviceType: 'Laptop', serialNumber: 'SN-2', ram: 'N/A', storage1: '512 GB', cpu: 'n/a' });
    component.saveDevices();
    await render();

    http.expectNone(DEVICES_URL);
    expect(fieldErrors()).toEqual(['CPU is required for Laptop (N/A is not accepted).', 'RAM is required for Laptop (N/A is not accepted).']);
    expect(notify.toast()?.message).toBe('Device #1 (Laptop): RAM, CPU required.');

    fill({ deviceType: 'Printer' });
    component.saveDevices();
    const req = http.expectOne(DEVICES_URL);
    expect((req.request.body as FormData).get('Ram')).toBe('N/A');
    req.flush({ deviceCode: 'DEV-0002' });
  });

  it('shows Number of Screens next to Screen Size and sends the size with a "." decimal', async () => {
    await render();
    expect(labelText('Number of Screens')).toBe('Number of Screens');
    expect(card().querySelector('input[placeholder="e.g. 15.6"]')).not.toBeNull();

    fill({ deviceName: 'Bag', deviceType: 'Bag', screenSizeInches: 15.6 });
    component.saveDevices();

    const req = http.expectOne(DEVICES_URL);
    expect((req.request.body as FormData).get('ScreenSizeInches')).toBe('15.6');
    req.flush({ deviceCode: 'DEV-0003' });
  });

  it('rejects a screen size outside 7-100 or with two decimals', async () => {
    fill({ deviceName: 'Bag', deviceType: 'Bag', screenSizeInches: 6.5 });
    await render();
    expect(fieldErrors()).toEqual(['Screen size must be between 7 and 100 inches.']);

    component.saveDevices();
    http.expectNone(DEVICES_URL);
    expect(notify.toast()?.message).toBe('Device #1: Screen size must be between 7 and 100 inches.');

    fill({ screenSizeInches: 15.65 });
    await render();
    expect(fieldErrors()).toEqual(['Use at most one decimal, e.g. 15.6.']);
  });

  it('reads the screen size from a system-info import', async () => {
    const json = JSON.stringify({
      hostName: 'HQ-PC-03', serviceTag: 'abc123', cpu: 'i7', totalPhysicalMemory: '16 GB',
      hardDriveSpace: [{ sizeGB: 512 }], screenSizeInches: '14 in'
    });
    const file = new File([json], 'info.json', { type: 'application/json' });
    const input = document.createElement('input');
    Object.defineProperty(input, 'files', { value: [file] });

    component.onDeviceScanFile({ target: input } as unknown as Event, 0);
    await vi.waitFor(() => http.expectOne(r => r.url === CHECK_URL).flush({ exists: false, deviceCode: null, deviceName: null }));

    expect(component.devicesToAdd[0].screenSizeInches).toBe(14);
    expect(notify.toast()?.message).toBe('System info loaded successfully');
  });
});

describe('AddDevice choice cards, SIM Line and Mobile forms (Phase 4)', () => {
  let fixture: ComponentFixture<AddDevice>;
  let component: AddDevice;
  let http: HttpTestingController;
  let notify: NotificationService;
  let el: HTMLElement;

  const cards = () => Array.from(el.querySelectorAll<HTMLElement>('.device-card'));
  const kindCards = (card: HTMLElement) => Array.from(card.querySelectorAll<HTMLButtonElement>('.kind-card'));
  const fieldErrors = (card: HTMLElement) => Array.from(card.querySelectorAll('.field-error')).map(e => e.textContent!.trim());
  const sentForm = () => http.expectOne(DEVICES_URL);

  async function choose(card: HTMLElement, title: 'SIM Line' | 'Mobile Phone' | 'Device') {
    kindCards(card).find(b => b.querySelector('.kind-title')!.textContent!.trim() === title)!.click();
    await fixture.whenStable();
  }

  function type(input: HTMLInputElement | HTMLSelectElement, value: string) {
    input.value = value;
    input.dispatchEvent(new Event(input instanceof HTMLSelectElement ? 'change' : 'input'));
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
    notify = TestBed.inject(NotificationService);
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    await fixture.whenStable();
  });

  afterEach(() => {
    flushBranches(http);
    http.verify();
  });

  it('shows the six choice cards and no form until one is chosen', () => {
    const titles = kindCards(cards()[0]).map(b => b.querySelector('.kind-title')!.textContent!.trim());

    expect(titles).toEqual(['SIM Line', 'Mobile Phone', 'Tablet', 'USB Flash', 'USB Modem', 'Device']);
    expect(cards()[0].querySelector('input[placeholder="Enter Serial Number"]')).toBeNull();
    expect(cards()[0].querySelector('textarea')).toBeNull();
  });

  it('blocks Save while a device has no choice', () => {
    component.saveDevices();

    http.expectNone(DEVICES_URL);
    expect(notify.toast()?.message).toBe('Device #1: choose what to add first.');
  });

  it('gives each device of a multi-device submit its own choice', async () => {
    el.querySelector<HTMLButtonElement>('.add-device-line-btn')!.click();
    el.querySelector<HTMLButtonElement>('.add-device-line-btn')!.click();
    await fixture.whenStable();

    await choose(cards()[0], 'SIM Line');
    http.expectOne(SIM_PLANS_URL).flush([]);
    await choose(cards()[1], 'Mobile Phone');
    await choose(cards()[2], 'Device');

    expect(component.devicesToAdd.map(d => [d.kind, d.deviceType])).toEqual([['sim', 'SIM Line'], ['mobile', 'Mobile'], ['device', '']]);
    expect(cards()[0].querySelector('input[placeholder="e.g. 010 1234 5678"]')).not.toBeNull();
    expect(cards()[1].querySelector('input[placeholder="15 digits"]')).not.toBeNull();
    expect(cards()[2].querySelector('input[placeholder="Enter Serial Number"]')).not.toBeNull();
  });

  it('can go back to the choice cards with Change', async () => {
    await choose(cards()[0], 'Mobile Phone');

    el.querySelector<HTMLButtonElement>('.change-kind-btn')!.click();
    await fixture.whenStable();

    expect(kindCards(cards()[0]).length).toBe(6);
  });

  it('offers no SIM Line or Mobile type in the Device form', async () => {
    await choose(cards()[0], 'Device');

    const options = Array.from(cards()[0].querySelectorAll<HTMLOptionElement>('select option')).map(o => o.textContent!.trim());

    expect(options).toContain('Laptop');
    expect(options).not.toContain('Mobile');
    expect(options).not.toContain('SIM Line');
  });

  describe('SIM Line', () => {
    beforeEach(async () => {
      await choose(cards()[0], 'SIM Line');
      http.expectOne(SIM_PLANS_URL).flush([]);
    });

    const phoneInput = () => cards()[0].querySelector<HTMLInputElement>('input[placeholder="e.g. 010 1234 5678"]')!;

    it('has no IMEI, RAM, CPU or storage fields', () => {
      const labels = Array.from(cards()[0].querySelectorAll('label')).map(l => l.textContent!.replace('*', '').trim());

      expect(labels).toEqual(expect.arrayContaining(['Carrier', 'Phone Number', 'Notes', 'Internal Notes', 'Initial Status']));
      for (const hidden of ['Serial Number', 'IMEI', 'RAM', 'CPU', 'Storage 1', 'Device Type']) expect(labels).not.toContain(hidden);
      expect(Array.from(cards()[0].querySelectorAll('option')).map(o => o.textContent!.trim()))
        .toEqual(expect.arrayContaining(['Vodafone', 'Orange', 'Etisalat', 'WE']));
    });

    it('requires Carrier and Phone Number, but not a name', async () => {
      component.saveDevices();
      fixture.changeDetectorRef.detectChanges();
      await fixture.whenStable();

      http.expectNone(DEVICES_URL);
      expect(fieldErrors(cards()[0])).toEqual(['Carrier is required.', 'Phone Number is required.']);
      expect(notify.toast()?.message).toBe('Device #1 (SIM Line): Carrier, Phone Number required.');
    });

    it.each(['0101234567', '01312345678', '+201012345678', '0101234567x'])('rejects %s as an Egyptian mobile number', async phone => {
      type(phoneInput(), phone);
      await fixture.whenStable();

      expect(fieldErrors(cards()[0])).toEqual(['Enter a valid Egyptian mobile number: 11 digits starting with 010, 011, 012 or 015.']);

      component.devicesToAdd[0].simCarrier = 'WE';
      component.saveDevices();
      http.expectNone(DEVICES_URL);
    });

    it('sends the type, carrier and the number without spaces or dashes, and suggests the generated name', async () => {
      type(cards()[0].querySelector('select')!, 'Orange');
      type(phoneInput(), '012 3456-7890');
      await fixture.whenStable();

      expect(cards()[0].querySelector('.hint-text')!.textContent).toContain('Orange - 01234567890');

      component.saveDevices();
      const body = sentForm().request.body as FormData;
      expect(body.get('DeviceType')).toBe('SIM Line');
      expect(body.get('SimCarrier')).toBe('Orange');
      expect(body.get('PhoneNumber')).toBe('01234567890');
      expect(body.get('DeviceName')).toBe('');
      expect(body.get('SerialNumber')).toBe('');
      expect(body.get('Ram')).toBe('');
    });
  });

  describe('Mobile Phone', () => {
    beforeEach(async () => choose(cards()[0], 'Mobile Phone'));

    const imeiInput = () => cards()[0].querySelector<HTMLInputElement>('input[placeholder="15 digits"]')!;

    it('has IMEI instead of a serial, and optional RAM and Storage', () => {
      const labels = Array.from(cards()[0].querySelectorAll('label')).map(l => l.textContent!.trim());

      expect(labels).toEqual(expect.arrayContaining(['Device Name *', 'Brand *', 'Model *', 'IMEI *', 'RAM (Optional)', 'Storage (Optional)', 'Device Image']));
      expect(labels.some(l => l.startsWith('Serial Number'))).toBe(false);
      expect(labels.some(l => l.startsWith('Device Type'))).toBe(false);
    });

    it('requires Brand, Model and IMEI', async () => {
      component.devicesToAdd[0].deviceName = 'Phone';
      component.saveDevices();
      fixture.changeDetectorRef.detectChanges();
      await fixture.whenStable();

      http.expectNone(DEVICES_URL);
      expect(fieldErrors(cards()[0])).toEqual(['IMEI is required.', 'Brand is required for Mobile.', 'Model is required for Mobile.']);
      expect(notify.toast()?.message).toBe('Device #1 (Mobile): Brand, Model, IMEI required.');
    });

    it.each(['35123456789012', '3512345678901234', '35123456789012A'])('rejects %s as an IMEI', async imei => {
      type(imeiInput(), imei);
      await fixture.whenStable();

      expect(fieldErrors(cards()[0])).toEqual(['IMEI must be exactly 15 digits.']);
    });

    it('sends the IMEI without spaces, type Mobile and no serial', async () => {
      Object.assign(component.devicesToAdd[0], { deviceName: 'Sales phone', brand: 'Samsung', model: 'A55', ram: '8 GB', storage1: '256 GB' });
      type(imeiInput(), '35 123456 789012 3');
      await fixture.whenStable();

      component.saveDevices();
      const body = sentForm().request.body as FormData;
      expect(body.get('DeviceType')).toBe('Mobile');
      expect(body.get('ImeiSerial')).toBe('351234567890123');
      expect(body.get('SerialNumber')).toBe('');
      expect(body.get('Model')).toBe('A55');
      expect(body.get('Storage')).toBe('256 GB');
    });
  });

  describe('Device accessories', () => {
    beforeEach(async () => choose(cards()[0], 'Device'));

    const checkbox = (name: string) =>
      Array.from(cards()[0].querySelectorAll<HTMLLabelElement>('.checkbox-item')).find(l => l.textContent!.trim() === name)!.querySelector('input')!;
    const serialInput = (name: string) => cards()[0].querySelector<HTMLInputElement>(`input[placeholder="${name} serial (optional)"]`);

    it('offers Headphone next to Printer and Scanner', () => {
      const names = Array.from(cards()[0].querySelectorAll('.checkbox-item')).map(l => l.textContent!.trim());
      expect(names).toEqual(['Printer', 'Scanner', 'Headphone']);
    });

    it('shows a Serial Number input under a checked accessory and clears it when unchecked', async () => {
      expect(serialInput('Headphone')).toBeNull();

      checkbox('Headphone').click();
      await fixture.whenStable();
      type(serialInput('Headphone')!, 'HP-1');
      expect(component.devicesToAdd[0].headphoneSerial).toBe('HP-1');

      checkbox('Headphone').click();
      await fixture.whenStable();
      expect(serialInput('Headphone')).toBeNull();
      expect(component.devicesToAdd[0].headphoneSerial).toBe('');
    });

    it('sends the serial of checked accessories and none for unchecked ones', async () => {
      Object.assign(component.devicesToAdd[0], { deviceName: 'Bag', deviceType: 'Bag' });
      checkbox('Printer').click();
      checkbox('Headphone').click();
      await fixture.whenStable();
      type(serialInput('Printer')!, '  PR-7 ');
      component.devicesToAdd[0].scannerSerial = 'stale'; // not checked: must not be sent

      component.saveDevices();
      const body = sentForm().request.body as FormData;
      expect(body.get('Printer')).toBe('true');
      expect(body.get('PrinterSerial')).toBe('PR-7');
      expect(body.get('Scanner')).toBe('false');
      expect(body.get('ScannerSerial')).toBe('');
      expect(body.get('Headphone')).toBe('true');
      expect(body.get('HeadphoneSerial')).toBe('');
    });
  });
});

describe('AddDevice SIM Line plan and serial (Phase 5)', () => {
  let fixture: ComponentFixture<AddDevice>;
  let component: AddDevice;
  let http: HttpTestingController;
  let el: HTMLElement;

  const PLANS = [
    { id: 1, name: 'Red 500', carrier: 'Vodafone', planType: 'Voice & Data', details: null, isActive: true, createdAt: '', simLinesCount: 0 },
    { id: 2, name: 'Old Red', carrier: 'Vodafone', planType: 'Voice', details: null, isActive: false, createdAt: '', simLinesCount: 4 },
    { id: 3, name: 'Go 30', carrier: 'Orange', planType: 'Data', details: null, isActive: true, createdAt: '', simLinesCount: 0 }
  ];

  const card = () => el.querySelector<HTMLElement>('.device-card')!;
  const selects = () => Array.from(card().querySelectorAll<HTMLSelectElement>('select'));
  const carrierSelect = () => selects()[0];
  const planSelect = () => selects()[1];
  const planOptions = () => Array.from(planSelect().options).map(o => o.textContent!.trim());
  const serialInput = () => card().querySelector<HTMLInputElement>('input[placeholder="Printed on the SIM card"]')!;

  function type(input: HTMLInputElement | HTMLSelectElement, value: string) {
    input.value = value;
    input.dispatchEvent(new Event(input instanceof HTMLSelectElement ? 'change' : 'input'));
  }

  async function chooseCarrier(carrier: string) {
    type(carrierSelect(), carrier);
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
    await fixture.whenStable();

    Array.from(card().querySelectorAll<HTMLButtonElement>('.kind-card')).find(b => b.textContent!.includes('SIM Line'))!.click();
    http.expectOne(SIM_PLANS_URL).flush(PLANS);
    await fixture.whenStable();
  });

  afterEach(() => {
    flushBranches(http);
    http.verify();
  });

  it('disables the Plan dropdown until a carrier is chosen', () => {
    expect(planSelect().disabled).toBe(true);
    expect(planOptions()).toEqual(['Choose a carrier first']);
  });

  it('lists only the active plans of the chosen carrier as "Name — Type"', async () => {
    await chooseCarrier('Vodafone');

    expect(planSelect().disabled).toBe(false);
    expect(planOptions()).toEqual(['No plan', 'Red 500 — Voice & Data']);

    await chooseCarrier('Orange');
    expect(planOptions()).toEqual(['No plan', 'Go 30 — Data']);
  });

  it('clears the plan when the carrier changes', async () => {
    await chooseCarrier('Vodafone');
    component.devicesToAdd[0].simPlanId = 1;

    await chooseCarrier('Orange');

    expect(component.devicesToAdd[0].simPlanId).toBeNull();
  });

  it('sends the chosen plan and the normalized SIM serial', async () => {
    await chooseCarrier('Vodafone');
    type(planSelect(), planSelect().options[1].value);
    type(card().querySelector<HTMLInputElement>('input[placeholder="e.g. 010 1234 5678"]')!, '01012345678');
    type(serialInput(), ' 8920 01ab ');
    await fixture.whenStable();

    component.saveDevices();
    const req = http.expectOne(DEVICES_URL);
    const body = req.request.body as FormData;
    expect(body.get('SimPlanId')).toBe('1');
    expect(body.get('SerialNumber')).toBe('8920 01AB');
    req.flush({ deviceCode: 'DEV-0100' });
  });

  it('checks the SIM serial on blur like other serials', () => {
    type(serialInput(), 'abc123');
    serialInput().dispatchEvent(new Event('blur'));

    http.expectOne(r => r.url === CHECK_URL && r.params.get('serial') === 'ABC123')
      .flush({ exists: true, deviceCode: 'DEV-0002', deviceName: 'Laptop' });

    expect(Array.from(card().querySelectorAll('.field-error')).map(e => e.textContent!.trim())).toEqual(['Already used by DEV-0002 - Laptop']);
    expect(el.querySelector<HTMLButtonElement>('button.primary-btn')!.disabled).toBe(true);
  });

  it('quick-adds a plan of the selected carrier and selects it', async () => {
    await chooseCarrier('Orange');
    Array.from(card().querySelectorAll<HTMLButtonElement>('.add-mini-btn')).find(b => b.textContent!.includes('+ Add'))!.click();
    await fixture.whenStable();

    expect(card().querySelector('.inline-add-box .hint-text')!.textContent!.trim()).toBe('New Orange plan');
    type(card().querySelector<HTMLInputElement>('input[name="newPlanName"]')!, ' Go 60 ');
    type(card().querySelector<HTMLSelectElement>('.inline-add-box select')!, 'Voice & Data');
    await fixture.whenStable();
    card().querySelector<HTMLButtonElement>('.inline-add-box .save-mini-btn')!.click();

    const req = http.expectOne(r => r.method === 'POST' && r.url === SIM_PLANS_URL);
    expect(req.request.body).toEqual({ name: 'Go 60', carrier: 'Orange', planType: 'Voice & Data', details: null, isActive: true });
    req.flush({ id: 9, name: 'Go 60', carrier: 'Orange', planType: 'Voice & Data', details: null, isActive: true, createdAt: '', simLinesCount: 0 });
    await fixture.whenStable();

    expect(component.devicesToAdd[0].simPlanId).toBe(9);
    expect(planOptions()).toContain('Go 60 — Voice & Data');
    expect(card().querySelector('.inline-add-box')).toBeNull();
  });
});

describe('AddDevice Tablet, USB Flash and USB Modem forms (Phase 5)', () => {
  let fixture: ComponentFixture<AddDevice>;
  let component: AddDevice;
  let http: HttpTestingController;
  let notify: NotificationService;
  let el: HTMLElement;

  const card = () => el.querySelector<HTMLElement>('.device-card')!;
  const fieldErrors = () => Array.from(card().querySelectorAll('.field-error')).map(e => e.textContent!.trim());
  const labels = () => Array.from(card().querySelectorAll('label')).map(l => l.textContent!.replace(/\s+/g, ' ').trim());
  const input = (placeholder: string) => card().querySelector<HTMLInputElement>(`input[placeholder="${placeholder}"]`)!;
  const device = () => component.devicesToAdd[0];

  function type(element: HTMLInputElement | HTMLSelectElement, value: string) {
    element.value = value;
    element.dispatchEvent(new Event(element instanceof HTMLSelectElement ? 'change' : 'input'));
  }

  async function choose(title: string) {
    Array.from(card().querySelectorAll<HTMLButtonElement>('.kind-card'))
      .find(b => b.querySelector('.kind-title')!.textContent!.trim() === title)!.click();
    await fixture.whenStable();
  }

  async function saveAndRender() {
    component.saveDevices();
    fixture.changeDetectorRef.detectChanges();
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
    notify = TestBed.inject(NotificationService);
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    await fixture.whenStable();
  });

  afterEach(() => {
    flushBranches(http);
    http.verify();
  });

  it('no longer offers Tablet in the Device form\'s type list', async () => {
    await choose('Device');

    const options = Array.from(card().querySelectorAll('select option')).map(o => o.textContent!.trim());
    expect(options).toContain('Laptop');
    expect(options).not.toContain('Tablet');
  });

  describe('Tablet', () => {
    beforeEach(() => choose('Tablet'));

    it('shows its fields, with IMEI optional and Serial required', () => {
      expect(device().deviceType).toBe('Tablet');
      expect(labels()).toEqual(expect.arrayContaining([
        'Device Name *', 'IMEI (Optional)', 'Serial Number *', 'Device Image', 'Brand *', 'Model *',
        'RAM (Optional)', 'Storage (Optional)', 'Screen Size (inches) (Optional)', 'Notes', 'Internal Notes', 'Initial Status'
      ]));
    });

    it('requires Brand, Model and Serial Number', async () => {
      device().deviceName = 'Sales tablet';
      await saveAndRender();

      http.expectNone(DEVICES_URL);
      expect(fieldErrors()).toEqual(['Serial Number is required for Tablet.', 'Brand is required for Tablet.', 'Model is required for Tablet.']);
      expect(notify.toast()?.message).toBe('Device #1 (Tablet): Brand, Model, Serial Number required.');
    });

    it('rejects an IMEI that is not 15 digits, but saves without one', async () => {
      Object.assign(device(), { deviceName: 'Tab', brand: 'Samsung', model: 'Tab S9', serialNumber: 'R52W' });
      type(input('15 digits'), '1234');
      await fixture.whenStable();

      expect(fieldErrors()).toEqual(['IMEI must be exactly 15 digits.']);
      component.saveDevices();
      http.expectNone(DEVICES_URL);

      type(input('15 digits'), '');
      await fixture.whenStable();
      component.saveDevices();
      const body = http.expectOne(DEVICES_URL).request.body as FormData;
      expect(body.get('ImeiSerial')).toBe('');
    });

    it('sends type Tablet with serial, IMEI and screen size', async () => {
      Object.assign(device(), { deviceName: 'Tab', brand: 'Samsung', model: 'Tab S9', screenSizeInches: 11 });
      type(input('Enter Serial Number'), ' r52w ');
      type(input('15 digits'), '35 123456 789012 3');
      await fixture.whenStable();

      component.saveDevices();
      const body = http.expectOne(DEVICES_URL).request.body as FormData;
      expect(body.get('DeviceType')).toBe('Tablet');
      expect(body.get('SerialNumber')).toBe('R52W');
      expect(body.get('ImeiSerial')).toBe('351234567890123');
      expect(body.get('ScreenSizeInches')).toBe('11');
      expect(body.get('SimCarrier')).toBe('');
    });
  });

  describe('USB Flash', () => {
    beforeEach(() => choose('USB Flash'));

    it('offers the capacities and requires Brand and Capacity, but not a name or serial', async () => {
      const capacities = Array.from(card().querySelectorAll<HTMLSelectElement>('select')[1].options).map(o => o.textContent!.trim());
      expect(capacities).toEqual(['Select capacity', '8 GB', '16 GB', '32 GB', '64 GB', '128 GB', '256 GB', '512 GB', '1 TB']);

      await saveAndRender();

      http.expectNone(DEVICES_URL);
      expect(fieldErrors()).toEqual(['Brand is required for USB Flash.', 'Capacity is required.']);
      expect(notify.toast()?.message).toBe('Device #1 (USB Flash): Brand, Capacity required.');
    });

    it('adds another capacity with "+ Add" and selects it', async () => {
      card().querySelector<HTMLButtonElement>('.add-mini-btn')!.click();
      await fixture.whenStable();
      type(input('e.g. 2 TB'), ' 2 TB ');
      await fixture.whenStable();
      card().querySelector<HTMLButtonElement>('.inline-add-box .save-mini-btn')!.click();
      await fixture.whenStable();

      expect(device().storage1).toBe('2 TB');
      expect(component.capacityOptions).toContain('2 TB');
    });

    it('suggests the generated name and sends the capacity as Storage', async () => {
      const [brand, capacity] = Array.from(card().querySelectorAll<HTMLSelectElement>('select'));
      type(brand, 'Kingston');
      type(capacity, '64 GB');
      await fixture.whenStable();

      expect(card().querySelector('.hint-text')!.textContent).toContain('Kingston 64 GB Flash');

      component.saveDevices();
      const body = http.expectOne(DEVICES_URL).request.body as FormData;
      expect(body.get('DeviceType')).toBe('USB Flash');
      expect(body.get('DeviceName')).toBe('');
      expect(body.get('Brand')).toBe('Kingston');
      expect(body.get('Storage')).toBe('64 GB');
      expect(body.get('SerialNumber')).toBe('');
    });
  });

  describe('USB Modem', () => {
    beforeEach(async () => {
      await choose('USB Modem');
      http.expectOne(SIM_PLANS_URL).flush([
        { id: 1, name: 'Data 50', carrier: 'Vodafone', planType: 'Data', details: null, isActive: true, createdAt: '', simLinesCount: 0 },
        { id: 2, name: 'Go 30', carrier: 'Orange', planType: 'Data', details: null, isActive: true, createdAt: '', simLinesCount: 0 }
      ]);
      await fixture.whenStable();
    });

    it('shows IMEI, carrier, number, plan and SIM serial, but no hardware', () => {
      expect(device().deviceType).toBe('USB Modem');
      expect(labels()).toEqual(expect.arrayContaining([
        'Brand (Optional)', 'Model (Optional)', 'IMEI *', 'Carrier *', 'Plan (Optional)', 'Phone Number *', 'SIM Serial Number (Optional)', 'Device Name (Optional)'
      ]));
      expect(labels().some(l => l.startsWith('RAM') || l.startsWith('CPU'))).toBe(false);
    });

    it('requires IMEI, Carrier and Phone Number', async () => {
      await saveAndRender();

      http.expectNone(DEVICES_URL);
      expect(fieldErrors()).toEqual(['IMEI is required.', 'Carrier is required.', 'Phone Number is required.']);
      expect(notify.toast()?.message).toBe('Device #1 (USB Modem): IMEI, Carrier, Phone Number required.');
    });

    it('lists only the carrier\'s plans and sends everything, suggesting "{Carrier} Modem - {Number}"', async () => {
      const selects = () => Array.from(card().querySelectorAll<HTMLSelectElement>('select'));
      type(selects()[1], 'Vodafone');
      await fixture.whenStable();
      expect(Array.from(selects()[2].options).map(o => o.textContent!.trim())).toEqual(['No plan', 'Data 50 — Data']);

      type(selects()[2], selects()[2].options[1].value);
      type(input('15 digits'), '351234567890123');
      type(input('e.g. 010 1234 5678'), '010 1234 5678');
      type(input('Printed on the SIM card'), 'icc9');
      await fixture.whenStable();
      expect(card().querySelector('.hint-text')!.textContent).toContain('Vodafone Modem - 01012345678');

      component.saveDevices();
      const body = http.expectOne(DEVICES_URL).request.body as FormData;
      expect(body.get('DeviceType')).toBe('USB Modem');
      expect(body.get('ImeiSerial')).toBe('351234567890123');
      expect(body.get('SimCarrier')).toBe('Vodafone');
      expect(body.get('PhoneNumber')).toBe('01012345678');
      expect(body.get('SimPlanId')).toBe('1');
      expect(body.get('SerialNumber')).toBe('ICC9');
      expect(body.get('Ram')).toBe('');
    });
  });
});
