import { HttpTestingController } from '@angular/common/http/testing';
import { environment } from '../../environments/environment';

export const BRANCHES_URL = `${environment.apiUrl}/Branches`;

/** Answers the Branches dropdown requests a page makes on load (with `branches`, empty by default). */
export function flushBranches(http: HttpTestingController, branches: unknown[] = []): void {
  http.match(BRANCHES_URL).forEach(req => req.flush(branches));
}
