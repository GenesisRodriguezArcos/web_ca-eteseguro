import { Injectable, inject } from '@angular/core';

import { ReportPdfService } from '../template/report-pdf';
import { buildEntitiesReport } from './entity-report';

@Injectable({ providedIn: 'root' })
export class EntityPdfService {
  private readonly pdf = inject(ReportPdfService);

  generatePdf(...args: Parameters<typeof buildEntitiesReport>): Promise<void> {
    return this.pdf.generate(buildEntitiesReport(...args));
  }
}
