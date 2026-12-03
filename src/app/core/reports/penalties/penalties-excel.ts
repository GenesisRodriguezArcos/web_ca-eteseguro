import { Injectable, inject } from '@angular/core';

import { ReportExcelService } from '../template/report-excel';
import { buildAuditReport, buildPenalizedReport } from './penalties-report';

@Injectable({ providedIn: 'root' })
export class PenaltiesExcelService {
  private readonly excel = inject(ReportExcelService);

  generatePenalized(...args: Parameters<typeof buildPenalizedReport>): Promise<void> {
    return this.excel.generate(buildPenalizedReport(...args));
  }

  generateAudit(...args: Parameters<typeof buildAuditReport>): Promise<void> {
    return this.excel.generate(buildAuditReport(...args));
  }
}
