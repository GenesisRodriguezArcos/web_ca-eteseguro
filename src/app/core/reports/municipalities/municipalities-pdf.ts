import { Injectable, inject } from '@angular/core';

import { ReportPdfService } from '../template/report-pdf';
import {
  EntityReportRow,
  MunicipalityReportRow,
  MunicipalityReportFilters,
  buildMunicipalityRecordReport,
  buildMunicipalityRegistryReport
} from './municipalities-report';

@Injectable({ providedIn: 'root' })
export class MunicipalitiesPdfService {
  private readonly pdf = inject(ReportPdfService);

  generateRegistry(
    rows: MunicipalityReportRow[],
    filters: MunicipalityReportFilters
  ): Promise<void> {
    return this.pdf.generate(buildMunicipalityRegistryReport(rows, filters));
  }

  generateRecord(m: MunicipalityReportRow, entities: EntityReportRow[]): Promise<void> {
    return this.pdf.generate(buildMunicipalityRecordReport(m, entities));
  }
}
