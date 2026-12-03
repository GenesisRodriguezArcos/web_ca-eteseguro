import { Injectable, inject } from '@angular/core';

import { ReportPdfService } from '../template/report-pdf';
import { buildUsersReport } from './users-report';

@Injectable({ providedIn: 'root' })
export class UsersPdfService {
  private readonly pdf = inject(ReportPdfService);

  generatePdf(...args: Parameters<typeof buildUsersReport>): Promise<void> {
    return this.pdf.generate(buildUsersReport(...args));
  }
}
