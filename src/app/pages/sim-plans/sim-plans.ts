import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { AuthService } from '../../services/auth.service';
import { NotificationService } from '../../core/notification.service';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { finalize } from 'rxjs';
import { SIM_CARRIERS } from '../../services/devices.service';
import { SIM_PLAN_TYPES, SaveSimPlan, SimPlan, SimPlansService } from '../../services/sim-plans.service';

export const SIM_PLAN_NAME_MAX = 100;
export const SIM_PLAN_DETAILS_MAX = 1000;

@Component({
  selector: 'app-sim-plans',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './sim-plans.html',
  styleUrls: ['./sim-plans.scss']
})
export class SimPlans implements OnInit {
  protected readonly auth = inject(AuthService);
  private readonly notify = inject(NotificationService);
  private readonly simPlansService = inject(SimPlansService);
  private readonly cdr = inject(ChangeDetectorRef);

  readonly carriers = SIM_CARRIERS;
  readonly planTypes = SIM_PLAN_TYPES;
  readonly nameMax = SIM_PLAN_NAME_MAX;
  readonly detailsMax = SIM_PLAN_DETAILS_MAX;

  name = '';
  carrier = '';
  planType = '';
  details = '';
  editId: number | null = null;

  plans: SimPlan[] = [];

  isLoading = false;
  isSaving = false;
  /** Plan being deleted or activated/deactivated. */
  busyId: number | null = null;

  ngOnInit(): void {
    this.loadPlans();
  }

  loadPlans(): void {
    this.isLoading = true;

    this.simPlansService.getSimPlans()
      .pipe(finalize(() => {
        this.isLoading = false;
        this.cdr.detectChanges();
      }))
      .subscribe({
        next: data => {
          this.plans = data ?? [];
          this.cdr.detectChanges();
        },
        error: err => this.notify.apiError(err, 'Error loading SIM plans')
      });
  }

  savePlan(): void {
    if (!this.name.trim()) {
      this.notify.error('Please enter the plan name.');
      return;
    }

    if (!this.carrier || !this.planType) {
      this.notify.error('Please choose the carrier and the plan type.');
      return;
    }

    const payload: SaveSimPlan = {
      name: this.name.trim(),
      carrier: this.carrier,
      planType: this.planType,
      details: this.details.trim() || null,
      isActive: this.editId !== null ? null : true
    };

    this.isSaving = true;

    const request$ = this.editId !== null
      ? this.simPlansService.updateSimPlan(this.editId, payload)
      : this.simPlansService.createSimPlan(payload);

    request$
      .pipe(finalize(() => {
        this.isSaving = false;
        this.cdr.detectChanges();
      }))
      .subscribe({
        next: () => {
          this.notify.success(this.editId !== null ? 'SIM plan updated successfully' : 'SIM plan created successfully');
          this.resetForm();
          this.loadPlans();
        },
        error: err => this.notify.apiError(err, 'Error saving SIM plan')
      });
  }

  editPlan(plan: SimPlan): void {
    if (this.isSaving || this.busyId !== null) return;

    this.editId = plan.id;
    this.name = plan.name;
    this.carrier = plan.carrier;
    this.planType = plan.planType;
    this.details = plan.details ?? '';
  }

  /** Inactive plans can't be chosen for SIMs; SIMs that have one keep it. */
  toggleActive(plan: SimPlan): void {
    if (this.isSaving || this.busyId !== null) return;

    this.busyId = plan.id;

    this.simPlansService.updateSimPlan(plan.id, {
      name: plan.name,
      carrier: plan.carrier,
      planType: plan.planType,
      details: plan.details,
      isActive: !plan.isActive
    })
      .pipe(finalize(() => {
        this.busyId = null;
        this.cdr.detectChanges();
      }))
      .subscribe({
        next: () => {
          this.notify.success(`${plan.name} ${plan.isActive ? 'deactivated' : 'activated'}`);
          this.loadPlans();
        },
        error: err => this.notify.apiError(err, 'Error updating SIM plan')
      });
  }

  deletePlan(plan: SimPlan): void {
    if (this.isSaving || this.busyId !== null) return;
    if (!confirm(`Are you sure you want to delete ${plan.name} (${plan.carrier})?`)) return;

    this.busyId = plan.id;

    this.simPlansService.deleteSimPlan(plan.id)
      .pipe(finalize(() => {
        this.busyId = null;
        this.cdr.detectChanges();
      }))
      .subscribe({
        next: () => {
          this.notify.success('SIM plan deleted successfully');
          if (this.editId === plan.id) this.resetForm();
          this.loadPlans();
        },
        error: err => this.notify.apiError(err, 'Error deleting SIM plan')
      });
  }

  cancelEdit(): void {
    if (this.isSaving) return;
    this.resetForm();
  }

  resetForm(): void {
    this.name = '';
    this.carrier = '';
    this.planType = '';
    this.details = '';
    this.editId = null;
  }
}
