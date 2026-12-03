import { Injectable, inject } from '@angular/core';

import { ReportPdfService } from '../template/report-pdf';
import { buildResourcesReport } from './resource-report';

@Injectable({ providedIn: 'root' })
export class ResourcePdfService {
  private readonly pdf = inject(ReportPdfService);

  generatePdf(...args: Parameters<typeof buildResourcesReport>): Promise<void> {
    return this.pdf.generate(buildResourcesReport(...args));
  }
}
