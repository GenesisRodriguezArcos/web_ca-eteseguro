import { Injectable, inject } from '@angular/core';

import { ReportExcelService } from '../template/report-excel';
import {
  EntityReportRow,
  MunicipalityReportRow,
  MunicipalityReportFilters,
  buildEntitiesSheet,
  buildMunicipalityRecordReport,
  buildMunicipalityRegistryReport
} from './municipalities-report';

@Injectable({ providedIn: 'root' })
export class MunicipalitiesExcelService {
  private readonly excel = inject(ReportExcelService);

  generateRegistry(
    rows: MunicipalityReportRow[],
    filters: MunicipalityReportFilters,
    entities: EntityReportRow[]
  ): Promise<void> {
    return this.excel.generate(buildMunicipalityRegistryReport(rows, filters), [
      buildEntitiesSheet(entities)
    ]);
  }

  generateRecord(m: MunicipalityReportRow, entities: EntityReportRow[]): Promise<void> {
    return this.excel.generate(buildMunicipalityRecordReport(m, entities));
  }
}
