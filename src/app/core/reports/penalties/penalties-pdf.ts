import { Injectable, inject } from '@angular/core';

import { ReportPdfService } from '../template/report-pdf';
import { buildAuditReport, buildPenalizedReport } from './penalties-report';

@Injectable({ providedIn: 'root' })
export class PenaltiesPdfService {
  private readonly pdf = inject(ReportPdfService);

  generatePenalized(...args: Parameters<typeof buildPenalizedReport>): Promise<void> {
    return this.pdf.generate(buildPenalizedReport(...args));
  }

  generateAudit(...args: Parameters<typeof buildAuditReport>): Promise<void> {
    return this.pdf.generate(buildAuditReport(...args));
  }
}
