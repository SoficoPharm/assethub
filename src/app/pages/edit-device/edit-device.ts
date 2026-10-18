import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { NotificationService } from '../../core/notification.service';
import { AuthService } from '../../services/auth.service';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, ActivatedRoute } from '@angular/router';
import { finalize } from 'rxjs';
import { SIM_PLAN_TYPES, SimPlan, SimPlanType, SimPlansService, simPlanLabel } from '../../services/sim-plans.service';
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
  phoneNumberFormatError,
  requiresHardware,
  requiresSerial,
  screenSizeError,
  serialInUseMessage,
  simLineDefaultName,
  usbFlashDefaultName,
  usbModemDefaultName
} from '../../services/devices.service';

const KIND_TITLES: Record<DeviceFormKind, string> = {
  sim: 'SIM Line', mobile: 'Mobile Phone', tablet: 'Tablet', usbFlash: 'USB Flash', usbModem: 'USB Modem', device: 'Device'
};

@Component({
  selector: 'app-edit-device',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './edit-device.html',
  styleUrls: ['./edit-device.scss']
})
export class EditDevice implements OnInit {
  private readonly notify = inject(NotificationService);
  readonly auth = inject(AuthService);

  deviceCode = '';

  deviceName = '';
  imeiSerial = '';
  serialNumber = '';
  deviceType = '';
  platform = '';
  brand = '';
  model = '';
  ram = '';
  storage1 = '';
  storage2 = '';
  cpu = '';
  gpu = '';
  screens: number | null = null;
  screenSizeInches: number | null = null;
  printer = false;
  scanner = false;
  headphone = false;
  printerSerial = '';
  scannerSerial = '';
  headphoneSerial = '';
  simCarrier = '';
  phoneNumber = '';
  simPlanId: number | null = null;
  /** The plan the SIM had when loaded: it stays selectable even if it is now inactive. */
  currentPlanId: number | null = null;
  status: DeviceStatus = 'Available';

  /** The form matching the device's type, decided when it loads. */
  formKind: DeviceFormKind = 'device';
  notes = '';
  internalNotes = '';
  imageUrl = '';

  /** Status and assignee as loaded, used to explain what a status change will do. */
  originalStatus: DeviceStatus = 'Available';
  assignedUser = '';

  imageFile: File | null = null;
  imagePreview = '';

  loading = false;
  saving = false;

  /** Serial already used by another device (from check-serial). Blocks Save while set. */
  serialError = '';
  checkingSerial = false;

  /** Set after a save attempt: missing required fields are highlighted. */
  showRequiredErrors = false;

  private readonly simPlansService = inject(SimPlansService);

  readonly simCarriers = SIM_CARRIERS;
  readonly planTypes = SIM_PLAN_TYPES;

  /** All SIM plans, loaded for SIM Lines only. */
  simPlans: SimPlan[] = [];

  showAddPlan = false;
  newPlanName = '';
  newPlanType: SimPlanType = 'Voice';
  addingPlan = false;

  /** The Device and SIM Line forms have a serial field (Mobile has an IMEI instead). */
  get hasSerialField(): boolean {
    return hasSerialField(this.formKind);
  }

  /** Active plans of the chosen carrier, plus the SIM's own plan even if it is now inactive. */
  get planOptions(): SimPlan[] {
    return this.simCarrier
      ? this.simPlans.filter(p => p.carrier === this.simCarrier && (p.isActive || p.id === this.currentPlanId))
      : [];
  }

  planLabel(plan: SimPlan): string {
    return simPlanLabel(plan) + (plan.isActive ? '' : ' (inactive)');
  }

  private loadSimPlans(): void {
    this.simPlansService.getSimPlans().subscribe({
      next: plans => {
        this.simPlans = plans ?? [];
        this.cdr.detectChanges();
      },
      error: err => this.notify.apiError(err, 'Could not load SIM plans.')
    });
  }

  /** A plan belongs to one carrier, so changing the carrier clears it. */
  onCarrierChange(): void {
    this.simPlanId = null;
    this.closeAddPlan();
  }

  openAddPlan(): void {
    this.showAddPlan = true;
    this.newPlanName = '';
    this.newPlanType = 'Voice';
  }

  closeAddPlan(): void {
    this.showAddPlan = false;
    this.newPlanName = '';
  }

  /** Quick add: creates a plan of the chosen carrier through the API and selects it. */
  addPlan(): void {
    const name = this.newPlanName.trim();
    if (!name || !this.simCarrier || this.addingPlan) return;

    this.addingPlan = true;

    this.simPlansService.createSimPlan({ name, carrier: this.simCarrier, planType: this.newPlanType, details: null, isActive: true })
      .pipe(finalize(() => {
        this.addingPlan = false;
        this.cdr.detectChanges();
      }))
      .subscribe({
        next: plan => {
          this.simPlans = [...this.simPlans, plan];
          this.simPlanId = plan.id;
          this.closeAddPlan();
          this.notify.success(`Plan ${plan.name} added`);
        },
        error: err => this.notify.apiError(err, 'Failed to add the plan.')
      });
  }

  /** USB Flash capacities (stored as Storage); "+ Add" appends to this list. */
  capacityOptions = [...USB_FLASH_CAPACITIES];
  showAddCapacity = false;
  newCapacity = '';

  /** Types for the "Device" form. SIM Line, Mobile, Tablet, USB Flash and USB Modem have their own forms. */
  deviceTypes = ['Laptop', 'Desktop', 'Bag'];
  brands = ['Apple', 'Samsung', 'Lenovo', 'Dell', 'HP', 'Huawei', 'ZTE', 'Kingston', 'SanDisk', 'Vodafone', 'Orange', 'Etisalat'];
  ramOptions = ['N/A', '4 GB', '8 GB', '16 GB', '32 GB'];
  storageOptions = ['N/A', '128 GB', '256 GB', '512 GB', '1 TB'];

  showAddType = false;
  showAddBrand = false;
  showAddRam = false;
  showAddStorage = false;

  newType = '';
  newBrand = '';
  newRam = '';
  newStorage = '';

  constructor(
    private readonly router: Router,
    private readonly route: ActivatedRoute,
    private readonly devicesService: DevicesService,
    private readonly cdr: ChangeDetectorRef
  ) {}

  /** Assigned can be kept but never chosen; assigning happens only through Assignments. */
  get statusOptions(): DeviceStatus[] {
    return this.originalStatus === 'Assigned'
      ? ['Assigned', ...EDITABLE_DEVICE_STATUSES]
      : EDITABLE_DEVICE_STATUSES;
  }

  /** Laptop and Desktop need RAM, Storage and CPU (not N/A). */
  get requiresHardware(): boolean {
    return requiresHardware(this.deviceType);
  }

  /** Every type except Bag, SIM Line and Mobile needs a serial. */
  get requiresSerial(): boolean {
    return requiresSerial(this.deviceType);
  }

  get kindTitle(): string {
    return KIND_TITLES[this.formKind];
  }

  get missingFields(): RequiredDeviceField[] {
    return missingDeviceFields({
      deviceType: this.deviceType,
      serialNumber: this.serialNumber,
      ram: this.ram,
      storage: this.storage1 || this.storage2,
      cpu: this.cpu,
      brand: this.brand,
      model: this.model,
      imeiSerial: this.imeiSerial,
      simCarrier: this.simCarrier,
      phoneNumber: this.phoneNumber
    });
  }

  /** Mobile, Tablet, USB Modem: an IMEI, when given, must be 15 digits. */
  get imeiError(): string {
    return hasImeiField(this.formKind) ? imeiFormatError(this.imeiSerial) : '';
  }

  /** SIM Line, USB Modem: valid Egyptian mobile number. */
  get phoneNumberError(): string {
    return hasSimFields(this.formKind) ? phoneNumberFormatError(this.phoneNumber) : '';
  }

  /** SIM Line and USB Modem: carrier, phone number and plan. */
  get hasSimFields(): boolean {
    return hasSimFields(this.formKind);
  }

  /** SIM Line, USB Modem and USB Flash get a generated name when it is left empty. */
  get nameIsOptional(): boolean {
    return this.formKind === 'sim' || this.formKind === 'usbModem' || this.formKind === 'usbFlash';
  }

  /** How the generated name is built, shown before its fields are filled. */
  get defaultNamePattern(): string {
    if (this.formKind === 'usbModem') return 'Carrier Modem - Phone Number';
    if (this.formKind === 'usbFlash') return 'Brand Capacity Flash';
    return 'Carrier - Phone Number';
  }

  /** "+ Add" next to Capacity: adds the value to the list and selects it. */
  addCapacity(): void {
    const value = this.newCapacity.trim();
    if (!value) return;
    if (!this.capacityOptions.includes(value)) this.capacityOptions.push(value);
    this.storage1 = value;
    this.newCapacity = '';
    this.showAddCapacity = false;
  }

  /** The name the API generates for an empty name ('' until the fields it uses are filled). */
  get defaultName(): string {
    if (this.formKind === 'usbModem') return usbModemDefaultName(this.simCarrier, this.phoneNumber);
    if (this.formKind === 'usbFlash') return usbFlashDefaultName(this.brand, this.storage1);
    return simLineDefaultName(this.simCarrier, this.phoneNumber);
  }

  /** Unchecking an accessory clears its serial. */
  onAccessoryToggle(accessory: 'printer' | 'scanner' | 'headphone'): void {
    if (!this[accessory]) this[`${accessory}Serial`] = '';
  }

  isMissing(field: RequiredDeviceField): boolean {
    return this.showRequiredErrors && this.missingFields.includes(field);
  }

  missingMessage(field: RequiredDeviceField): string {
    return missingFieldMessage(field, this.deviceType);
  }

  get screenSizeError(): string {
    return screenSizeError(this.screenSizeInches);
  }

  onSerialInput(): void {
    this.serialError = '';
  }

  /** On blur: is this serial used by another device? */
  checkSerial(): void {
    const serial = normalizeSerial(this.serialNumber);
    this.serialError = '';

    if (!serial) {
      this.checkingSerial = false;
      this.cdr.detectChanges();
      return;
    }

    this.checkingSerial = true;
    this.cdr.detectChanges();

    this.devicesService.checkSerial(serial, this.deviceCode).subscribe({
      next: result => {
        // Ignore a late answer for a value the user has already changed.
        if (normalizeSerial(this.serialNumber) !== serial) return;

        this.checkingSerial = false;
        this.serialError = result.exists ? serialInUseMessage(result) : '';
        this.cdr.detectChanges();
      },
      error: err => {
        // Not blocking: the server checks again on save.
        this.checkingSerial = false;
        this.notify.apiError(err, 'Could not check the serial number.');
        this.cdr.detectChanges();
      }
    });
  }

  get willReturnDevice(): boolean {
    return this.originalStatus === 'Assigned' && this.status !== 'Assigned';
  }

  ngOnInit(): void {
    this.deviceCode = this.route.snapshot.paramMap.get('code') || '';

    if (!this.deviceCode) {
      this.router.navigate(['/devices']);
      return;
    }

    this.loadDevice();
  }

  loadDevice(): void {
    this.loading = true;

    this.devicesService.getDeviceByCode(this.deviceCode)
      .pipe(finalize(() => {
        this.loading = false;
        this.cdr.detectChanges();
      }))
      .subscribe({
        next: (device) => {
          this.deviceName = device.name || '';
          this.imeiSerial = device.imeiSerial || '';
          this.serialNumber = device.serialNumber || '';
          this.deviceType = device.type || '';
          this.platform = device.platform || '';
          this.brand = device.brand || '';
          this.model = device.model || '';
          this.ram = device.ram || '';
          this.storage1 = device.storage1 || device.storage || '';
          this.storage2 = device.storage2 || '';
          this.cpu = device.cpu || '';
          this.gpu = device.gpu || '';
          this.screens = device.screens ?? null;
          this.screenSizeInches = device.screenSizeInches ?? null;
          this.printer = !!device.printer;
          this.scanner = !!device.scanner;
          this.headphone = !!device.headphone;
          this.printerSerial = device.printerSerial || '';
          this.scannerSerial = device.scannerSerial || '';
          this.headphoneSerial = device.headphoneSerial || '';
          this.simCarrier = device.simCarrier || '';
          this.phoneNumber = device.phoneNumber || '';
          this.simPlanId = device.simPlanId ?? null;
          this.currentPlanId = this.simPlanId;
          this.formKind = formKindForType(this.deviceType);
          if (hasSimFields(this.formKind)) this.loadSimPlans();
          this.notes = device.notes || '';
          this.internalNotes = device.internalNotes || '';
          this.imageUrl = device.imageUrl || '';
          this.imagePreview = device.imageUrl || '';
          this.status = device.status || 'Available';
          this.originalStatus = this.status;
          this.assignedUser = device.assignedUser && device.assignedUser !== '—' ? device.assignedUser : '';

          this.ensureCurrentValuesExistInDropdowns();
        },
        error: (err) => {
          console.error('Get device error:', err);
          this.notify.apiError(err, 'Failed to load device.');
        }
      });
  }

  onImageSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0] ?? null;

    if (!file) return;

    if (!file.type.startsWith('image/')) {
      this.notify.error('Please select a valid image file.');
      input.value = '';
      return;
    }

    if (this.imagePreview?.startsWith('blob:')) {
      URL.revokeObjectURL(this.imagePreview);
    }

    this.imageFile = file;
    this.imagePreview = URL.createObjectURL(file);
    this.cdr.detectChanges();
  }

  removeImage(): void {
    if (this.imagePreview?.startsWith('blob:')) {
      URL.revokeObjectURL(this.imagePreview);
    }

    this.imageFile = null;
    this.imagePreview = '';
    this.imageUrl = '';
    this.cdr.detectChanges();
  }

  saveChanges(): void {
    // SIM Line, USB Modem and USB Flash get a generated name when left empty.
    if (!this.nameIsOptional && !this.deviceName.trim()) {
      this.notify.error('Please enter device name.');
      return;
    }

    this.showRequiredErrors = true;
    const missing = this.missingFields;
    if (missing.length) {
      const forType = this.deviceType ? ` for ${this.deviceType}` : '';
      this.notify.error(`${missing.join(', ')} ${missing.length === 1 ? 'is' : 'are'} required${forType}.`);
      this.cdr.detectChanges();
      return;
    }

    const formatError = this.screenSizeError || this.imeiError || this.phoneNumberError;
    if (formatError) {
      this.notify.error(formatError);
      return;
    }

    if (this.hasSerialField && (this.serialError || this.checkingSerial)) {
      this.notify.error(this.serialError || 'Still checking the serial number.');
      return;
    }

    if (this.willReturnDevice) {
      const confirmed = confirm(
        `This device is assigned to ${this.assignedUser || 'an employee'}. ` +
        `Changing its status to ${this.status} will return it. Continue?`
      );
      if (!confirmed) return;
    }

    this.saving = true;

    this.devicesService.updateDeviceByCode(this.deviceCode, this.toRequest())
      .pipe(finalize(() => {
        this.saving = false;
        this.cdr.detectChanges();
      }))
      .subscribe({
        next: () => {
          this.notify.success('Device updated successfully');
          this.router.navigate(['/devices']);
        },
        error: (err) => {
          console.error('Update device error:', err);
          this.notify.apiError(err, 'Failed to update device.');
          if (err?.status === 409 && this.hasSerialField) this.checkSerial();
        }
      });
  }

  private toRequest(): CreateDeviceRequest {
    const common = {
      status: this.status,
      notes: this.notes || '',
      internalNotes: this.internalNotes || ''
    };

    if (this.formKind === 'sim' || this.formKind === 'usbModem') {
      // A SIM Line has no IMEI, brand or model; neither has hardware, accessories or an image.
      const modem = this.formKind === 'usbModem';
      return {
        ...common,
        deviceName: this.deviceName.trim(),
        deviceType: KIND_TYPES[this.formKind],
        platform: KIND_TYPES[this.formKind],
        imeiSerial: modem ? normalizeImei(this.imeiSerial) : '',
        brand: modem ? this.brand : '',
        model: modem ? this.model.trim() : '',
        ram: '',
        storage: '',
        simCarrier: this.simCarrier,
        serialNumber: normalizeSerial(this.serialNumber),
        phoneNumber: normalizePhoneNumber(this.phoneNumber),
        simPlanId: this.simPlanId
      };
    }

    if (this.formKind === 'mobile' || this.formKind === 'tablet') {
      const tablet = this.formKind === 'tablet';
      return {
        ...common,
        deviceName: this.deviceName.trim(),
        imeiSerial: normalizeImei(this.imeiSerial),
        serialNumber: tablet ? normalizeSerial(this.serialNumber) : '',
        deviceType: KIND_TYPES[this.formKind],
        platform: this.platform || KIND_TYPES[this.formKind],
        brand: this.brand,
        model: this.model.trim(),
        ram: this.ram || '',
        storage: this.storage1 || '',
        storage1: this.storage1 || '',
        screenSizeInches: tablet ? this.screenSizeInches : null,
        imageUrl: this.imageUrl || '',
        imageFile: this.imageFile
      };
    }

    if (this.formKind === 'usbFlash') {
      // The capacity is stored as Storage.
      return {
        ...common,
        deviceName: this.deviceName.trim(),
        serialNumber: normalizeSerial(this.serialNumber),
        deviceType: USB_FLASH_TYPE,
        platform: USB_FLASH_TYPE,
        brand: this.brand,
        model: '',
        ram: '',
        storage: this.storage1,
        storage1: this.storage1
      };
    }

    return {
      ...common,
      deviceName: this.deviceName.trim(),
      imeiSerial: this.imeiSerial.trim(),
      serialNumber: normalizeSerial(this.serialNumber),
      deviceType: this.deviceType,
      platform: this.platform || this.deviceType || 'N/A',
      brand: this.brand || '',
      model: this.model || 'N/A',
      ram: this.ram || '',
      storage: this.storage1 || this.storage2 || '',
      storage1: this.storage1 || '',
      storage2: this.storage2 || '',
      cpu: this.cpu.trim(),
      gpu: this.gpu.trim(),
      screens: this.screens,
      screenSizeInches: this.screenSizeInches,
      printer: this.printer,
      scanner: this.scanner,
      headphone: this.headphone,
      printerSerial: accessorySerial(this.printer, this.printerSerial),
      scannerSerial: accessorySerial(this.scanner, this.scannerSerial),
      headphoneSerial: accessorySerial(this.headphone, this.headphoneSerial),
      imageUrl: this.imageUrl || '',
      imageFile: this.imageFile
    };
  }

  deleteDevice(): void {
    const confirmed = confirm(`Are you sure you want to delete ${this.deviceName}?`);
    if (!confirmed) return;

    this.saving = true;

    this.devicesService.deleteDeviceByCode(this.deviceCode)
      .pipe(finalize(() => {
        this.saving = false;
        this.cdr.detectChanges();
      }))
      .subscribe({
        next: () => {
          this.notify.success('Device deleted successfully');
          this.router.navigate(['/devices']);
        },
        error: (err) => {
          console.error('Delete device error:', err);
          this.notify.apiError(err, 'Failed to delete device.');
        }
      });
  }

  cancel(): void {
    this.router.navigate(['/devices']);
  }

  backToList(): void {
    this.router.navigate(['/devices']);
  }

  ensureCurrentValuesExistInDropdowns(): void {
    if (this.deviceType && !this.deviceTypes.includes(this.deviceType)) this.deviceTypes.push(this.deviceType);
    if (this.brand && !this.brands.includes(this.brand)) this.brands.push(this.brand);
    if (this.ram && !this.ramOptions.includes(this.ram)) this.ramOptions.push(this.ram);
    if (this.storage1 && !this.storageOptions.includes(this.storage1)) this.storageOptions.push(this.storage1);
    if (this.storage2 && !this.storageOptions.includes(this.storage2)) this.storageOptions.push(this.storage2);
    if (this.formKind === 'usbFlash' && this.storage1 && !this.capacityOptions.includes(this.storage1)) this.capacityOptions.push(this.storage1);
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
      this.notify.error(`${KIND_TITLES[formKindForType(value)]} has its own form. Add it from Add Device.`);
      return;
    }
    if (!this.deviceTypes.includes(value)) this.deviceTypes.push(value);
    this.deviceType = value;
    this.newType = '';
    this.showAddType = false;
  }

  addBrand(): void {
    const value = this.newBrand.trim();
    if (!value) return;
    if (!this.brands.includes(value)) this.brands.push(value);
    this.brand = value;
    this.newBrand = '';
    this.showAddBrand = false;
  }

  addRam(): void {
    const value = this.newRam.trim();
    if (!value) return;
    if (!this.ramOptions.includes(value)) this.ramOptions.push(value);
    this.ram = value;
    this.newRam = '';
    this.showAddRam = false;
  }

  addStorage(): void {
    const value = this.newStorage.trim();
    if (!value) return;
    if (!this.storageOptions.includes(value)) this.storageOptions.push(value);
    this.storage1 = value;
    this.newStorage = '';
    this.showAddStorage = false;
  }
}
