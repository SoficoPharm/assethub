import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';

import { DevicesList } from './devices-list';
import { DeviceRow } from '../../services/devices.service';
import { environment } from '../../../environments/environment';

describe('DevicesList', () => {
  let component: DevicesList;
  let fixture: ComponentFixture<DevicesList>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [DevicesList],
    }).compileComponents();

    fixture = TestBed.createComponent(DevicesList);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('lists the filled specs, including the screen size, in the Model tooltip', () => {
    const device = { cpu: 'Core i7', ram: '16 GB', storage: '512 GB', screenSizeInches: 15.6, screens: 2 } as DeviceRow;

    expect(component.specsTooltip(device)).toBe('CPU: Core i7\nRAM: 16 GB\nStorage: 512 GB\nScreen size: 15.6"\nNumber of screens: 2');
    expect(component.specsTooltip({ ram: 'N/A' } as DeviceRow)).toBe('RAM: N/A');
  });

  it('lists the accessories with their serials in the tooltip', () => {
    const device = { printer: true, printerSerial: 'PR-1', scanner: true, scannerSerial: null, headphone: true, headphoneSerial: 'HP-9' } as DeviceRow;

    expect(component.specsTooltip(device)).toBe('Printer serial: PR-1\nScanner\nHeadphone serial: HP-9');
    expect(component.specsTooltip({ headphone: false, headphoneSerial: 'old' } as DeviceRow)).toBe('');
  });
});

describe('DevicesList Employee ID column and search (Phase 4)', () => {
  let fixture: ComponentFixture<DevicesList>;
  let component: DevicesList;
  let el: HTMLElement;

  const row = (values: Partial<DeviceRow>) => ({
    id: 1, name: 'Device', code: 'DEV-0000', serial: '', type: 'Laptop', platform: '', brand: '', model: '', ram: '', storage: '',
    status: 'Available', notes: '', assignedUser: '—', initials: '', employeeId: null, ...values
  }) as DeviceRow;

  const devices = [
    row({ id: 1, code: 'DEV-0001', name: 'Ahmed laptop', assignedUser: 'Ahmed Ali', employeeId: 'EMP-1024', status: 'Assigned' }),
    row({ id: 2, code: 'DEV-0002', name: 'Ahmed phone', type: 'Mobile', imeiSerial: '351234567890123', serial: '351234567890123', assignedUser: 'Ahmed Ali', employeeId: 'EMP-1024', status: 'Assigned' }),
    row({ id: 3, code: 'DEV-0003', name: 'Sara laptop', assignedUser: 'Sara Omar', employeeId: 'EMP-10245', status: 'Assigned' }),
    row({ id: 4, code: 'DEV-0004', name: 'Vodafone - 01012345678', type: 'SIM Line', phoneNumber: '01012345678', simCarrier: 'Vodafone', serial: '01012345678' }),
    row({ id: 5, code: 'DEV-0005', name: 'Spare' })
  ];

  const codes = () => component.filteredDevices.map(d => d.code);

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [DevicesList],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()]
    }).compileComponents();

    fixture = TestBed.createComponent(DevicesList);
    component = fixture.componentInstance;
    el = fixture.nativeElement;
    fixture.detectChanges();
    TestBed.inject(HttpTestingController).expectOne(`${environment.apiUrl}/Devices`).flush(devices);
    await fixture.whenStable();
  });

  it('shows the Employee ID column, with "—" for unassigned devices', () => {
    expect(Array.from(el.querySelectorAll('.table-head > div')).map(d => d.textContent!.trim())).toContain('Employee ID');

    const ids = Array.from(el.querySelectorAll('.table-row .col-employee-id')).map(d => d.textContent!.trim());
    expect(ids).toEqual(['EMP-1024', 'EMP-1024', 'EMP-10245', '—', '—']);
  });

  it('finds every device of an employee by their full Employee ID', () => {
    component.searchText = 'emp-1024';
    expect(codes()).toEqual(['DEV-0001', 'DEV-0002', 'DEV-0003']); // EMP-10245 contains it too

    component.searchText = 'EMP-10245';
    expect(codes()).toEqual(['DEV-0003']);
  });

  it('finds devices by part of an Employee ID', () => {
    component.searchText = '1024';
    expect(codes()).toEqual(['DEV-0001', 'DEV-0002', 'DEV-0003']);
  });

  it('finds a device by IMEI, also when typed with spaces', () => {
    component.searchText = '35 1234 5678';
    expect(codes()).toEqual(['DEV-0002']);
  });

  it('finds a SIM Line by phone number, also when typed with spaces or dashes', () => {
    component.searchText = '010 1234-5678';
    expect(codes()).toEqual(['DEV-0004']);

    component.searchText = '1012345';
    expect(codes()).toEqual(['DEV-0004']);
  });
});
