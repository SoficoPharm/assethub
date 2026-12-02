import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { AuthService } from '../../services/auth.service';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { finalize } from 'rxjs';
import {
  DEVICE_STATUSES,
  BulkDeleteResponse,
  DeviceRow,
  DevicesService,
  OS_FAMILIES,
  canUpgradeToWindows11,
  normalizePhoneNumber,
  osFamily,
  osLabel
} from '../../services/devices.service';
import { ALL_BRANCHES, Branch, BranchesService, NO_BRANCH_FILTER, matchesBranchFilter } from '../../services/branches.service';
import { NotificationService } from '../../core/notification.service';
import { AppDatePipe } from '../../core/app-date';
import { ExcelColumn, ExcelExportService, exportFileName, exportedMessage } from '../../core/excel-export.service';
import { DeleteDevicesDialog, DeviceToDelete, bulkDeleteSummary } from '../../shared/delete-devices-dialog/delete-devices-dialog';
import { ExportMenu } from '../../shared/export-menu/export-menu';

/**
 * Columns of the Devices export. Only fields of the list endpoint are used, so Created At is not
 * exported (GET /api/Devices doesn't return it). For a SIM Line or USB Modem, Serial Number is the
 * SIM serial. `includeDeleted` adds Deleted / Deleted At / Deleted By (SuperAdmin "Show deleted").
 */
export function deviceExportColumns(includeDeleted: boolean): ExcelColumn<DeviceRow>[] {
  const columns: ExcelColumn<DeviceRow>[] = [
    { header: 'Device Code', value: d => d.code, width: 12 },
    { header: 'Device Name', value: d => d.name, width: 28 },
    { header: 'Type', value: d => d.type, width: 12 },
    { header: 'Brand', value: d => d.brand, width: 14 },
    { header: 'Model', value: d => d.model, width: 20 },
    { header: 'Serial Number', value: d => d.serialNumber, width: 24 },
    { header: 'IMEI', value: d => d.imeiSerial, width: 18 },
    { header: 'Phone Number', value: d => d.phoneNumber, width: 14 },
    { header: 'Carrier', value: d => d.simCarrier, width: 11 },
    { header: 'SIM Plan', value: d => d.simPlanName, width: 20 },
    { header: 'CPU', value: d => d.cpu, width: 22 },
    { header: 'RAM', value: d => d.ram, width: 9 },
    { header: 'Storage', value: d => d.storage, width: 12 },
    { header: 'Screen Size (in)', value: d => d.screenSizeInches, width: 15, type: 'number' },
    { header: 'Number of Screens', value: d => d.screens, width: 17, type: 'number' },
    { header: 'OS Name', value: d => d.osName, width: 28 },
    { header: 'OS Version', value: d => d.osVersion, width: 11 },
    { header: 'OS Build', value: d => d.osBuild, width: 12 },
    { header: 'TPM', value: d => d.tpmVersion, width: 8 },
    { header: 'Secure Boot', value: d => d.secureBoot, width: 12, type: 'bool' },
    { header: 'Win11 Ready', value: d => d.win11Ready, width: 12, type: 'bool' },
    { header: 'Last Scan', value: d => d.lastScanAt, width: 17, type: 'date' },
    { header: 'Branch', value: d => d.branchName, width: 18 },
    { header: 'Status', value: d => d.status, width: 12 },
    // The API sends "—" for an unassigned device.
    { header: 'Assigned Employee', value: d => (d.assignedUser === '—' ? null : d.assignedUser), width: 24 },
    { header: 'Employee ID', value: d => d.employeeId, width: 14 },
    { header: 'Printer', value: d => d.printer, width: 9, type: 'bool' },
    { header: 'Printer Serial', value: d => d.printerSerial, width: 18 },
    { header: 'Scanner', value: d => d.scanner, width: 9, type: 'bool' },
    { header: 'Scanner Serial', value: d => d.scannerSerial, width: 18 },
    { header: 'Headphone', value: d => d.headphone, width: 11, type: 'bool' },
    { header: 'Headphone Serial', value: d => d.headphoneSerial, width: 18 }
  ];

  if (includeDeleted) {
    columns.push(
      { header: 'Deleted', value: d => d.isDeleted ?? false, width: 9, type: 'bool' },
      { header: 'Deleted At', value: d => d.deletedAt, width: 17, type: 'date' },
      { header: 'Deleted By', value: d => d.deletedBy, width: 20 }
    );
  }

  return columns;
}

@Component({
  selector: 'app-devices-list',
  standalone: true,
  imports: [CommonModule, RouterLink, FormsModule, DeleteDevicesDialog, AppDatePipe, ExportMenu],
  templateUrl: './devices-list.html',
  styleUrls: ['./devices-list.scss']
})
export class DevicesList implements OnInit {
  protected readonly auth = inject(AuthService);
  private readonly notify = inject(NotificationService);
  private readonly branchesService = inject(BranchesService);
  private readonly excel = inject(ExcelExportService);

  readonly allBranches = ALL_BRANCHES;
  readonly noBranch = NO_BRANCH_FILTER;

  searchText = '';
  selectedStatus = 'All';
  selectedType = 'All';
  selectedBranch = ALL_BRANCHES;
  selectedOs = 'All';

  statuses: string[] = ['All', ...DEVICE_STATUSES];
  types = ['All', 'Mobile', 'Laptop', 'Tablet', 'Desktop', 'Bag', 'SIM Line', 'USB Flash', 'USB Modem'];
  osFilters: string[] = ['All', ...OS_FAMILIES];

  devices: DeviceRow[] = [];
  branches: Branch[] = [];

  /** SuperAdmin only: deleted devices are listed too, with a Restore button. */
  showDeleted = false;

  /** Codes of the checked rows. Shared by bulk delete and Export selected. */
  selectedCodes = new Set<string>();

  /** True while an Excel file is being built. */
  exporting = false;

  /** Devices in the open delete dialog; null when it is closed. */
  deleteDialogDevices: DeviceToDelete[] | null = null;
  deleting = false;
  deleteResult: BulkDeleteResponse | null = null;
  restoringCode: string | null = null;

  loading = false;
  errorMessage = '';

  page = 1;
  pageSize = 12;

  constructor(
    private readonly devicesService: DevicesService,
    private readonly cdr: ChangeDetectorRef
  ) {}

  ngOnInit(): void {
    this.loadDevices();
    this.loadBranches();
  }

  loadDevices(): void {
    this.loading = true;
    this.errorMessage = '';

    this.devicesService.getDevices(this.showDeleted)
      .pipe(
        finalize(() => {
          this.loading = false;
          this.cdr.detectChanges();
        })
      )
      .subscribe({
        next: (res) => {
          this.devices = (res ?? []).map(device => ({
            ...device,
            imageUrl: this.normalizeImageUrl(device.imageUrl)
          }));

          this.selectedCodes.clear();
          this.page = 1;
          this.cdr.detectChanges();
        },
        error: (err) => {
          console.error('Devices error:', err);
          this.errorMessage = `Failed to load devices. Status: ${err.status || 'error'}`;
        }
      });
  }

  private loadBranches(): void {
    this.branchesService.getBranches().subscribe({
      next: branches => {
        this.branches = branches ?? [];
        this.cdr.detectChanges();
      },
      // Not blocking: the list works without the branch filter options.
      error: err => console.error('Branches error:', err)
    });
  }

  private normalizeImageUrl(imageUrl?: string): string {
    if (!imageUrl) return '';

    if (imageUrl.startsWith('http://') || imageUrl.startsWith('https://')) {
      return imageUrl;
    }

    return imageUrl;
  }

  get filteredDevices(): DeviceRow[] {
    const search = this.searchText.trim().toLowerCase();
    // IMEIs and phone numbers are stored without spaces (and dashes), so "010 1234-5678" still matches.
    const compactSearch = normalizePhoneNumber(search);

    return this.devices.filter(device => {
      const name = device.name ?? '';
      const code = device.code ?? '';
      const serial = device.serial ?? '';
      const type = device.type ?? '';
      const model = device.model ?? '';
      const status = device.status ?? '';
      const assignedUser = device.assignedUser ?? '';
      const employeeId = device.employeeId ?? '';
      const imei = device.imeiSerial ?? '';
      const phoneNumber = device.phoneNumber ?? '';
      const carrier = device.simCarrier ?? '';
      const serialNumber = device.serialNumber ?? '';
      const plan = device.simPlanName ?? '';
      const branchName = device.branchName ?? '';
      const branchCode = device.branchCode ?? '';
      const os = `${device.osName ?? ''} ${this.osText(device)}`;

      const matchesSearch =
        !search ||
        name.toLowerCase().includes(search) ||
        code.toLowerCase().includes(search) ||
        serial.toLowerCase().includes(search) ||
        type.toLowerCase().includes(search) ||
        model.toLowerCase().includes(search) ||
        status.toLowerCase().includes(search) ||
        assignedUser.toLowerCase().includes(search) ||
        employeeId.toLowerCase().includes(search) ||
        carrier.toLowerCase().includes(search) ||
        serialNumber.toLowerCase().includes(search) ||
        plan.toLowerCase().includes(search) ||
        branchName.toLowerCase().includes(search) ||
        branchCode.toLowerCase().includes(search) ||
        os.toLowerCase().includes(search) ||
        (!!compactSearch && (imei.toLowerCase().includes(compactSearch) || phoneNumber.includes(compactSearch)));

      const matchesStatus =
        this.selectedStatus === 'All' || status === this.selectedStatus;

      const matchesType =
        this.selectedType === 'All' || type === this.selectedType;

      return matchesSearch && matchesStatus && matchesType
        && matchesBranchFilter(this.selectedBranch, device.branchId) && this.matchesOs(device);
    });
  }

  /**
   * Windows 10 / Windows 11 by OS name. "Unknown" lists Laptops and Desktops whose OS isn't
   * Windows 10 or 11 (or isn't known), not phones, SIMs and bags.
   */
  private matchesOs(device: DeviceRow): boolean {
    if (this.selectedOs === 'All') return true;

    const family = osFamily(device.osName);
    if (this.selectedOs !== 'Unknown') return family === this.selectedOs;

    const type = (device.type ?? '').toLowerCase();
    return family === 'Unknown' && (type === 'laptop' || type === 'desktop');
  }

  get pagedDevices(): DeviceRow[] {
    const start = (this.page - 1) * this.pageSize;
    return this.filteredDevices.slice(start, start + this.pageSize);
  }

  get totalPages(): number {
    return Math.max(Math.ceil(this.filteredDevices.length / this.pageSize), 1);
  }

  get startEntry(): number {
    if (this.filteredDevices.length === 0) return 0;
    return (this.page - 1) * this.pageSize + 1;
  }

  get endEntry(): number {
    return Math.min(this.page * this.pageSize, this.filteredDevices.length);
  }

  setStatus(status: string): void {
    this.selectedStatus = status;
    this.onFiltersChanged();
  }

  setType(type: string): void {
    this.selectedType = type;
    this.onFiltersChanged();
  }

  setOs(os: string): void {
    this.selectedOs = os;
    this.onFiltersChanged();
  }

  clearFilters(): void {
    this.searchText = '';
    this.selectedStatus = 'All';
    this.selectedType = 'All';
    this.selectedBranch = ALL_BRANCHES;
    this.selectedOs = 'All';
    this.onFiltersChanged();
  }

  /** After any filter change: back to page 1, and rows the filters now hide are unchecked. */
  onFiltersChanged(): void {
    this.page = 1;
    this.pruneSelection();
  }

  private pruneSelection(): void {
    if (this.selectedCodes.size === 0) return;

    const visible = new Set(this.filteredDevices.map(d => d.code));
    for (const code of [...this.selectedCodes]) {
      if (!visible.has(code)) this.selectedCodes.delete(code);
    }
  }

  toggleShowDeleted(): void {
    this.showDeleted = !this.showDeleted;
    this.loadDevices();
  }

  goToPage(page: number): void {
    if (page < 1 || page > this.totalPages) return;
    this.page = page;
  }

  // ---- Selection, delete and export ----
  // Every role can check rows (for Export selected); only SuperAdmin/Admin see Delete selected.
  // Deleted rows (SuperAdmin "Show deleted") can be checked for export but are never sent to
  // bulk delete.

  isSelected(device: DeviceRow): boolean {
    return this.selectedCodes.has(device.code);
  }

  toggleSelected(device: DeviceRow): void {
    if (this.selectedCodes.has(device.code)) this.selectedCodes.delete(device.code);
    else this.selectedCodes.add(device.code);
  }

  /** The checked devices that the current filters still show. */
  get selectedDevices(): DeviceRow[] {
    return this.filteredDevices.filter(d => this.selectedCodes.has(d.code));
  }

  /** The checked devices that Delete selected acts on: deleted ones are left out. */
  get deletableSelected(): DeviceRow[] {
    return this.selectedDevices.filter(d => !d.isDeleted);
  }

  /** "Select all" covers every device the filters show, on every page. */
  get allSelected(): boolean {
    const visible = this.filteredDevices;
    return visible.length > 0 && visible.every(d => this.selectedCodes.has(d.code));
  }

  get someSelected(): boolean {
    return this.selectedDevices.length > 0 && !this.allSelected;
  }

  toggleSelectAll(): void {
    const visible = this.filteredDevices;
    if (this.allSelected) visible.forEach(d => this.selectedCodes.delete(d.code));
    else visible.forEach(d => this.selectedCodes.add(d.code));
  }

  /** Unchecks every row; the filters stay as they are. */
  clearSelection(): void {
    this.selectedCodes.clear();
  }

  /** Builds the .xlsx of the checked rows, or of every row the filters show. */
  async exportDevices(mode: 'selected' | 'all'): Promise<void> {
    const rows = mode === 'selected' ? this.selectedDevices : this.filteredDevices;
    if (!rows.length || this.exporting) return;

    this.exporting = true;
    this.cdr.detectChanges();

    try {
      await this.excel.export(exportFileName('Devices'), 'Devices', deviceExportColumns(this.showDeleted), rows);
      this.notify.success(exportedMessage(rows.length, 'device'));
    } catch (err) {
      console.error('Export error:', err);
      this.notify.error('Failed to export to Excel.');
    } finally {
      this.exporting = false;
      this.cdr.detectChanges();
    }
  }

  openDeleteSelected(): void {
    const devices = this.deletableSelected;
    if (!devices.length) return;

    this.deleteResult = null;
    this.deleteDialogDevices = devices.map(d => ({ code: d.code, name: d.name }));
  }

  confirmDelete(): void {
    if (!this.deleteDialogDevices || this.deleting) return;

    this.deleting = true;

    this.devicesService.bulkDelete(this.deleteDialogDevices.map(d => d.code))
      .pipe(finalize(() => {
        this.deleting = false;
        this.cdr.detectChanges();
      }))
      .subscribe({
        next: result => {
          this.deleteResult = result;
          const summary = bulkDeleteSummary(result);
          if (result.skipped > 0) this.notify.error(summary);
          else this.notify.success(summary);
          this.loadDevices();
        },
        error: err => {
          this.notify.apiError(err, 'Failed to delete the devices.');
          this.closeDeleteDialog();
        }
      });
  }

  closeDeleteDialog(): void {
    if (this.deleting) return;
    this.deleteDialogDevices = null;
    this.deleteResult = null;
  }

  restore(device: DeviceRow): void {
    if (this.restoringCode) return;
    if (!confirm(`Restore ${device.code} (${device.name})?`)) return;

    this.restoringCode = device.code;

    this.devicesService.restoreDevice(device.code)
      .pipe(finalize(() => {
        this.restoringCode = null;
        this.cdr.detectChanges();
      }))
      .subscribe({
        next: () => {
          this.notify.success(`${device.code} restored`);
          this.loadDevices();
        },
        error: err => this.notify.apiError(err, 'Failed to restore the device.')
      });
  }

  // ---- Display ----

  getStatusClass(status: string): string {
    return (status || '').toLowerCase();
  }

  /** "Windows 11 23H2", or '' when the OS is not known. */
  osText(device: DeviceRow): string {
    return osLabel(device);
  }

  /** Windows 10 machine that meets the Windows 11 requirements (from its last scan). */
  canUpgrade(device: DeviceRow): boolean {
    return canUpgradeToWindows11(device);
  }

  /** e.g. 15.6" (or '' when unknown). */
  formatScreenSize(device: DeviceRow): string {
    return device.screenSizeInches ? `${device.screenSizeInches}"` : '';
  }

  /** Hover text on the Model cell: the specs that are filled in. */
  specsTooltip(device: DeviceRow): string {
    return [
      device.cpu ? `CPU: ${device.cpu}` : '',
      device.ram ? `RAM: ${device.ram}` : '',
      device.storage ? `Storage: ${device.storage}` : '',
      device.screenSizeInches ? `Screen size: ${this.formatScreenSize(device)}` : '',
      device.screens ? `Number of screens: ${device.screens}` : '',
      device.imeiSerial ? `IMEI: ${device.imeiSerial}` : '',
      device.phoneNumber ? `Phone number: ${device.phoneNumber}` : '',
      device.phoneNumber && device.serialNumber ? `SIM serial: ${device.serialNumber}` : '',
      device.simPlanName ? `Plan: ${device.simPlanName}` : '',
      this.accessoryLine('Printer', device.printer, device.printerSerial),
      this.accessoryLine('Scanner', device.scanner, device.scannerSerial),
      this.accessoryLine('Headphone', device.headphone, device.headphoneSerial)
    ].filter(Boolean).join('\n');
  }

  /** Hover text on the OS cell. */
  osTooltip(device: DeviceRow): string {
    return [
      device.osName ?? '',
      device.osBuild ? `Build: ${device.osBuild}` : device.osVersion ? `Version: ${device.osVersion}` : '',
      device.tpmVersion ? `TPM: ${device.tpmVersion}` : '',
      device.secureBoot === true ? 'Secure Boot: on' : device.secureBoot === false ? 'Secure Boot: off' : '',
      device.win11Ready === false && osFamily(device.osName) === 'Windows 10' ? 'Not ready for Windows 11' : ''
    ].filter(Boolean).join('\n');
  }

  /** "Headphone serial: HP-1", or just "Headphone" when it has no serial; '' when not checked. */
  private accessoryLine(name: string, checked: boolean | undefined, serial: string | null | undefined): string {
    if (!checked) return '';
    return serial ? `${name} serial: ${serial}` : name;
  }

  getDeviceInitial(device: DeviceRow): string {
    const type = device.type || device.name || 'D';
    return type.charAt(0).toUpperCase();
  }

  getDeviceImage(device: DeviceRow): string {
    if (!device.imageUrl) return '';

    const separator = device.imageUrl.includes('?') ? '&' : '?';
    return `${device.imageUrl}${separator}v=${device.id}`;
  }

  openImage(device: DeviceRow): void {
    if (!device.imageUrl) return;
    window.open(device.imageUrl, '_blank');
  }

  onImageError(event: Event, device: DeviceRow): void {
    device.imageUrl = '';
    const img = event.target as HTMLImageElement;
    img.style.display = 'none';
    this.cdr.detectChanges();
  }
}
