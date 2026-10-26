import { HttpClient } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';

export const BRANCH_NAME_MAX = 100;
export const BRANCH_CODE_MAX = 10;
export const BRANCH_ADDRESS_MAX = 500;

/** The API's ?branchId= for records without a branch. */
export const NO_BRANCH = 0;

/** Values of a branch filter <select>: every branch, no branch, or a branch id as text. */
export const ALL_BRANCHES = 'all';
export const NO_BRANCH_FILTER = 'none';

/** The ?branchId= for a branch filter value: null for all branches. */
export function branchFilterId(value: string): number | null {
  if (value === ALL_BRANCHES) return null;
  if (value === NO_BRANCH_FILTER) return NO_BRANCH;
  const id = Number(value);
  return Number.isInteger(id) ? id : null;
}

/** Whether a record's branch matches a branch filter value. */
export function matchesBranchFilter(value: string, branchId: number | null | undefined): boolean {
  if (value === ALL_BRANCHES) return true;
  if (value === NO_BRANCH_FILTER) return branchId == null;
  return String(branchId) === value;
}

export interface Branch {
  id: number;
  name: string;
  /** Upper-case letters and digits, e.g. HQ, GIZA. */
  code: string;
  address: string | null;
  isActive: boolean;
  createdAt: string;
  devicesCount: number;
  employeesCount: number;
}

export interface SaveBranch {
  name: string;
  code: string;
  address: string | null;
  /** On update, null keeps the current state. */
  isActive: boolean | null;
}

/** Same rule as the API: trimmed and upper-cased. */
export function normalizeBranchCode(code: string | null | undefined): string {
  return (code ?? '').trim().toUpperCase();
}

/** Same rule as the API. Returns '' when valid (or still empty). */
export function branchCodeError(code: string | null | undefined): string {
  const value = normalizeBranchCode(code);
  if (!value) return '';
  if (value.length > BRANCH_CODE_MAX) return `At most ${BRANCH_CODE_MAX} characters.`;
  return /^[A-Z0-9]+$/.test(value) ? '' : 'Letters and digits only, e.g. HQ or GIZA.';
}

/** Dropdown text: "Giza (GIZA)". */
export function branchLabel(branch: Pick<Branch, 'name' | 'code'>): string {
  return `${branch.name} (${branch.code})`;
}

/**
 * Branches a form can offer: the active ones, plus the record's current branch even when it is
 * now inactive (the API lets a record keep it).
 */
export function selectableBranches(branches: Branch[], currentId: number | null | undefined): Branch[] {
  return branches.filter(b => b.isActive || b.id === currentId);
}

@Injectable({ providedIn: 'root' })
export class BranchesService {
  private readonly api = environment.apiUrl;

  constructor(private readonly http: HttpClient) {}

  getBranches(): Observable<Branch[]> {
    return this.http.get<Branch[]>(`${this.api}/Branches`);
  }

  createBranch(data: SaveBranch): Observable<Branch> {
    return this.http.post<Branch>(`${this.api}/Branches`, data);
  }

  updateBranch(id: number, data: SaveBranch): Observable<unknown> {
    return this.http.put(`${this.api}/Branches/${id}`, data);
  }

  deleteBranch(id: number): Observable<unknown> {
    return this.http.delete(`${this.api}/Branches/${id}`);
  }
}
