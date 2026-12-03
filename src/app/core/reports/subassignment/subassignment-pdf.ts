import { Injectable, inject } from '@angular/core';

import { ReportPdfService } from '../template/report-pdf';
import { buildSubassignmentsReport } from './subassignment-report';

@Injectable({ providedIn: 'root' })
export class SubassignmentPdfService {
  private readonly pdf = inject(ReportPdfService);

  generatePdf(...args: Parameters<typeof buildSubassignmentsReport>): Promise<void> {
    return this.pdf.generate(buildSubassignmentsReport(...args));
  }
}
