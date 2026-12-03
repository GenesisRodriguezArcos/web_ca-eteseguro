import { Injectable, inject } from '@angular/core';

import { ReportExcelService } from '../template/report-excel';
import { buildResourcesReport } from './resource-report';

@Injectable({ providedIn: 'root' })
export class ResourceExcelService {
  private readonly excel = inject(ReportExcelService);

  generateExcel(...args: Parameters<typeof buildResourcesReport>): Promise<void> {
    return this.excel.generate(buildResourcesReport(...args));
  }
}
