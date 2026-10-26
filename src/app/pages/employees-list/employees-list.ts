import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { AuthService } from '../../services/auth.service';
import { NotificationService } from '../../core/notification.service';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { finalize } from 'rxjs';
import { EmployeeRow, EmployeesService } from '../../services/employees.service';
import { ALL_BRANCHES, Branch, BranchesService, NO_BRANCH_FILTER, matchesBranchFilter } from '../../services/branches.service';

@Component({
  selector: 'app-employees-list',
  standalone: true,
  imports: [CommonModule, RouterLink, FormsModule],
  templateUrl: './employees-list.html',
  styleUrls: ['./employees-list.scss']
})
export class EmployeesList implements OnInit {
  protected readonly auth = inject(AuthService);
  private readonly notify = inject(NotificationService);

  private readonly branchesService = inject(BranchesService);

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
}