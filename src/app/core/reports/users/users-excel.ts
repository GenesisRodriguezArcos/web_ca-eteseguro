import { Injectable, inject } from '@angular/core';

import { ReportExcelService } from '../template/report-excel';
import { buildUsersReport } from './users-report';

@Injectable({ providedIn: 'root' })
export class UsersExcelService {
  private readonly excel = inject(ReportExcelService);

  generateExcel(...args: Parameters<typeof buildUsersReport>): Promise<void> {
    return this.excel.generate(buildUsersReport(...args));
  }
}
