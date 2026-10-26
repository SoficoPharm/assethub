import { Component, EventEmitter, Input, Output } from '@angular/core';
import { BulkDeleteResponse } from '../../services/devices.service';

export interface DeviceToDelete {
  code: string;
  name: string;
}

/**
 * "5 deleted, 2 skipped: DEV-0012 is assigned to Ahmed". Each skipped reason is cut at its first
 * sentence, so "... Return it from Ahmed first." is left for the dialog's full list.
 */
export function bulkDeleteSummary(result: BulkDeleteResponse): string {
  const counts = `${result.deleted} deleted, ${result.skipped} skipped`;
  const reasons = result.results
    .filter(r => r.outcome === 'skipped')
    .map(r => {
      const reason = (r.reason ?? 'Not deleted').split('. ')[0].replace(/\.$/, '');
      // "Device not found" / "Already deleted" don't name the device on their own.
      return reason.includes(r.code) ? reason : `${r.code}: ${reason.charAt(0).toLowerCase()}${reason.slice(1)}`;
    });

  return reasons.length ? `${counts}: ${reasons.join('; ')}` : counts;
}

/**
 * Confirm dialog for deleting one or more devices, then (when `result` is set) the outcome of
 * each. The parent does the API call: `confirmed` asks it to, `closed` dismisses the dialog.
 */
@Component({
  selector: 'app-delete-devices-dialog',
  standalone: true,
  templateUrl: './delete-devices-dialog.html',
  styleUrls: ['./delete-devices-dialog.scss']
})
export class DeleteDevicesDialog {
  @Input({ required: true }) devices: DeviceToDelete[] = [];
  /** True while the delete request runs. */
  @Input() busy = false;
  /** Set once the delete finished: the dialog then shows the outcome. */
  @Input() result: BulkDeleteResponse | null = null;

  @Output() confirmed = new EventEmitter<void>();
  @Output() closed = new EventEmitter<void>();

  get title(): string {
    if (this.result) return 'Delete result';
    return this.devices.length === 1 ? 'Delete device?' : `Delete ${this.devices.length} devices?`;
  }

  get summary(): string {
    return this.result ? bulkDeleteSummary(this.result) : '';
  }

  get skipped() {
    return this.result?.results.filter(r => r.outcome === 'skipped') ?? [];
  }

  get deleted() {
    return this.result?.results.filter(r => r.outcome === 'deleted') ?? [];
  }

  close(): void {
    if (!this.busy) this.closed.emit();
  }
}
