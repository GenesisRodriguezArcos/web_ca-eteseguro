import { Injectable, inject } from '@angular/core';

import { ReportExcelService } from '../template/report-excel';
import { buildSubassignmentsReport } from './subassignment-report';

@Injectable({ providedIn: 'root' })
export class SubassignmentExcelService {
  private readonly excel = inject(ReportExcelService);

  generateExcel(...args: Parameters<typeof buildSubassignmentsReport>): Promise<void> {
    return this.excel.generate(buildSubassignmentsReport(...args));
  }
}
