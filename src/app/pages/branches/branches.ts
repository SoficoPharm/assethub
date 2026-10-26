import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { AuthService } from '../../services/auth.service';
import { NotificationService } from '../../core/notification.service';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { finalize } from 'rxjs';
import {
  BRANCH_ADDRESS_MAX,
  BRANCH_CODE_MAX,
  BRANCH_NAME_MAX,
  Branch,
  BranchesService,
  SaveBranch,
  branchCodeError,
  normalizeBranchCode
} from '../../services/branches.service';

@Component({
  selector: 'app-branches',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './branches.html',
  styleUrls: ['./branches.scss']
})
export class Branches implements OnInit {
  protected readonly auth = inject(AuthService);
  private readonly notify = inject(NotificationService);
  private readonly branchesService = inject(BranchesService);
  private readonly cdr = inject(ChangeDetectorRef);

  readonly nameMax = BRANCH_NAME_MAX;
  readonly codeMax = BRANCH_CODE_MAX;
  readonly addressMax = BRANCH_ADDRESS_MAX;

  name = '';
  code = '';
  address = '';
  editId: number | null = null;

  branches: Branch[] = [];

  isLoading = false;
  isSaving = false;
  /** Branch being deleted or activated/deactivated. */
  busyId: number | null = null;

  ngOnInit(): void {
    this.loadBranches();
  }

  get codeError(): string {
    return branchCodeError(this.code);
  }

  loadBranches(): void {
    this.isLoading = true;

    this.branchesService.getBranches()
      .pipe(finalize(() => {
        this.isLoading = false;
        this.cdr.detectChanges();
      }))
      .subscribe({
        next: data => {
          this.branches = data ?? [];
          this.cdr.detectChanges();
        },
        error: err => this.notify.apiError(err, 'Error loading branches')
      });
  }

  /** Codes are stored upper-case, so the input shows them that way while typing. */
  onCodeInput(): void {
    this.code = this.code.toUpperCase();
  }

  saveBranch(): void {
    if (!this.name.trim() || !this.code.trim()) {
      this.notify.error('Please enter the branch name and code.');
      return;
    }

    if (this.codeError) {
      this.notify.error(`Branch code: ${this.codeError}`);
      return;
    }

    const payload: SaveBranch = {
      name: this.name.trim(),
      code: normalizeBranchCode(this.code),
      address: this.address.trim() || null,
      isActive: this.editId !== null ? null : true
    };

    this.isSaving = true;

    const request$ = this.editId !== null
      ? this.branchesService.updateBranch(this.editId, payload)
      : this.branchesService.createBranch(payload);

    request$
      .pipe(finalize(() => {
        this.isSaving = false;
        this.cdr.detectChanges();
      }))
      .subscribe({
        next: () => {
          this.notify.success(this.editId !== null ? 'Branch updated successfully' : 'Branch created successfully');
          this.resetForm();
          this.loadBranches();
        },
        error: err => this.notify.apiError(err, 'Error saving branch')
      });
  }

  editBranch(branch: Branch): void {
    if (this.isSaving || this.busyId !== null) return;

    this.editId = branch.id;
    this.name = branch.name;
    this.code = branch.code;
    this.address = branch.address ?? '';
  }

  /** Inactive branches can't be chosen; devices and employees that have one keep it. */
  toggleActive(branch: Branch): void {
    if (this.isSaving || this.busyId !== null) return;

    this.busyId = branch.id;

    this.branchesService.updateBranch(branch.id, {
      name: branch.name,
      code: branch.code,
      address: branch.address,
      isActive: !branch.isActive
    })
      .pipe(finalize(() => {
        this.busyId = null;
        this.cdr.detectChanges();
      }))
      .subscribe({
        next: () => {
          this.notify.success(`${branch.name} ${branch.isActive ? 'deactivated' : 'activated'}`);
          this.loadBranches();
        },
        error: err => this.notify.apiError(err, 'Error updating branch')
      });
  }

  deleteBranch(branch: Branch): void {
    if (this.isSaving || this.busyId !== null) return;
    if (!confirm(`Are you sure you want to delete ${branch.name} (${branch.code})?`)) return;

    this.busyId = branch.id;

    this.branchesService.deleteBranch(branch.id)
      .pipe(finalize(() => {
        this.busyId = null;
        this.cdr.detectChanges();
      }))
      .subscribe({
        next: () => {
          this.notify.success('Branch deleted successfully');
          if (this.editId === branch.id) this.resetForm();
          this.loadBranches();
        },
        error: err => this.notify.apiError(err, 'Error deleting branch')
      });
  }

  cancelEdit(): void {
    if (this.isSaving) return;
    this.resetForm();
  }

  resetForm(): void {
    this.name = '';
    this.code = '';
    this.address = '';
    this.editId = null;
  }
}
