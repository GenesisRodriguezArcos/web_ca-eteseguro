import { Injectable, inject } from '@angular/core';

import { ReportExcelService } from '../template/report-excel';
import { buildEntitiesReport } from './entity-report';

@Injectable({ providedIn: 'root' })
export class EntityExcelService {
  private readonly excel = inject(ReportExcelService);

  generateExcel(...args: Parameters<typeof buildEntitiesReport>): Promise<void> {
    return this.excel.generate(buildEntitiesReport(...args));
  }
}
