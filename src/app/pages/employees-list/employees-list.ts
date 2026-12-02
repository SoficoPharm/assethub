import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { AuthService } from '../../services/auth.service';
import { NotificationService } from '../../core/notification.service';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { finalize } from 'rxjs';
import { EmployeeRow, EmployeesService } from '../../services/employees.service';
import { ALL_BRANCHES, Branch, BranchesService, NO_BRANCH_FILTER, matchesBranchFilter } from '../../services/branches.service';
import { ExcelColumn, ExcelExportService, exportFileName, exportedMessage } from '../../core/excel-export.service';
import { ExportMenu } from '../../shared/export-menu/export-menu';

/**
 * Columns of the Employees export. GET /api/Users doesn't return a creation date, so Created At
 * is not exported.
 */
export const EMPLOYEE_EXPORT_COLUMNS: ExcelColumn<EmployeeRow>[] = [
  { header: 'Full Name', value: e => e.name, width: 28 },
  { header: 'Employee ID', value: e => e.employeeId, width: 14 },
  { header: 'User Domain', value: e => e.userDomain, width: 22 },
  { header: 'Email', value: e => e.email, width: 30 },
  { header: 'Branch', value: e => e.branchName, width: 18 },
  { header: 'Department', value: e => e.department, width: 20 },
  { header: 'Job Title', value: e => e.title ?? e.jobTitle, width: 24 },
  { header: 'Devices', value: e => e.devices, width: 9, type: 'number' },
  { header: 'Status', value: e => (e.isActive ? 'Active' : 'Inactive'), width: 10 }
];

@Component({
  selector: 'app-employees-list',
  standalone: true,
  imports: [CommonModule, RouterLink, FormsModule, ExportMenu],
  templateUrl: './employees-list.html',
  styleUrls: ['./employees-list.scss']
})
export class EmployeesList implements OnInit {
  protected readonly auth = inject(AuthService);
  private readonly notify = inject(NotificationService);

  private readonly branchesService = inject(BranchesService);
  private readonly excel = inject(ExcelExportService);

  readonly allBranches = ALL_BRANCHES;
  readonly noBranch = NO_BRANCH_FILTER;

  searchText = '';
  /** ALL_BRANCHES, NO_BRANCH_FILTER or a branch id (as text, for the select). */
  selectedBranch = ALL_BRANCHES;
  branches: Branch[] = [];
  /** Inactive employees are hidden unless this is ticked. */
  showInactive = false;
  togglingId: number | null = null;
  users: EmployeeRow[] = [];

  /** Ids of the checked rows (for Export selected). */
  selectedIds = new Set<number>();

  /** True while an Excel file is being built. */
  exporting = false;

  loading = false;
  errorMessage = '';

  constructor(
    private readonly employeesService: EmployeesService,
    private readonly cdr: ChangeDetectorRef
  ) {}

  ngOnInit(): void {
    this.loadUsers();
    this.branchesService.getBranches().subscribe({
      next: branches => {
        this.branches = branches ?? [];
        this.cdr.detectChanges();
      },
      // Not blocking: the list works without the branch filter options.
      error: err => console.error('Branches error:', err)
    });
  }

  loadUsers(): void {
    this.loading = true;
    this.errorMessage = '';

    this.employeesService.getEmployees()
      .pipe(
        finalize(() => {
          this.loading = false;
          this.cdr.detectChanges();
        })
      )
      .subscribe({
        next: (res) => {
          this.users = res ?? [];
          this.selectedIds.clear();
          this.cdr.detectChanges();
        },
        error: (err) => {
          console.error('Employees error:', err);
          this.errorMessage = `Failed to load employees. Status: ${err.status || 'error'}`;
        }
      });
  }

  openImage(url?: string): void {
    if (!url) return;
    window.open(url, '_blank');
  }

  toggleActive(user: EmployeeRow): void {
    if (this.togglingId !== null) return;

    const action = user.isActive ? 'Deactivate' : 'Activate';
    if (!confirm(`${action} ${user.name}?`)) return;

    this.togglingId = user.id;

    this.employeesService.toggleActive(user.id)
      .pipe(finalize(() => {
        this.togglingId = null;
        this.cdr.detectChanges();
      }))
      .subscribe({
        next: res => {
          user.isActive = res.isActive;
          // A deactivated employee drops out of the list unless "Show inactive" is ticked.
          this.pruneSelection();
          this.notify.success(`${user.name} ${res.isActive ? 'activated' : 'deactivated'}`);
        },
        error: err => this.notify.apiError(err, `Failed to ${action.toLowerCase()} employee.`)
      });
  }

  get filteredUsers(): EmployeeRow[] {
    const search = this.searchText.trim().toLowerCase();

    return this.users.filter(user => {
      if (!this.showInactive && !user.isActive) return false;

      if (!matchesBranchFilter(this.selectedBranch, user.branchId)) return false;

      const name = user.name ?? '';
      const email = user.email ?? '';
      const employeeId = user.employeeId ?? '';
      const userDomain = user.userDomain ?? '';
      const department = user.department ?? '';
      const title = user.title ?? '';
      const branch = `${user.branchName ?? ''} ${user.branchCode ?? ''}`;

      return (
        !search ||
        branch.toLowerCase().includes(search) ||
        name.toLowerCase().includes(search) ||
        email.toLowerCase().includes(search) ||
        employeeId.toLowerCase().includes(search) ||
        userDomain.toLowerCase().includes(search) ||
        department.toLowerCase().includes(search) ||
        title.toLowerCase().includes(search)
      );
    });
  }

  clearFilters(): void {
    this.searchText = '';
    this.selectedBranch = ALL_BRANCHES;
    this.showInactive = false;
    this.onFiltersChanged();
  }

  /** After any filter change, rows the filters now hide are unchecked (same as the Devices list). */
  onFiltersChanged(): void {
    this.pruneSelection();
  }

  private pruneSelection(): void {
    if (this.selectedIds.size === 0) return;

    const visible = new Set(this.filteredUsers.map(u => u.id));
    for (const id of [...this.selectedIds]) {
      if (!visible.has(id)) this.selectedIds.delete(id);
    }
  }

  // ---- Selection and export (every role: export is read-only) ----

  isSelected(user: EmployeeRow): boolean {
    return this.selectedIds.has(user.id);
  }

  toggleSelected(user: EmployeeRow): void {
    if (this.selectedIds.has(user.id)) this.selectedIds.delete(user.id);
    else this.selectedIds.add(user.id);
  }

  /** The checked employees that the current filters still show. */
  get selectedUsers(): EmployeeRow[] {
    return this.filteredUsers.filter(u => this.selectedIds.has(u.id));
  }

  /** "Select all" covers every employee the filters show. */
  get allSelected(): boolean {
    const visible = this.filteredUsers;
    return visible.length > 0 && visible.every(u => this.selectedIds.has(u.id));
  }

  get someSelected(): boolean {
    return this.selectedUsers.length > 0 && !this.allSelected;
  }

  toggleSelectAll(): void {
    const visible = this.filteredUsers;
    if (this.allSelected) visible.forEach(u => this.selectedIds.delete(u.id));
    else visible.forEach(u => this.selectedIds.add(u.id));
  }

  /** Unchecks every row; the filters stay as they are. */
  clearSelection(): void {
    this.selectedIds.clear();
  }

  /** Builds the .xlsx of the checked rows, or of every row the filters show. */
  async exportEmployees(mode: 'selected' | 'all'): Promise<void> {
    const rows = mode === 'selected' ? this.selectedUsers : this.filteredUsers;
    if (!rows.length || this.exporting) return;

    this.exporting = true;
    this.cdr.detectChanges();

    try {
      await this.excel.export(exportFileName('Employees'), 'Employees', EMPLOYEE_EXPORT_COLUMNS, rows);
      this.notify.success(exportedMessage(rows.length, 'employee'));
    } catch (err) {
      console.error('Export error:', err);
      this.notify.error('Failed to export to Excel.');
    } finally {
      this.exporting = false;
      this.cdr.detectChanges();
    }
  }
}