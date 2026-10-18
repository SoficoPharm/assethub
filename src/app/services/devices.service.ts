import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { environment } from '../../environments/environment';
import { Observable } from 'rxjs';

export type DeviceStatus = 'Available' | 'Assigned' | 'Maintenance' | 'Inactive' | 'Lost';

export const DEVICE_STATUSES: DeviceStatus[] = ['Available', 'Assigned', 'Maintenance', 'Inactive', 'Lost'];

/** Statuses that can be set by editing a device. Assigned is only set through Assignments. */
export const EDITABLE_DEVICE_STATUSES: DeviceStatus[] = ['Available', 'Maintenance', 'Inactive', 'Lost'];

export interface SerialCheckResult {
  exists: boolean;
  deviceCode: string | null;
  deviceName: string | null;
}

/** Same rule as the API: trim, upper-case, empty means "no serial". */
export function normalizeSerial(serial: string | null | undefined): string {
  return (serial ?? '').trim().toUpperCase();
}

/** Inline error text for a serial already used by another device. */
export function serialInUseMessage(result: SerialCheckResult): string {
  return `Already used by ${result.deviceCode} - ${result.deviceName}`;
}

/** Fields whose requirement depends on the device type. Mirrors the API rules. */
export type RequiredDeviceField =
  | 'Device Type' | 'Serial Number' | 'RAM' | 'Storage' | 'CPU'
  | 'Brand' | 'Model' | 'IMEI' | 'Carrier' | 'Phone Number' | 'Capacity';

export const SIM_LINE_TYPE = 'SIM Line';
export const MOBILE_TYPE = 'Mobile';
export const TABLET_TYPE = 'Tablet';
export const USB_FLASH_TYPE = 'USB Flash';
/** A 4G internet flash with a SIM inside: IMEI plus the SIM Line fields. */
export const USB_MODEM_TYPE = 'USB Modem';

export const SIM_CARRIERS = ['Vodafone', 'Orange', 'Etisalat', 'WE'];

export const USB_FLASH_CAPACITIES = ['8 GB', '16 GB', '32 GB', '64 GB', '128 GB', '256 GB', '512 GB', '1 TB'];

/**
 * Which Add/Edit form a device uses. SIM Line, Mobile, Tablet, USB Flash and USB Modem have
 * their own; everything else is a "Device".
 */
export type DeviceFormKind = 'sim' | 'mobile' | 'tablet' | 'usbFlash' | 'usbModem' | 'device';

/** The DeviceType each dedicated form saves. */
export const KIND_TYPES: Record<Exclude<DeviceFormKind, 'device'>, string> = {
  sim: SIM_LINE_TYPE,
  mobile: MOBILE_TYPE,
  tablet: TABLET_TYPE,
  usbFlash: USB_FLASH_TYPE,
  usbModem: USB_MODEM_TYPE
};

/** Device types (case-insensitive) that need RAM, Storage and CPU. */
const TYPES_REQUIRING_HARDWARE = ['laptop', 'desktop'];

/** Device types (case-insensitive) that may be saved without a serial number. Mobile and USB Modem have an IMEI instead. */
const TYPES_WITHOUT_SERIAL = ['bag', 'sim line', 'mobile', 'usb flash', 'usb modem'];

const normalizeType = (deviceType: string | null | undefined) => (deviceType ?? '').trim().toLowerCase();

export function formKindForType(deviceType: string | null | undefined): DeviceFormKind {
  const type = normalizeType(deviceType);
  const kind = (Object.keys(KIND_TYPES) as (keyof typeof KIND_TYPES)[]).find(k => KIND_TYPES[k].toLowerCase() === type);
  return kind ?? 'device';
}

/** SIM Line and USB Modem keep a carrier, phone number and plan. */
export function hasSimFields(kind: DeviceFormKind | null | undefined): boolean {
  return kind === 'sim' || kind === 'usbModem';
}

/** Forms with a serial field (Mobile has an IMEI instead). */
export function hasSerialField(kind: DeviceFormKind | null | undefined): boolean {
  return !!kind && kind !== 'mobile';
}

/** Forms with an IMEI field that must be 15 digits when given. */
export function hasImeiField(kind: DeviceFormKind | null | undefined): boolean {
  return kind === 'mobile' || kind === 'tablet' || kind === 'usbModem';
}

export function requiresHardware(deviceType: string | null | undefined): boolean {
  return TYPES_REQUIRING_HARDWARE.includes(normalizeType(deviceType));
}

/** Every type except Bag, SIM Line, Mobile, USB Flash and USB Modem needs a serial (also while no type is chosen yet). */
export function requiresSerial(deviceType: string | null | undefined): boolean {
  return !TYPES_WITHOUT_SERIAL.includes(normalizeType(deviceType));
}

/** Same rule as the API: whitespace removed; '' means "no IMEI". */
export function normalizeImei(imei: string | null | undefined): string {
  return (imei ?? '').replace(/\s+/g, '');
}

/** Same rule as the API: spaces and dashes removed; '' means "no number". */
export function normalizePhoneNumber(phoneNumber: string | null | undefined): string {
  return (phoneNumber ?? '').replace(/[\s-]+/g, '');
}

/** IMEI format, checked once one is typed (a missing IMEI is reported as a missing field). Returns '' when valid. */
export function imeiFormatError(imei: string | null | undefined): string {
  const value = normalizeImei(imei);
  return !value || /^\d{15}$/.test(value) ? '' : 'IMEI must be exactly 15 digits.';
}

/** Egyptian mobile number: 11 digits starting with 010, 011, 012 or 015. Returns '' when valid or empty. */
export function phoneNumberFormatError(phoneNumber: string | null | undefined): string {
  const value = normalizePhoneNumber(phoneNumber);
  return !value || /^01[0125]\d{8}$/.test(value)
    ? ''
    : 'Enter a valid Egyptian mobile number: 11 digits starting with 010, 011, 012 or 015.';
}

/** The name the API gives a SIM Line saved without one. */
export function simLineDefaultName(carrier: string | null | undefined, phoneNumber: string | null | undefined): string {
  const number = normalizePhoneNumber(phoneNumber);
  return carrier && number ? `${carrier} - ${number}` : '';
}

/** The name the API gives a USB Modem saved without one. */
export function usbModemDefaultName(carrier: string | null | undefined, phoneNumber: string | null | undefined): string {
  const number = normalizePhoneNumber(phoneNumber);
  return carrier && number ? `${carrier} Modem - ${number}` : '';
}

/** The name the API gives a USB Flash saved without one. */
export function usbFlashDefaultName(brand: string | null | undefined, capacity: string | null | undefined): string {
  return brand?.trim() && capacity?.trim() ? `${brand.trim()} ${capacity.trim()} Flash` : '';
}

/** For Laptop/Desktop hardware, "N/A" is not a value. */
function isRealValue(value: string | null | undefined): boolean {
  const text = (value ?? '').trim();
  return !!text && text.toUpperCase() !== 'N/A';
}

export interface RequiredDeviceValues {
  deviceType: string | null | undefined;
  serialNumber: string | null | undefined;
  ram: string | null | undefined;
  /** The value sent as Storage (Storage 1, else Storage 2; a USB Flash's capacity). */
  storage: string | null | undefined;
  cpu: string | null | undefined;
  /** Mobile, Tablet, USB Flash. */
  brand?: string | null;
  model?: string | null;
  /** Mobile, USB Modem. */
  imeiSerial?: string | null;
  /** SIM Line, USB Modem. */
  simCarrier?: string | null;
  phoneNumber?: string | null;
}

/** The required fields that are still empty for this device's type. */
export function missingDeviceFields(values: RequiredDeviceValues): RequiredDeviceField[] {
  const missing: RequiredDeviceField[] = [];
  const kind = formKindForType(values.deviceType);

  if (!values.deviceType?.trim()) missing.push('Device Type');

  if (kind === 'usbModem' && !normalizeImei(values.imeiSerial)) missing.push('IMEI');

  if (hasSimFields(kind)) {
    if (!values.simCarrier?.trim()) missing.push('Carrier');
    if (!normalizePhoneNumber(values.phoneNumber)) missing.push('Phone Number');
    return missing;
  }

  if (kind === 'mobile' || kind === 'tablet') {
    if (!isRealValue(values.brand)) missing.push('Brand');
    if (!isRealValue(values.model)) missing.push('Model');
  }

  if (kind === 'mobile' && !normalizeImei(values.imeiSerial)) missing.push('IMEI');

  if (kind === 'usbFlash') {
    if (!isRealValue(values.brand)) missing.push('Brand');
    if (!isRealValue(values.storage)) missing.push('Capacity');
  }

  if (requiresSerial(values.deviceType) && !normalizeSerial(values.serialNumber)) missing.push('Serial Number');

  if (requiresHardware(values.deviceType)) {
    if (!isRealValue(values.ram)) missing.push('RAM');
    if (!isRealValue(values.storage)) missing.push('Storage');
    if (!isRealValue(values.cpu)) missing.push('CPU');
  }

  return missing;
}

/** Inline error text under a missing required field. */
export function missingFieldMessage(field: RequiredDeviceField, deviceType: string): string {
  if (field === 'Device Type') return 'Device Type is required.';
  if (field === 'Serial Number') return `Serial Number is required for ${deviceType || 'this device type'}.`;
  if (field === 'Carrier' || field === 'Phone Number' || field === 'IMEI' || field === 'Capacity') return `${field} is required.`;
  if (field === 'Brand' || field === 'Model') return `${field} is required for ${deviceType}.`;
  return `${field} is required for ${deviceType} (N/A is not accepted).`;
}

export const MIN_SCREEN_SIZE_INCHES = 7;
export const MAX_SCREEN_SIZE_INCHES = 100;

/** Same rule as the API: optional; 7–100 with at most one decimal. Returns '' when valid. */
export function screenSizeError(size: number | null | undefined): string {
  if (size === null || size === undefined || (size as unknown) === '') return '';
  if (!Number.isFinite(size)) return 'Enter a number, e.g. 15.6.';
  if (size < MIN_SCREEN_SIZE_INCHES || size > MAX_SCREEN_SIZE_INCHES) {
    return `Screen size must be between ${MIN_SCREEN_SIZE_INCHES} and ${MAX_SCREEN_SIZE_INCHES} inches.`;
  }
  if (Math.round(size * 10) / 10 !== size) return 'Use at most one decimal, e.g. 15.6.';
  return '';
}

/** Reads a screen size from a system-info file value like 15.6, "15.6" or '15.6"'. */
export function parseScreenSize(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const size = typeof value === 'number' ? value : parseFloat(String(value));
  return Number.isFinite(size) ? size : null;
}

export interface DeviceRow {
  id: number;
  name: string;
  code: string;
  serial: string;
  imeiSerial?: string;
  serialNumber?: string;
  type: string;
  platform: string;
  brand: string;
  model: string;
  ram: string;
  storage: string;
  storage1?: string;
  storage2?: string;

  cpu?: string;
  gpu?: string;
  screens?: number | null;
  screenSizeInches?: number | null;
  printer?: boolean;
  scanner?: boolean;
  headphone?: boolean;
  printerSerial?: string | null;
  scannerSerial?: string | null;
  headphoneSerial?: string | null;

  simCarrier?: string | null;
  phoneNumber?: string | null;
  simPlanId?: number | null;
  simPlanName?: string | null;

  status: DeviceStatus;
  notes: string;
  internalNotes?: string;
  assignedUser: string;
  /** EmployeeId of the assigned employee; null when not assigned. */
  employeeId?: string | null;
  initials: string;
  imageUrl?: string;
}

export interface CreateDeviceRequest {
  deviceName: string;

  // IMEI optional
  imeiSerial?: string;
  serialNumber?: string;

  deviceType: string;
  platform: string;
  brand: string;
  model: string;
  ram: string;
  storage: string;
  storage1?: string;
  storage2?: string;

  cpu?: string;
  gpu?: string;
  screens?: number | null;
  screenSizeInches?: number | null;
  printer?: boolean;
  scanner?: boolean;
  headphone?: boolean;
  /** null while the accessory is unchecked. */
  printerSerial?: string | null;
  scannerSerial?: string | null;
  headphoneSerial?: string | null;

  /** SIM Line only. */
  simCarrier?: string;
  phoneNumber?: string;
  /** SIM Line only; null for no plan. */
  simPlanId?: number | null;

  status: string;
  notes: string;
  internalNotes?: string;
  imageUrl?: string;
  imageFile?: File | null;
}

/** An accessory's serial to send: the trimmed value while checked, otherwise null. */
export function accessorySerial(checked: boolean, serial: string | null | undefined): string | null {
  return checked ? (serial ?? '').trim() || null : null;
}

@Injectable({ providedIn: 'root' })
export class DevicesService {
  private readonly api = environment.apiUrl;

  constructor(private readonly http: HttpClient) {}

  private toFormData(data: CreateDeviceRequest): FormData {
    const formData = new FormData();

    formData.append('DeviceName', data.deviceName ?? '');
    formData.append('ImeiSerial', data.imeiSerial ?? '');
    formData.append('SerialNumber', data.serialNumber ?? '');

    formData.append('DeviceType', data.deviceType ?? '');
    formData.append('Platform', data.platform ?? '');
    formData.append('Brand', data.brand ?? '');
    formData.append('Model', data.model ?? '');
    formData.append('Ram', data.ram ?? '');

    formData.append('Storage', data.storage ?? '');
    formData.append('Storage1', data.storage1 ?? '');
    formData.append('Storage2', data.storage2 ?? '');

    formData.append('Cpu', data.cpu ?? '');
    formData.append('Gpu', data.gpu ?? '');
    formData.append('Screens', data.screens === null || data.screens === undefined ? '' : String(data.screens));
    formData.append('ScreenSizeInches', data.screenSizeInches === null || data.screenSizeInches === undefined ? '' : String(data.screenSizeInches));
    formData.append('Printer', String(data.printer ?? false));
    formData.append('Scanner', String(data.scanner ?? false));
    formData.append('Headphone', String(data.headphone ?? false));
    // An empty multipart value is bound as null by the API.
    formData.append('PrinterSerial', data.printerSerial ?? '');
    formData.append('ScannerSerial', data.scannerSerial ?? '');
    formData.append('HeadphoneSerial', data.headphoneSerial ?? '');

    formData.append('SimCarrier', data.simCarrier ?? '');
    formData.append('PhoneNumber', data.phoneNumber ?? '');
    formData.append('SimPlanId', data.simPlanId == null ? '' : String(data.simPlanId));

    formData.append('Status', data.status ?? 'Available');
    formData.append('Notes', data.notes ?? '');
    formData.append('InternalNotes', data.internalNotes ?? '');
    formData.append('ImageUrl', data.imageUrl ?? '');

    if (data.imageFile) {
      formData.append('ImageFile', data.imageFile, data.imageFile.name);
    }

    return formData;
  }

  getDevices(): Observable<DeviceRow[]> {
    return this.http.get<DeviceRow[]>(`${this.api}/Devices`);
  }

  getAvailableDevices(): Observable<DeviceRow[]> {
    return this.http.get<DeviceRow[]>(`${this.api}/Devices/available`);
  }

  checkSerial(serial: string, excludeCode?: string): Observable<SerialCheckResult> {
    let params = new HttpParams().set('serial', serial);
    if (excludeCode) params = params.set('excludeCode', excludeCode);

    return this.http.get<SerialCheckResult>(`${this.api}/Devices/check-serial`, { params });
  }

  getDeviceByCode(code: string): Observable<DeviceRow> {
    return this.http.get<DeviceRow>(`${this.api}/Devices/by-code/${code}`);
  }

  createDevice(data: CreateDeviceRequest): Observable<unknown> {
    return this.http.post(`${this.api}/Devices`, this.toFormData(data));
  }

  updateDeviceByCode(code: string, data: CreateDeviceRequest): Observable<unknown> {
    return this.http.put(`${this.api}/Devices/by-code/${code}`, this.toFormData(data));
  }

  deleteDeviceByCode(code: string): Observable<unknown> {
    return this.http.delete(`${this.api}/Devices/by-code/${code}`);
  }

  updateDeviceStatus(id: number, status: string): Observable<unknown> {
    return this.http.put(
      `${this.api}/Devices/${id}/status`,
      JSON.stringify(status),
      { headers: { 'Content-Type': 'application/json' } }
    );
  }
}