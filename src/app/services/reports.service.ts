import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';

export interface ReportChartItem {
  name: string;
  value: number;
}

export interface AvailabilityStatus {
  totalDevices: number;
  assigned: number;
  available: number;
  maintenance: number;
  inactiveLost: number;
}

/** Windows 10 / 11 machines of one branch (not limited by the date range). */
export interface WindowsBranchRow {
  /** null for devices without a branch, and for the totals row. */
  branchId: number | null;
  branchName: string;
  branchCode: string | null;
  windows10: number;
  /** Windows 10 machines the last scan found ready for Windows 11. */
  windows10Ready: number;
  windows11: number;
}

export interface ReportsResponse {
  devicesPerType: ReportChartItem[];
  devicesPerDepartment: ReportChartItem[];
  availabilityStatus: AvailabilityStatus;
  windowsPerBranch: WindowsBranchRow[];
  windowsTotals: WindowsBranchRow;
}

@Injectable({ providedIn: 'root' })
export class ReportsService {
  private readonly api = environment.apiUrl;

  constructor(private readonly http: HttpClient) {}

  /** branchId: null for all branches, NO_BRANCH (0) for devices without one. */
  getReports(range = 'This Year', branchId: number | null = null): Observable<ReportsResponse> {
    let params = new HttpParams().set('range', range);
    if (branchId !== null) params = params.set('branchId', branchId);

    return this.http.get<ReportsResponse>(`${this.api}/Reports`, { params });
  }
}