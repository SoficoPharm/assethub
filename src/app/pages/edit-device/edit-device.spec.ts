import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { vi } from 'vitest';

import { EditDevice } from './edit-device';
import { NotificationService } from '../../core/notification.service';
import { environment } from '../../../environments/environment';
import { flushBranches } from '../../testing/http-helpers';

const DEVICE_URL = `${environment.apiUrl}/Devices/by-code/DEV-0003`;
const CHECK_URL = `${environment.apiUrl}/Devices/check-serial`;
const SIM_PLANS_URL = `${environment.apiUrl}/SimPlans`;

describe('EditDevice serial numbers', () => {
  let fixture: ComponentFixture<EditDevice>;
  let http: HttpTestingController;
  let notify: NotificationService;
  let el: HTMLElement;

  const serialInput = () => el.querySelector<HTMLInputElement>('input[name="serialNumber"]')!;
  const fieldError = () => el.querySelector('.field-error')?.textContent?.trim() ?? '';
  const saveButton = () => el.querySelector<HTMLButtonElement>('button.primary-btn')!;

  beforeEach(async () => {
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
    el = fixture.nativeElement;
    http = TestBed.inject(HttpTestingController);
    notify = TestBed.inject(NotificationService);
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);

    fixture.detectChanges();
    http.expectOne(DEVICE_URL).flush({
      id: 1002, name: 'Spare laptop', code: 'DEV-0003', serialNumber: 'OWN-SERIAL', status: 'Available',
      type: 'Laptop', platform: 'Windows', brand: 'Dell', model: 'Latitude', assignedUser: '—',
      ram: '16 GB', storage1: '512 GB', cpu: 'Intel Core i7'
    });
    await fixture.whenStable();
  });

  afterEach(() => {
    flushBranches(http);
    http.verify();
  });

  function blurWith(value: string) {
    serialInput().value = value;
    serialInput().dispatchEvent(new Event('input'));
    serialInput().dispatchEvent(new Event('blur'));
  }

  it('checks excluding the device being edited and shows the error immediately', () => {
    blurWith('cl7wnl3');

    const req = http.expectOne(r => r.url === CHECK_URL);
    expect(req.request.params.get('serial')).toBe('CL7WNL3');
    expect(req.request.params.get('excludeCode')).toBe('DEV-0003');
    req.flush({ exists: true, deviceCode: 'DEV-0002', deviceName: 'HQ-DEV-SAP-GJAM' });

    // No whenStable()/detectChanges(): the component must render on its own.
    expect(fieldError()).toBe('Already used by DEV-0002 - HQ-DEV-SAP-GJAM');
    expect(saveButton().disabled).toBe(true);
  });

  it('keeps Save enabled when the serial is free', () => {
    blurWith('NEW-SERIAL');
    http.expectOne(r => r.url === CHECK_URL).flush({ exists: false, deviceCode: null, deviceName: null });

    expect(fieldError()).toBe('');
    expect(saveButton().disabled).toBe(false);
  });

  it('shows the 409 message from the API in the toast', () => {
    saveButton().click();

    http.expectOne(DEVICE_URL).flush(
      { message: 'Serial number OWN-SERIAL already exists on device DEV-0002 (HQ-DEV-SAP-GJAM)' },
      { status: 409, statusText: 'Conflict' }
    );
    // After a 409 the field is re-checked so the inline error appears too.
    http.expectOne(r => r.url === CHECK_URL).flush({ exists: true, deviceCode: 'DEV-0002', deviceName: 'HQ-DEV-SAP-GJAM' });

    expect(notify.toast()?.message).toBe('Serial number OWN-SERIAL already exists on device DEV-0002 (HQ-DEV-SAP-GJAM)');
    expect(fieldError()).toBe('Already used by DEV-0002 - HQ-DEV-SAP-GJAM');
  });
});

describe('EditDevice required hardware and delete permission', () => {
  let fixture: ComponentFixture<EditDevice>;
  let http: HttpTestingController;
  let notify: NotificationService;
  let el: HTMLElement;

  const fieldErrors = () => Array.from(el.querySelectorAll('.field-error')).map(e => e.textContent!.trim());
  const deleteButton = () => Array.from(el.querySelectorAll('button')).find(b => b.textContent!.includes('Delete Device'));

  async function setup(role: string, device: Record<string, unknown>) {
    localStorage.setItem('currentUser', JSON.stringify({ id: 1, fullName: 'Test', userName: 'test', role }));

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
    el = fixture.nativeElement;
    http = TestBed.inject(HttpTestingController);
    notify = TestBed.inject(NotificationService);
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);

    fixture.detectChanges();
    http.expectOne(DEVICE_URL).flush({
      id: 1002, name: 'Old laptop', code: 'DEV-0003', status: 'Available', platform: 'Windows', assignedUser: '—', ...device
    });
    await fixture.whenStable();
  }

  afterEach(() => {
    flushBranches(http);
    http.verify();
    localStorage.removeItem('currentUser');
  });

  it('blocks Save for an existing Laptop without CPU and highlights the field', async () => {
    await setup('Admin', { type: 'Laptop', serialNumber: 'OLD-1', ram: '8 GB', storage1: '256 GB', cpu: '' });

    el.querySelector<HTMLButtonElement>('button.primary-btn')!.click();
    await fixture.whenStable();

    http.expectNone(DEVICE_URL);
    expect(fieldErrors()).toEqual(['CPU is required for Laptop (N/A is not accepted).']);
    expect(el.querySelector('input[name="cpu"]')!.classList).toContain('invalid');
    expect(notify.toast()?.message).toBe('CPU is required for Laptop.');
  });

  it('saves a Bag without CPU, RAM or Storage', async () => {
    await setup('Admin', { type: 'Bag' });

    el.querySelector<HTMLButtonElement>('button.primary-btn')!.click();

    http.expectOne(DEVICE_URL).flush({ message: 'ok' });
    expect(fieldErrors()).toEqual([]);
  });

  it('hides Delete Device for SupportIT', async () => {
    await setup('SupportIT', { type: 'Bag' });
    expect(deleteButton()).toBeUndefined();
  });

  it('shows Delete Device for Admin', async () => {
    await setup('Admin', { type: 'Bag' });
    expect(deleteButton()).toBeDefined();
  });
});

describe('EditDevice required type, serial and screen size', () => {
  let fixture: ComponentFixture<EditDevice>;
  let http: HttpTestingController;
  let notify: NotificationService;
  let el: HTMLElement;

  const fieldErrors = () => Array.from(el.querySelectorAll('.field-error')).map(e => e.textContent!.trim());
  const save = () => el.querySelector<HTMLButtonElement>('button.primary-btn')!.click();

  async function setup(device: Record<string, unknown>) {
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
    el = fixture.nativeElement;
    http = TestBed.inject(HttpTestingController);
    notify = TestBed.inject(NotificationService);
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);

    fixture.detectChanges();
    http.expectOne(DEVICE_URL).flush({ id: 7, name: 'Old', code: 'DEV-0003', status: 'Available', assignedUser: '—', ...device });
    await fixture.whenStable();
  }

  afterEach(() => {
    flushBranches(http);
    http.verify();
  });

  it('requires a serial when editing an old Printer that has none', async () => {
    await setup({ type: 'Printer', serialNumber: null });

    save();
    await fixture.whenStable();

    http.expectNone(DEVICE_URL);
    expect(fieldErrors()).toEqual(['Serial Number is required for Printer.']);
    expect(notify.toast()?.message).toBe('Serial Number is required for Printer.');
  });

  it('requires a Device Type when an old device has none', async () => {
    await setup({ type: '', serialNumber: 'X-1' });

    save();
    await fixture.whenStable();

    http.expectNone(DEVICE_URL);
    expect(fieldErrors()).toEqual(['Device Type is required.']);
  });

  it('loads the screen size and sends it back', async () => {
    await setup({ type: 'Bag', screenSizeInches: 15.6 });

    expect(el.querySelector<HTMLInputElement>('input[name="screenSizeInches"]')!.value).toBe('15.6');

    save();
    const req = http.expectOne(DEVICE_URL);
    expect((req.request.body as FormData).get('ScreenSizeInches')).toBe('15.6');
    req.flush({ message: 'ok' });
  });
});

describe('EditDevice opens the form matching the device type (Phase 4)', () => {
  let fixture: ComponentFixture<EditDevice>;
  let http: HttpTestingController;
  let notify: NotificationService;
  let el: HTMLElement;

  const fieldErrors = () => Array.from(el.querySelectorAll('.field-error')).map(e => e.textContent!.trim());
  const input = (name: string) => el.querySelector<HTMLInputElement>(`[name="${name}"]`);
  const save = () => el.querySelector<HTMLButtonElement>('button.primary-btn')!.click();
  const sentForm = () => {
    const req = http.expectOne(DEVICE_URL);
    req.flush({ message: 'ok' });
    return req.request.body as FormData;
  };

  function type(element: HTMLInputElement, value: string) {
    element.value = value;
    element.dispatchEvent(new Event('input'));
  }

  async function setup(device: Record<string, unknown>) {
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
    el = fixture.nativeElement;
    http = TestBed.inject(HttpTestingController);
    notify = TestBed.inject(NotificationService);
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);

    fixture.detectChanges();
    http.expectOne(DEVICE_URL).flush({ id: 9, code: 'DEV-0003', status: 'Available', assignedUser: '—', ...device });
    await fixture.whenStable();
  }

  afterEach(() => {
    flushBranches(http);
    http.verify();
  });

  describe('SIM Line', () => {
    beforeEach(async () => {
      await setup({ name: 'Vodafone - 01012345678', type: 'SIM Line', simCarrier: 'Vodafone', phoneNumber: '01012345678' });
      http.expectOne(SIM_PLANS_URL).flush([]);
    });

    it('shows the SIM Line form with its values and no IMEI or hardware fields', () => {
      expect(el.querySelector('h1')!.textContent).toBe('Edit SIM Line');
      expect(el.querySelector<HTMLSelectElement>('select[name="simCarrier"]')!.value).toBe('Vodafone');
      expect(input('phoneNumber')!.value).toBe('01012345678');
      for (const hidden of ['imeiSerial', 'ram', 'cpu', 'storage1', 'deviceType']) expect(input(hidden)).toBeNull();
    });

    it('blocks Save for an invalid number', async () => {
      type(input('phoneNumber')!, '01412345678');
      await fixture.whenStable();
      save();

      http.expectNone(DEVICE_URL);
      expect(fieldErrors()).toEqual(['Enter a valid Egyptian mobile number: 11 digits starting with 010, 011, 012 or 015.']);
      expect(notify.toast()?.message).toBe('Enter a valid Egyptian mobile number: 11 digits starting with 010, 011, 012 or 015.');
    });

    it('sends the normalized number, the carrier and an empty name to be generated', async () => {
      type(input('phoneNumber')!, '011-2345-6789');
      type(input('deviceName')!, '');
      await fixture.whenStable();
      save();

      const body = sentForm();
      expect(body.get('DeviceType')).toBe('SIM Line');
      expect(body.get('PhoneNumber')).toBe('01123456789');
      expect(body.get('SimCarrier')).toBe('Vodafone');
      expect(body.get('DeviceName')).toBe('');
    });
  });

  describe('Mobile', () => {
    beforeEach(() => setup({ name: 'Sales phone', type: 'Mobile', brand: 'Samsung', model: 'A55', imeiSerial: '351234567890123' }));

    it('shows the Mobile form with IMEI and no serial', () => {
      expect(el.querySelector('h1')!.textContent).toBe('Edit Mobile Phone');
      expect(input('imeiSerial')!.value).toBe('351234567890123');
      expect(input('serialNumber')).toBeNull();
      expect(input('cpu')).toBeNull();
    });

    it('requires an IMEI of 15 digits', async () => {
      type(input('imeiSerial')!, '');
      await fixture.whenStable();
      save();
      await fixture.whenStable();

      http.expectNone(DEVICE_URL);
      expect(fieldErrors()).toEqual(['IMEI is required.']);

      type(input('imeiSerial')!, '1234');
      await fixture.whenStable();
      save();
      http.expectNone(DEVICE_URL);
      expect(notify.toast()?.message).toBe('IMEI must be exactly 15 digits.');
    });

    it('saves without a serial', () => {
      save();

      const body = sentForm();
      expect(body.get('DeviceType')).toBe('Mobile');
      expect(body.get('ImeiSerial')).toBe('351234567890123');
      expect(body.get('SerialNumber')).toBe('');
    });
  });

  describe('Device accessories', () => {
    beforeEach(() => setup({
      name: 'Desk', type: 'Bag', printer: true, printerSerial: 'PR-1', headphone: true, headphoneSerial: 'HP-1'
    }));

    it('loads Headphone and the accessory serials', () => {
      expect(el.querySelector('h1')!.textContent).toBe('Edit Device');
      expect(input('headphone')!.checked).toBe(true);
      expect(input('printerSerial')!.value).toBe('PR-1');
      expect(input('headphoneSerial')!.value).toBe('HP-1');
      expect(input('scannerSerial')).toBeNull();
    });

    it('hides and clears the serial of an unchecked accessory and sends none for it', async () => {
      input('headphone')!.click();
      await fixture.whenStable();
      expect(input('headphoneSerial')).toBeNull();

      save();
      const body = sentForm();
      expect(body.get('Headphone')).toBe('false');
      expect(body.get('HeadphoneSerial')).toBe('');
      expect(body.get('PrinterSerial')).toBe('PR-1');
    });
  });
});

describe('EditDevice SIM Line plan and serial (Phase 5)', () => {
  let fixture: ComponentFixture<EditDevice>;
  let http: HttpTestingController;
  let el: HTMLElement;

  const PLANS = [
    { id: 1, name: 'Red 500', carrier: 'Vodafone', planType: 'Voice & Data', details: null, isActive: true, createdAt: '', simLinesCount: 1 },
    { id: 2, name: 'Old Red', carrier: 'Vodafone', planType: 'Voice', details: null, isActive: false, createdAt: '', simLinesCount: 1 },
    { id: 3, name: 'Older Red', carrier: 'Vodafone', planType: 'Voice', details: null, isActive: false, createdAt: '', simLinesCount: 0 },
    { id: 4, name: 'Go 30', carrier: 'Orange', planType: 'Data', details: null, isActive: true, createdAt: '', simLinesCount: 0 }
  ];

  const planSelect = () => el.querySelector<HTMLSelectElement>('select[name="simPlan"]')!;
  const planOptions = () => Array.from(planSelect().options).map(o => o.textContent!.trim());
  const save = () => el.querySelector<HTMLButtonElement>('button.primary-btn')!.click();

  beforeEach(async () => {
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
    el = fixture.nativeElement;
    http = TestBed.inject(HttpTestingController);
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);

    fixture.detectChanges();
    http.expectOne(DEVICE_URL).flush({
      id: 9, code: 'DEV-0003', status: 'Available', assignedUser: '—', name: 'Sales SIM', type: 'SIM Line',
      simCarrier: 'Vodafone', phoneNumber: '01012345678', serialNumber: '8920AB', simPlanId: 2, simPlanName: 'Old Red'
    });
    http.expectOne(SIM_PLANS_URL).flush(PLANS);
    await fixture.whenStable();
  });

  afterEach(() => {
    flushBranches(http);
    http.verify();
  });

  it('keeps the SIM\'s own inactive plan selectable, but no other inactive plan', () => {
    expect(planOptions()).toEqual(['No plan', 'Red 500 — Voice & Data', 'Old Red — Voice (inactive)']);
    expect(planSelect().selectedOptions[0].textContent!.trim()).toBe('Old Red — Voice (inactive)');
  });

  it('shows the SIM serial and sends it back with the plan', () => {
    expect(el.querySelector<HTMLInputElement>('input[name="serialNumber"]')!.value).toBe('8920AB');

    save();

    const req = http.expectOne(DEVICE_URL);
    const body = req.request.body as FormData;
    expect(body.get('SerialNumber')).toBe('8920AB');
    expect(body.get('SimPlanId')).toBe('2');
    req.flush({ message: 'ok' });
  });

  it('clears the plan when the carrier changes', async () => {
    const carrier = el.querySelector<HTMLSelectElement>('select[name="simCarrier"]')!;
    carrier.value = 'Orange';
    carrier.dispatchEvent(new Event('change'));
    await fixture.whenStable();

    expect(planOptions()).toEqual(['No plan', 'Go 30 — Data']);

    save();
    const req = http.expectOne(DEVICE_URL);
    expect((req.request.body as FormData).get('SimPlanId')).toBe('');
    req.flush({ message: 'ok' });
  });
});

describe('EditDevice Tablet, USB Flash and USB Modem forms (Phase 5)', () => {
  let fixture: ComponentFixture<EditDevice>;
  let http: HttpTestingController;
  let notify: NotificationService;
  let el: HTMLElement;

  const field = (name: string) => el.querySelector<HTMLInputElement | HTMLSelectElement>(`[name="${name}"]`);
  const save = () => el.querySelector<HTMLButtonElement>('button.primary-btn')!.click();

  async function setup(device: Record<string, unknown>) {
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
    el = fixture.nativeElement;
    http = TestBed.inject(HttpTestingController);
    notify = TestBed.inject(NotificationService);
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);

    fixture.detectChanges();
    http.expectOne(DEVICE_URL).flush({ id: 9, code: 'DEV-0003', status: 'Available', assignedUser: '—', ...device });
  }

  afterEach(() => {
    flushBranches(http);
    http.verify();
  });

  it('opens the Tablet form and keeps its serial, IMEI and screen size', async () => {
    await setup({ name: 'Sales tab', type: 'Tablet', brand: 'Samsung', model: 'Tab S9', serialNumber: 'R52W', imeiSerial: '', screenSizeInches: 11 });
    await fixture.whenStable();

    expect(el.querySelector('h1')!.textContent).toBe('Edit Tablet');
    expect(field('serialNumber')!.value).toBe('R52W');
    expect(field('cpu')).toBeNull();

    save();
    const req = http.expectOne(DEVICE_URL);
    const body = req.request.body as FormData;
    expect(body.get('DeviceType')).toBe('Tablet');
    expect(body.get('SerialNumber')).toBe('R52W');
    expect(body.get('ScreenSizeInches')).toBe('11');
    req.flush({ message: 'ok' });
  });

  it('requires a Tablet\'s brand, model and serial', async () => {
    await setup({ name: 'Old tab', type: 'Tablet', brand: '', model: '', serialNumber: null });
    await fixture.whenStable();

    save();

    http.expectNone(DEVICE_URL);
    expect(notify.toast()?.message).toBe('Brand, Model, Serial Number are required for Tablet.');
  });

  it('opens the USB Flash form and keeps a non-standard capacity selected', async () => {
    await setup({ name: 'Kingston 2 TB Flash', type: 'USB Flash', brand: 'Kingston', storage: '2 TB', storage1: '2 TB' });
    await fixture.whenStable();

    expect(el.querySelector('h1')!.textContent).toBe('Edit USB Flash');
    expect(field('capacity')!.value).toBe('2 TB');

    save();
    const req = http.expectOne(DEVICE_URL);
    expect((req.request.body as FormData).get('Storage')).toBe('2 TB');
    req.flush({ message: 'ok' });
  });

  it('opens the USB Modem form with IMEI, number and plans', async () => {
    await setup({
      name: 'Orange Modem - 01212345678', type: 'USB Modem', brand: 'Huawei', model: 'E3372', imeiSerial: '351234567890123',
      simCarrier: 'Orange', phoneNumber: '01212345678', simPlanId: 2, simPlanName: 'Go 30'
    });
    http.expectOne(SIM_PLANS_URL).flush([
      { id: 2, name: 'Go 30', carrier: 'Orange', planType: 'Data', details: null, isActive: true, createdAt: '', simLinesCount: 1 }
    ]);
    await fixture.whenStable();

    expect(el.querySelector('h1')!.textContent).toBe('Edit USB Modem');
    expect(field('imeiSerial')!.value).toBe('351234567890123');
    expect(field('phoneNumber')!.value).toBe('01212345678');

    save();
    const req = http.expectOne(DEVICE_URL);
    const body = req.request.body as FormData;
    expect(body.get('DeviceType')).toBe('USB Modem');
    expect(body.get('ImeiSerial')).toBe('351234567890123');
    expect(body.get('SimPlanId')).toBe('2');
    expect(body.get('Brand')).toBe('Huawei');
    req.flush({ message: 'ok' });
  });
});
