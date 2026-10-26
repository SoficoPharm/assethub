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
  /** The owner is a deleted device (it keeps its serial and can be restored). */
  isDeleted?: boolean;
}

/** Same rule as the API: trim, upper-case, empty means "no serial". */
export function normalizeSerial(serial: string | null | undefined): string {
  return (serial ?? '').trim().toUpperCase();
}

/** Inline error text for a serial already used by another device. */
export function serialInUseMessage(result: SerialCheckResult): string {
  return result.isDeleted
    ? `Already used by ${result.deviceCode} - ${result.deviceName}, a deleted device. A SuperAdmin can restore it from Devices → Show deleted.`
    : `Already used by ${result.deviceCode} - ${result.deviceName}`;
}

export type OsFamily = 'Windows 10' | 'Windows 11' | 'Unknown';

export const OS_FAMILIES: OsFamily[] = ['Windows 10', 'Windows 11', 'Unknown'];

/** Same rule as the API (OsInfo.Family): "Windows 11", "Windows 10", or "Unknown" for anything else. */
export function osFamily(osName: string | null | undefined): OsFamily {
  const name = (osName ?? '').toLowerCase();
  if (name.includes('windows 11')) return 'Windows 11';
  if (name.includes('windows 10')) return 'Windows 10';
  return 'Unknown';
}

/** The OS fields of a device row or of the System section. */
type OsFields = { osName?: string | null; osVersion?: string | null; osBuild?: string | null; win11Ready?: boolean | null };

/** Windows release by build number, e.g. 22631 → 23H2. */
const WINDOWS_RELEASES: Record<string, string> = {
  '19041': '2004', '19042': '20H2', '19043': '21H1', '19044': '21H2', '19045': '22H2',
  '22000': '21H2', '22621': '22H2', '22631': '23H2', '26100': '24H2', '26200': '25H2'
};

/** The build number from OsBuild ("22631.4317") or OsVersion ("10.0.22631"), or ''. */
export function osBuildNumber(os: OsFields): string {
  const fromBuild = (os.osBuild ?? '').trim().split('.')[0];
  if (/^\d+$/.test(fromBuild)) return fromBuild;
  const fromVersion = (os.osVersion ?? '').trim().split('.')[2] ?? '';
  return /^\d+$/.test(fromVersion) ? fromVersion : '';
}

/**
 * Short OS text for the devices list: "Windows 11 23H2" (or "Windows 10 build 19041" for an
 * unknown release); other systems show their name without "Microsoft"; '' when unknown.
 */
export function osLabel(os: OsFields): string {
  const family = osFamily(os.osName);
  if (family === 'Unknown') return (os.osName ?? '').replace(/^Microsoft\s+/i, '').trim();

  const build = osBuildNumber(os);
  const release = WINDOWS_RELEASES[build];
  return release ? `${family} ${release}` : build ? `${family} build ${build}` : family;
}

/** A Windows 10 machine whose last scan says it meets the Windows 11 requirements. */
export function canUpgradeToWindows11(os: OsFields): boolean {
  return osFamily(os.osName) === 'Windows 10' && os.win11Ready === true;
}

/** The "System" section of a Laptop/Desktop. Only osName can be typed; the rest comes from the scan file. */
export interface DeviceOsInfo {
  osName: string;
  osVersion: string;
  osBuild: string;
  tpmVersion: string;
  secureBoot: boolean | null;
  win11Ready: boolean | null;
  /** ISO 8601, from the scan's scanDate. */
  lastScanAt: string;
}

export function emptyOsInfo(): DeviceOsInfo {
  return { osName: '', osVersion: '', osBuild: '', tpmVersion: '', secureBoot: null, win11Ready: null, lastScanAt: '' };
}

export function osInfoOf(device: Partial<DeviceRow>): DeviceOsInfo {
  return {
    osName: device.osName ?? '',
    osVersion: device.osVersion ?? '',
    osBuild: device.osBuild ?? '',
    tpmVersion: device.tpmVersion ?? '',
    secureBoot: device.secureBoot ?? null,
    win11Ready: device.win11Ready ?? null,
    lastScanAt: device.lastScanAt ?? ''
  };
}

/** Scan text, with "Unknown" (a check that needed admin rights) read as empty. */
function scanText(value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value).trim();
  return text.toLowerCase() === 'unknown' ? '' : text;
}

/** true / false (also "True" / "False"); anything else, such as "Unknown", is null. */
function scanFlag(value: unknown): boolean | null {
  if (typeof value === 'boolean') return value;
  const text = scanText(value).toLowerCase();
  return text === 'true' ? true : text === 'false' ? false : null;
}

/**
 * The OS fields of an AssetHubScan.ps1 file. Files from the old script have only osName and
 * osVersion; the rest is then empty. A missing or invalid scanDate leaves the scan date empty.
 */
export function readScanOsInfo(data: Record<string, unknown>): DeviceOsInfo {
  const scanDate = scanText(data['scanDate']);
  const parsed = scanDate ? new Date(scanDate) : null;

  return {
    osName: scanText(data['osName']),
    osVersion: scanText(data['osVersion']),
    osBuild: scanText(data['osBuild']),
    tpmVersion: scanText(data['tpmVersion']),
    secureBoot: scanFlag(data['secureBoot']),
    win11Ready: scanFlag(data['win11Ready']),
    lastScanAt: parsed && !isNaN(parsed.getTime()) ? parsed.toISOString() : ''
  };
}

/** Yes / No / Unknown for the read-only System fields. */
export function flagText(value: boolean | null | undefined): string {
  return value === true ? 'Yes' : value === false ? 'No' : 'Unknown';
}

export interface BulkDeleteResult {
  code: string;
  name: string | null;
  outcome: 'deleted' | 'skipped';
  /** Why it was skipped, e.g. "DEV-0012 is assigned to Ahmed. Return it from Ahmed first." */
  reason: string | null;
}

export interface BulkDeleteResponse {
  deleted: number;
  skipped: number;
  results: BulkDeleteResult[];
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

  branchId?: number | null;
  branchName?: string | null;
  branchCode?: string | null;

  /** Laptop/Desktop only, from the scan file. */
  osName?: string | null;
  osVersion?: string | null;
  osBuild?: string | null;
  tpmVersion?: string | null;
  secureBoot?: boolean | null;
  win11Ready?: boolean | null;
  lastScanAt?: string | null;

  status: DeviceStatus;
  notes: string;
  internalNotes?: string;
  assignedUser: string;
  /** EmployeeId of the assigned employee; null when not assigned. */
  employeeId?: string | null;
  initials: string;
  imageUrl?: string;

  /** Only in the SuperAdmin "Show deleted" list. */
  isDeleted?: boolean;
  deletedAt?: string | null;
  deletedBy?: string | null;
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

  /** null for no branch. */
  branchId?: number | null;

  /** Laptop/Desktop only (the API clears it for other types). */
  os?: DeviceOsInfo | null;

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

    formData.append('BranchId', data.branchId == null ? '' : String(data.branchId));

    const os = data.os;
    formData.append('OsName', os?.osName ?? '');
    formData.append('OsVersion', os?.osVersion ?? '');
    formData.append('OsBuild', os?.osBuild ?? '');
    formData.append('TpmVersion', os?.tpmVersion ?? '');
    formData.append('SecureBoot', os?.secureBoot == null ? '' : String(os.secureBoot));
    formData.append('Win11Ready', os?.win11Ready == null ? '' : String(os.win11Ready));
    formData.append('LastScanAt', os?.lastScanAt ?? '');

    formData.append('Status', data.status ?? 'Available');
    formData.append('Notes', data.notes ?? '');
    formData.append('InternalNotes', data.internalNotes ?? '');
    formData.append('ImageUrl', data.imageUrl ?? '');

    if (data.imageFile) {
      formData.append('ImageFile', data.imageFile, data.imageFile.name);
    }

    return formData;
  }

  /** includeDeleted (SuperAdmin only) also lists deleted devices. */
  getDevices(includeDeleted = false): Observable<DeviceRow[]> {
    const params = includeDeleted ? new HttpParams().set('includeDeleted', 'true') : undefined;
    return this.http.get<DeviceRow[]>(`${this.api}/Devices`, { params });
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

  /** Soft delete: refused (409) while the device is assigned. */
  deleteDeviceByCode(code: string): Observable<unknown> {
    return this.http.delete(`${this.api}/Devices/by-code/${code}`);
  }

  /** Each device is deleted on its own; the response says what happened to every code. */
  bulkDelete(codes: string[]): Observable<BulkDeleteResponse> {
    return this.http.post<BulkDeleteResponse>(`${this.api}/Devices/bulk-delete`, { codes });
  }

  /** SuperAdmin only. */
  restoreDevice(code: string): Observable<unknown> {
    return this.http.put(`${this.api}/Devices/by-code/${code}/restore`, null);
  }

  updateDeviceStatus(id: number, status: string): Observable<unknown> {
    return this.http.put(
      `${this.api}/Devices/${id}/status`,
      JSON.stringify(status),
      { headers: { 'Content-Type': 'application/json' } }
    );
  }
}