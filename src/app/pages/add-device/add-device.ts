import { ChangeDetectorRef, Component, ElementRef, QueryList, ViewChildren, inject } from '@angular/core';
import { NotificationService } from '../../core/notification.service';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { catchError, concatMap, finalize, from, map, of, toArray } from 'rxjs';
import {
  CreateDeviceRequest,
  DeviceFormKind,
  DeviceStatus,
  DevicesService,
  EDITABLE_DEVICE_STATUSES,
  KIND_TYPES,
  RequiredDeviceField,
  SIM_CARRIERS,
  USB_FLASH_CAPACITIES,
  USB_FLASH_TYPE,
  accessorySerial,
  formKindForType,
  hasImeiField,
  hasSerialField,
  hasSimFields,
  imeiFormatError,
  missingDeviceFields,
  missingFieldMessage,
  normalizeImei,
  normalizePhoneNumber,
  normalizeSerial,
  parseScreenSize,
  phoneNumberFormatError,
  requiresHardware,
  requiresSerial,
  screenSizeError,
  serialInUseMessage,
  simLineDefaultName,
  usbFlashDefaultName,
  usbModemDefaultName,
  DeviceOsInfo,
  emptyOsInfo,
  readScanOsInfo
} from '../../services/devices.service';
import { SIM_PLAN_TYPES, SimPlan, SimPlanType, SimPlansService, simPlanLabel } from '../../services/sim-plans.service';
import { Branch, BranchesService, branchLabel, selectableBranches } from '../../services/branches.service';
import { DeviceSystemInfo } from '../../shared/device-system-info/device-system-info';

type Accessory = 'printer' | 'scanner' | 'headphone';

/** The choice cards shown before a device's form (a 3 x 2 grid). */
const KIND_CHOICES: { kind: DeviceFormKind; title: string; description: string }[] = [
  { kind: 'sim', title: 'SIM Line', description: 'Carrier and phone number' },
  { kind: 'mobile', title: 'Mobile Phone', description: 'Brand, model and IMEI' },
  { kind: 'tablet', title: 'Tablet', description: 'Brand, model and serial' },
  { kind: 'usbFlash', title: 'USB Flash', description: 'Brand and capacity' },
  { kind: 'usbModem', title: 'USB Modem', description: '4G flash with a SIM inside' },
  { kind: 'device', title: 'Device', description: 'Laptop, desktop, bag, etc.' }
];

interface DeviceForm {
  /** Which form this device uses; null until a choice card is clicked. */
  kind: DeviceFormKind | null;
  deviceName: string;
  imeiSerial: string;
  serialNumber: string;
  deviceType: string;
  brand: string;
  model: string;
  ram: string;
  storage1: string;
  storage2: string;
  cpu: string;
  gpu: string;
  screens: number | null;
  screenSizeInches: number | null;
  printer: boolean;
  scanner: boolean;
  headphone: boolean;
  printerSerial: string;
  scannerSerial: string;
  headphoneSerial: string;
  simCarrier: string;
  phoneNumber: string;
  simPlanId: number | null;
  branchId: number | null;
  /** Laptop/Desktop "System" section, filled by the system-info import. */
  os: DeviceOsInfo;
  initialStatus: DeviceStatus;
  notes: string;
  internalNotes: string;
  imageUrl: string;
  imageFile: File | null;
  imagePreview: string;

  /** Serial already used by an existing device (from check-serial). */
  serialError: string;
  /** Serial repeated inside this batch. */
  batchError: string;
  /** Error returned when this device failed to save (e.g. 409). */
  saveError: string;
  checkingSerial: boolean;
  /** Set after a save attempt or a system-info import: missing required fields are highlighted. */
  showRequiredErrors: boolean;
}

@Component({
  selector: 'app-add-device',
  standalone: true,
  imports: [CommonModule, FormsModule, DeviceSystemInfo],
  templateUrl: './add-device.html',
  styleUrls: ['./add-device.scss']
})
export class AddDevice {
  private readonly notify = inject(NotificationService);

  @ViewChildren('scanFileInput') scanFileInputs!: QueryList<ElementRef<HTMLInputElement>>;

  devicesToAdd: DeviceForm[] = [this.createEmptyDevice()];

  readonly kindChoices = KIND_CHOICES;
  private readonly simPlansService = inject(SimPlansService);

  readonly simCarriers = SIM_CARRIERS;
  readonly planTypes = SIM_PLAN_TYPES;

  /** All SIM plans (filtered per device by carrier and active). */
  simPlans: SimPlan[] = [];
  private simPlansLoaded = false;

  /** The device whose "+ Add" plan box is open. */
  addPlanFor: DeviceForm | null = null;
  newPlanName = '';
  newPlanType: SimPlanType = 'Voice';
  addingPlan = false;

  /** USB Flash capacities (stored as Storage); "+ Add" appends to this list. */
  capacityOptions = [...USB_FLASH_CAPACITIES];
  /** The device whose "+ Add" capacity box is open. */
  addCapacityFor: DeviceForm | null = null;
  newCapacity = '';

  /** Types for the "Device" form. SIM Line, Mobile, Tablet, USB Flash and USB Modem have their own forms. */
  deviceTypes = ['Laptop', 'Desktop', 'Bag', 'CPU', 'GPU', 'Screens', 'Printer', 'Scanner'];
  brands = ['Apple', 'Samsung', 'Lenovo', 'Dell', 'HP', 'Huawei', 'ZTE', 'Kingston', 'SanDisk', 'Vodafone', 'Orange', 'Etisalat'];
  ramOptions = ['N/A', '4 GB', '8 GB', '16 GB', '32 GB', '64 GB'];
  storageOptions = ['N/A', '128 GB', '256 GB', '512 GB', '1 TB', '2 TB'];
  statusOptions: DeviceStatus[] = EDITABLE_DEVICE_STATUSES;

  loading = false;

  showAddType = false;
  showAddBrand = false;
  showAddRam = false;
  showAddStorage = false;

  newType = '';
  newBrand = '';
  newRam = '';
  newStorage = '';

  /** Active branches, for the Branch dropdown of every device. */
  branches: Branch[] = [];
  private readonly branchesService = inject(BranchesService);

  constructor(
    private readonly router: Router,
    private readonly devicesService: DevicesService,
    private readonly cdr: ChangeDetectorRef
  ) {
    this.branchesService.getBranches().subscribe({
      next: branches => {
        this.branches = selectableBranches(branches ?? [], null);
        this.cdr.detectChanges();
      },
      error: err => this.notify.apiError(err, 'Could not load branches.')
    });
  }

  branchLabel(branch: Branch): string {
    return branchLabel(branch);
  }

  createEmptyDevice(): DeviceForm {
    return {
      kind: null,
      deviceName: '',
      imeiSerial: '',
      serialNumber: '',
      deviceType: '',
      brand: '',
      model: '',
      ram: '',
      storage1: '',
      storage2: '',
      cpu: '',
      gpu: '',
      screens: null,
      screenSizeInches: null,
      printer: false,
      scanner: false,
      headphone: false,
      printerSerial: '',
      scannerSerial: '',
      headphoneSerial: '',
      simCarrier: '',
      phoneNumber: '',
      simPlanId: null,
      branchId: null,
      os: emptyOsInfo(),
      initialStatus: 'Available',
      notes: '',
      internalNotes: '',
      imageUrl: '',
      imageFile: null,
      imagePreview: '',
      serialError: '',
      batchError: '',
      saveError: '',
      checkingSerial: false,
      showRequiredErrors: false
    };
  }

  /** A choice card was clicked: show that form. Every card but "Device" sets the (hidden) type. */
  chooseKind(device: DeviceForm, kind: DeviceFormKind): void {
    device.kind = kind;

    if (kind !== 'device') device.deviceType = KIND_TYPES[kind];
    else if (formKindForType(device.deviceType) !== 'device') device.deviceType = '';

    if (hasSimFields(kind)) this.loadSimPlans();

    device.saveError = '';
    this.updateBatchDuplicates();
  }

  /** Every form except Mobile has a serial field (Mobile has an IMEI instead). */
  private hasSerialField(device: DeviceForm): boolean {
    return hasSerialField(device.kind);
  }

  /** SIM Line and USB Modem: carrier, phone number and plan. */
  hasSimFields(device: DeviceForm): boolean {
    return hasSimFields(device.kind);
  }

  /** SIM Line, USB Modem and USB Flash get a generated name when it is left empty. */
  nameIsOptional(device: DeviceForm): boolean {
    return device.kind === 'sim' || device.kind === 'usbModem' || device.kind === 'usbFlash';
  }

  /** The name the API will generate, shown as a hint ('' until the fields it uses are filled). */
  defaultName(device: DeviceForm): string {
    if (device.kind === 'sim') return simLineDefaultName(device.simCarrier, device.phoneNumber);
    if (device.kind === 'usbModem') return usbModemDefaultName(device.simCarrier, device.phoneNumber);
    if (device.kind === 'usbFlash') return usbFlashDefaultName(device.brand, device.storage1);
    return '';
  }

  /** How the generated name is built, shown before its fields are filled. */
  defaultNamePattern(device: DeviceForm): string {
    if (device.kind === 'usbModem') return 'Carrier Modem - Phone Number';
    if (device.kind === 'usbFlash') return 'Brand Capacity Flash';
    return 'Carrier - Phone Number';
  }

  openAddCapacity(device: DeviceForm): void {
    this.addCapacityFor = device;
    this.newCapacity = '';
  }

  closeAddCapacity(): void {
    this.addCapacityFor = null;
    this.newCapacity = '';
  }

  /** "+ Add" next to Capacity: adds the value to the list and selects it. */
  addCapacity(device: DeviceForm): void {
    const value = this.newCapacity.trim();
    if (!value) return;

    if (!this.capacityOptions.includes(value)) this.capacityOptions.push(value);
    device.storage1 = value;
    this.closeAddCapacity();
  }

  /** Loaded once, when the first SIM Line or USB Modem is chosen. */
  private loadSimPlans(): void {
    if (this.simPlansLoaded) return;
    this.simPlansLoaded = true;

    this.simPlansService.getSimPlans().subscribe({
      next: plans => {
        this.simPlans = plans ?? [];
        this.cdr.detectChanges();
      },
      error: err => {
        this.simPlansLoaded = false;
        this.notify.apiError(err, 'Could not load SIM plans.');
      }
    });
  }

  /** Active plans of the device's carrier (empty until a carrier is chosen). */
  plansFor(device: DeviceForm): SimPlan[] {
    return device.simCarrier ? this.simPlans.filter(p => p.isActive && p.carrier === device.simCarrier) : [];
  }

  planLabel(plan: SimPlan): string {
    return simPlanLabel(plan);
  }

  /** A plan belongs to one carrier, so changing the carrier clears it. */
  onCarrierChange(device: DeviceForm): void {
    device.simPlanId = null;
    if (this.addPlanFor === device) this.closeAddPlan();
  }

  openAddPlan(device: DeviceForm): void {
    this.addPlanFor = device;
    this.newPlanName = '';
    this.newPlanType = 'Voice';
  }

  closeAddPlan(): void {
    this.addPlanFor = null;
    this.newPlanName = '';
  }

  /** Quick add: creates a plan of the device's carrier through the API and selects it. */
  addPlan(device: DeviceForm): void {
    const name = this.newPlanName.trim();
    if (!name || !device.simCarrier || this.addingPlan) return;

    this.addingPlan = true;

    this.simPlansService.createSimPlan({ name, carrier: device.simCarrier, planType: this.newPlanType, details: null, isActive: true })
      .pipe(finalize(() => {
        this.addingPlan = false;
        this.cdr.detectChanges();
      }))
      .subscribe({
        next: plan => {
          this.simPlans = [...this.simPlans, plan];
          device.simPlanId = plan.id;
          this.closeAddPlan();
          this.notify.success(`Plan ${plan.name} added`);
        },
        error: err => this.notify.apiError(err, 'Failed to add the plan.')
      });
  }

  /** Back to the choice cards. Values typed so far are kept. */
  changeKind(device: DeviceForm): void {
    device.kind = null;
    device.showRequiredErrors = false;
    this.cdr.detectChanges();
  }

  kindTitle(device: DeviceForm): string {
    return KIND_CHOICES.find(c => c.kind === device.kind)?.title ?? 'Choose what to add';
  }

  /** Laptop and Desktop need RAM, Storage and CPU (not N/A). */
  requiresHardware(device: DeviceForm): boolean {
    return requiresHardware(device.deviceType);
  }

  /** Every type except Bag, SIM Line and Mobile needs a serial. */
  requiresSerial(device: DeviceForm): boolean {
    return requiresSerial(device.deviceType);
  }

  missingFields(device: DeviceForm): RequiredDeviceField[] {
    return missingDeviceFields({
      deviceType: device.deviceType,
      serialNumber: device.serialNumber,
      ram: device.ram,
      storage: device.storage1 || device.storage2,
      cpu: device.cpu,
      brand: device.brand,
      model: device.model,
      imeiSerial: device.imeiSerial,
      simCarrier: device.simCarrier,
      phoneNumber: device.phoneNumber
    });
  }

  /** Mobile, Tablet, USB Modem: an IMEI, when given, must be 15 digits. */
  imeiError(device: DeviceForm): string {
    return hasImeiField(device.kind) ? imeiFormatError(device.imeiSerial) : '';
  }

  /** SIM Line, USB Modem: valid Egyptian mobile number. */
  phoneNumberError(device: DeviceForm): string {
    return hasSimFields(device.kind) ? phoneNumberFormatError(device.phoneNumber) : '';
  }

  /** Unchecking an accessory clears its serial. */
  onAccessoryToggle(device: DeviceForm, accessory: Accessory): void {
    if (!device[accessory]) device[`${accessory}Serial`] = '';
  }

  isMissing(device: DeviceForm, field: RequiredDeviceField): boolean {
    return device.showRequiredErrors && this.missingFields(device).includes(field);
  }

  missingMessage(device: DeviceForm, field: RequiredDeviceField): string {
    return missingFieldMessage(field, device.deviceType);
  }

  screenSizeError(device: DeviceForm): string {
    return screenSizeError(device.screenSizeInches);
  }

  /** Card outline: a save error, a highlighted missing field or an invalid screen size, IMEI or phone number. */
  hasFieldErrors(device: DeviceForm): boolean {
    return (device.showRequiredErrors && this.missingFields(device).length > 0)
      || !!this.screenSizeError(device) || !!this.imeiError(device) || !!this.phoneNumberError(device);
  }

  openScanFile(index: number): void {
    this.scanFileInputs.get(index)?.nativeElement.click();
  }

  onDeviceScanFile(event: Event, index: number): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];

    if (!file) return;

    const reader = new FileReader();

    reader.onload = () => {
      try {
        const data = JSON.parse(String(reader.result || '{}'));
        const device = this.devicesToAdd[index];

        device.deviceName = data.hostName || data.deviceName || device.deviceName;
        device.serialNumber = data.serviceTag || data.serialNumber || device.serialNumber;
        device.brand = data.systemManufacturer || data.brand || device.brand;
        device.model = data.systemModel || data.model || device.model;
        device.cpu = data.cpu || device.cpu;

        device.gpu = Array.isArray(data.gpu)
          ? data.gpu.join(', ')
          : (data.gpu || device.gpu);

        device.ram = data.totalPhysicalMemory || data.ram || device.ram;

        if (Array.isArray(data.hardDriveSpace)) {
          device.storage1 = data.hardDriveSpace[0]?.sizeGB
            ? `${data.hardDriveSpace[0].sizeGB} GB`
            : device.storage1;

          device.storage2 = data.hardDriveSpace[1]?.sizeGB
            ? `${data.hardDriveSpace[1].sizeGB} GB`
            : device.storage2;
        }

        device.screens = Number(data.screens) || device.screens;
        device.screenSizeInches = parseScreenSize(data.screenSizeInches ?? data.screenSize) ?? device.screenSizeInches;
        device.printer = Boolean(data.printer);
        device.scanner = Boolean(data.scanner);

        if (!device.deviceType) {
          device.deviceType = 'Laptop';
        }

        // OS, TPM, Secure Boot, Windows 11 readiness and scan date (System section).
        device.os = readScanOsInfo(data);

        const ipv4Text = Array.isArray(data.ipv4) ? data.ipv4.join(', ') : data.ipv4;

        device.internalNotes = [
          data.domain ? `Domain: ${data.domain}` : '',
          data.userName ? `Username: ${data.userName}` : '',
          data.userDomain ? `User Domain: ${data.userDomain}` : '',
          data.osName ? `OS Name: ${data.osName}` : '',
          data.osVersion ? `OS Version: ${data.osVersion}` : '',
          data.systemType ? `System Type: ${data.systemType}` : '',
          ipv4Text ? `IPv4: ${ipv4Text}` : ''
        ].filter(Boolean).join('\n');

        // Show right away which required fields the file did not fill.
        device.showRequiredErrors = true;
        const missing = this.missingFields(device);

        if (missing.length) {
          this.notify.error(`System info loaded, but ${missing.join(', ')} ${missing.length === 1 ? 'is' : 'are'} still required for ${device.deviceType}.`);
        } else {
          this.notify.success('System info loaded successfully');
        }
      } catch {
        this.notify.error('Invalid JSON file.');
      }

      input.value = '';
      this.cdr.detectChanges();

      // The import fills the serial (serviceTag): check it like a manual entry.
      this.checkSerial(index);
    };

    reader.readAsText(file);
  }

  onImageSelected(event: Event, index: number): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0] ?? null;

    if (!file) return;

    if (!file.type.startsWith('image/')) {
      this.notify.error('Please select a valid image file.');
      input.value = '';
      return;
    }

    this.devicesToAdd[index].imageFile = file;
    this.devicesToAdd[index].imagePreview = URL.createObjectURL(file);
    this.cdr.detectChanges();
  }

  removeImage(index: number): void {
    const preview = this.devicesToAdd[index].imagePreview;

    if (preview?.startsWith('blob:')) {
      URL.revokeObjectURL(preview);
    }

    this.devicesToAdd[index].imageFile = null;
    this.devicesToAdd[index].imagePreview = '';
    this.devicesToAdd[index].imageUrl = '';
    this.cdr.detectChanges();
  }

  addAnotherDevice(): void {
    this.devicesToAdd.push(this.createEmptyDevice());
  }

  removeDevice(index: number): void {
    if (this.devicesToAdd.length === 1) return;

    const preview = this.devicesToAdd[index].imagePreview;

    if (preview?.startsWith('blob:')) {
      URL.revokeObjectURL(preview);
    }

    this.devicesToAdd.splice(index, 1);
    this.updateBatchDuplicates();
  }

  cancel(): void {
    this.router.navigate(['/devices']);
  }

  /** Save is blocked while any serial is known to clash or is still being checked. */
  get hasSerialProblems(): boolean {
    return this.devicesToAdd.some(d => this.hasSerialField(d) && (d.serialError || d.batchError || d.checkingSerial));
  }

  /** The serial input changed: old errors no longer apply until it is checked again. */
  onSerialInput(device: DeviceForm): void {
    device.serialError = '';
    device.saveError = '';
    this.updateBatchDuplicates();
  }

  /** On blur (and after a system-info import): check the batch and the server. */
  checkSerial(index: number): void {
    const device = this.devicesToAdd[index];
    if (!device) return;

    this.updateBatchDuplicates();

    const serial = normalizeSerial(device.serialNumber);
    device.serialError = '';

    if (!serial) {
      device.checkingSerial = false;
      this.cdr.detectChanges();
      return;
    }

    device.checkingSerial = true;
    this.cdr.detectChanges();

    this.devicesService.checkSerial(serial).subscribe({
      next: result => {
        // Ignore a late answer for a value the user has already changed.
        if (normalizeSerial(device.serialNumber) !== serial) return;

        device.checkingSerial = false;
        device.serialError = result.exists ? serialInUseMessage(result) : '';
        this.cdr.detectChanges();
      },
      error: err => {
        // Not blocking: the server checks again on save.
        device.checkingSerial = false;
        this.notify.apiError(err, 'Could not check the serial number.');
        this.cdr.detectChanges();
      }
    });
  }

  /** Marks devices whose serial repeats inside this batch. Returns true if any do. */
  updateBatchDuplicates(): boolean {
    const bySerial = new Map<string, number[]>();

    // Only the Device and SIM Line forms have a serial field.
    const serialOf = (device: DeviceForm) => (this.hasSerialField(device) ? normalizeSerial(device.serialNumber) : '');

    this.devicesToAdd.forEach((device, i) => {
      const serial = serialOf(device);
      if (serial) bySerial.set(serial, [...(bySerial.get(serial) ?? []), i]);
    });

    let found = false;

    this.devicesToAdd.forEach((device, i) => {
      const indexes = bySerial.get(serialOf(device)) ?? [];
      const others = indexes.filter(x => x !== i).map(x => `#${x + 1}`);

      device.batchError = others.length ? `Same serial as Device ${others.join(', ')} in this batch` : '';
      found ||= others.length > 0;
    });

    this.cdr.detectChanges();
    return found;
  }

  saveDevices(): void {
    if (this.loading) return;

    const unchosen = this.devicesToAdd.findIndex(device => !device.kind);
    if (unchosen >= 0) {
      this.notify.error(`Device #${unchosen + 1}: choose what to add first.`);
      return;
    }

    // SIM Line, USB Modem and USB Flash get a generated name when left empty.
    const invalid = this.devicesToAdd.some(device => !this.nameIsOptional(device) && !device.deviceName.trim());

    if (invalid) {
      this.notify.error('Please enter device name.');
      return;
    }

    this.devicesToAdd.forEach(d => (d.showRequiredErrors = true));
    const incomplete = this.devicesToAdd
      .map((device, i) => ({ i, device, missing: this.missingFields(device) }))
      .filter(x => x.missing.length);

    if (incomplete.length) {
      const { i, device, missing } = incomplete[0];
      const label = device.deviceType ? ` (${device.deviceType})` : '';
      const more = incomplete.length > 1 ? ` (and ${incomplete.length - 1} more device(s))` : '';
      this.notify.error(`Device #${i + 1}${label}: ${missing.join(', ')} required${more}.`);
      this.cdr.detectChanges();
      return;
    }

    const formatError = (d: DeviceForm) => this.screenSizeError(d) || this.imeiError(d) || this.phoneNumberError(d);
    const badFormat = this.devicesToAdd.findIndex(formatError);
    if (badFormat >= 0) {
      this.notify.error(`Device #${badFormat + 1}: ${formatError(this.devicesToAdd[badFormat])}`);
      return;
    }

    if (this.updateBatchDuplicates()) {
      this.notify.error('Some serial numbers are repeated in this batch.');
      return;
    }

    if (this.hasSerialProblems) {
      this.notify.error('Fix the serial number errors first.');
      return;
    }

    this.loading = true;
    this.devicesToAdd.forEach(d => (d.saveError = ''));
    this.cdr.detectChanges();

    const batch = [...this.devicesToAdd];

    // One at a time: parallel creates could race on the next DEV-xxxx code.
    from(batch)
      .pipe(
        concatMap(device =>
          this.devicesService.createDevice(this.toRequest(device)).pipe(
            map(() => ({ device, error: null as unknown })),
            catchError(error => of({ device, error }))
          )
        ),
        toArray()
      )
      .subscribe(results => {
        this.loading = false;

        const failed = results.filter(r => r.error !== null);
        const savedCount = results.length - failed.length;

        if (failed.length === 0) {
          this.notify.success(`${savedCount} device(s) added successfully`);
          this.cdr.detectChanges();
          this.router.navigate(['/devices']);
          return;
        }

        for (const { device, error } of failed) {
          console.error('Create device error:', error);
          device.saveError = this.notify.getErrorMessage(error, 'Failed to save device.');
        }

        // Saved devices already exist; keep only the failed ones, with their data, for a retry.
        this.devicesToAdd = failed.map(f => f.device);

        const first = failed[0].device;
        const label = first.deviceName.trim() || 'Device';
        this.notify.error(
          savedCount > 0
            ? `${savedCount} saved, ${failed.length} not saved. ${label}: ${first.saveError}`
            : `${label}: ${first.saveError}`
        );

        this.cdr.detectChanges();
      });
  }

  private toRequest(device: DeviceForm): CreateDeviceRequest {
    const common = {
      status: device.initialStatus || 'Available',
      branchId: device.branchId,
      notes: device.notes || '',
      internalNotes: device.internalNotes || ''
    };

    if (device.kind === 'sim' || device.kind === 'usbModem') {
      // A SIM Line has no IMEI, brand or model; neither has hardware, accessories or an image.
      const modem = device.kind === 'usbModem';
      return {
        ...common,
        deviceName: device.deviceName.trim(),
        deviceType: KIND_TYPES[device.kind],
        platform: KIND_TYPES[device.kind],
        imeiSerial: modem ? normalizeImei(device.imeiSerial) : '',
        brand: modem ? device.brand : '',
        model: modem ? device.model.trim() : '',
        ram: '',
        storage: '',
        serialNumber: normalizeSerial(device.serialNumber),
        simCarrier: device.simCarrier,
        phoneNumber: normalizePhoneNumber(device.phoneNumber),
        simPlanId: device.simPlanId
      };
    }

    if (device.kind === 'mobile' || device.kind === 'tablet') {
      const tablet = device.kind === 'tablet';
      return {
        ...common,
        deviceName: device.deviceName.trim(),
        imeiSerial: normalizeImei(device.imeiSerial),
        serialNumber: tablet ? normalizeSerial(device.serialNumber) : '',
        deviceType: KIND_TYPES[device.kind],
        platform: KIND_TYPES[device.kind],
        brand: device.brand,
        model: device.model.trim(),
        ram: device.ram || '',
        storage: device.storage1 || '',
        storage1: device.storage1 || '',
        screenSizeInches: tablet ? device.screenSizeInches : null,
        imageUrl: device.imageUrl || '',
        imageFile: device.imageFile
      };
    }

    if (device.kind === 'usbFlash') {
      // The capacity is stored as Storage.
      return {
        ...common,
        deviceName: device.deviceName.trim(),
        serialNumber: normalizeSerial(device.serialNumber),
        deviceType: USB_FLASH_TYPE,
        platform: USB_FLASH_TYPE,
        brand: device.brand,
        model: '',
        ram: '',
        storage: device.storage1,
        storage1: device.storage1
      };
    }

    return {
      deviceName: device.deviceName.trim(),
      imeiSerial: device.imeiSerial?.trim() || '',
      serialNumber: normalizeSerial(device.serialNumber),
      deviceType: device.deviceType,
      platform: device.deviceType || 'N/A',
      brand: device.brand || '',
      model: device.model || 'N/A',
      ram: device.ram || '',
      storage: device.storage1 || device.storage2 || '',
      storage1: device.storage1 || '',
      storage2: device.storage2 || '',
      cpu: device.cpu || '',
      gpu: device.gpu || '',
      screens: device.screens,
      screenSizeInches: device.screenSizeInches,
      printer: device.printer,
      scanner: device.scanner,
      headphone: device.headphone,
      printerSerial: accessorySerial(device.printer, device.printerSerial),
      scannerSerial: accessorySerial(device.scanner, device.scannerSerial),
      headphoneSerial: accessorySerial(device.headphone, device.headphoneSerial),
      // Only Laptops and Desktops keep OS details (the API clears them for other types).
      os: requiresHardware(device.deviceType) ? { ...device.os, osName: device.os.osName.trim() } : null,
      ...common,
      imageUrl: device.imageUrl || '',
      imageFile: device.imageFile
    };
  }

  toggleAddBox(type: 'type' | 'brand' | 'ram' | 'storage'): void {
    this.closeAllAddBoxes();

    if (type === 'type') this.showAddType = true;
    if (type === 'brand') this.showAddBrand = true;
    if (type === 'ram') this.showAddRam = true;
    if (type === 'storage') this.showAddStorage = true;
  }

  closeAllAddBoxes(): void {
    this.showAddType = false;
    this.showAddBrand = false;
    this.showAddRam = false;
    this.showAddStorage = false;
  }

  addDeviceType(): void {
    const value = this.newType.trim();
    if (!value) return;

    if (formKindForType(value) !== 'device') {
      const card = KIND_CHOICES.find(c => c.kind === formKindForType(value))!.title;
      this.notify.error(`Use the ${card} card for this type.`);
      return;
    }

    if (!this.deviceTypes.includes(value)) {
      this.deviceTypes.push(value);
    }

    this.devicesToAdd[this.devicesToAdd.length - 1].deviceType = value;
    this.newType = '';
    this.showAddType = false;
  }

  addBrand(): void {
    const value = this.newBrand.trim();
    if (!value) return;

    if (!this.brands.includes(value)) {
      this.brands.push(value);
    }

    this.devicesToAdd[this.devicesToAdd.length - 1].brand = value;
    this.newBrand = '';
    this.showAddBrand = false;
  }

  addRam(): void {
    const value = this.newRam.trim();
    if (!value) return;

    if (!this.ramOptions.includes(value)) {
      this.ramOptions.push(value);
    }

    this.devicesToAdd[this.devicesToAdd.length - 1].ram = value;
    this.newRam = '';
    this.showAddRam = false;
  }

  addStorage(): void {
    const value = this.newStorage.trim();
    if (!value) return;

    if (!this.storageOptions.includes(value)) {
      this.storageOptions.push(value);
    }

    this.devicesToAdd[this.devicesToAdd.length - 1].storage1 = value;
    this.newStorage = '';
    this.showAddStorage = false;
  }
}