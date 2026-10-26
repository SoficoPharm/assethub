import { Component, Input } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AppDatePipe } from '../../core/app-date';
import { DeviceOsInfo, canUpgradeToWindows11, flagText, osFamily, osLabel } from '../../services/devices.service';

/**
 * The "System" section of the Laptop/Desktop form (Add and Edit Device). The values come from
 * the AssetHubScan.ps1 file; only the OS name can be typed (for machines that weren't scanned).
 */
@Component({
  selector: 'app-device-system-info',
  standalone: true,
  imports: [FormsModule, AppDatePipe],
  templateUrl: './device-system-info.html',
  styleUrls: ['./device-system-info.scss']
})
export class DeviceSystemInfo {
  /** Edited in place (OS name). */
  @Input({ required: true }) os!: DeviceOsInfo;
  /** Makes input names unique when several devices are on one page. */
  @Input() idSuffix = '';
  @Input() disabled = false;

  get release(): string {
    return osFamily(this.os.osName) === 'Unknown' ? '' : osLabel(this.os);
  }

  get canUpgrade(): boolean {
    return canUpgradeToWindows11(this.os);
  }

  /** A Windows 10 machine the scan found not ready (some check failed). */
  get notReady(): boolean {
    return osFamily(this.os.osName) === 'Windows 10' && this.os.win11Ready === false;
  }

  flag(value: boolean | null): string {
    return flagText(value);
  }
}
