import { Injectable, inject } from '@angular/core';

import { IncidentWithEntities } from '../../models/incident';
import { ReportExcelService } from '../template/report-excel';
import {
  INCIDENT_REPORT,
  IncidentListFilterOptions,
  buildIncidentBinnacleRows,
  buildIncidentDetailRows,
  buildIncidentListReport,
  getIncidentCode,
  getIncidentFilters
} from './incident-report';

@Injectable({ providedIn: 'root' })
export class IncidentExcelService {
  private readonly excel = inject(ReportExcelService);

  /**
   * Generates a multi-sheet Excel workbook for a single incident (Detalle + Bitácora + Resumen).
   */
  generateIncidentExcel(
    incident: IncidentWithEntities,
    entityMap?: Map<string, string>
  ): Promise<void> {
    return this.excel.downloadWorkbook(
      INCIDENT_REPORT.TITLE_DETAIL,
      getIncidentFilters(incident),
      [
        {
          name: 'Detalle',
          columns: INCIDENT_REPORT.DETAIL_COLUMNS.map((c) => c.title),
          rows: buildIncidentDetailRows(incident, entityMap),
          widths: [28, 70]
        },
        {
          name: 'Bitácora',
          columns: INCIDENT_REPORT.BINNACLE_COLUMNS.map((c) => c.title),
          rows: buildIncidentBinnacleRows(incident),
          widths: [18, 26, 14, 80]
        }
      ],
      INCIDENT_REPORT.DOCUMENT_DETAIL,
      getIncidentCode(incident)
    );
  }

  /**
   * Generates an Excel workbook for the filtered list of incidents.
   */
  generateIncidentListExcel(
    incidents: IncidentWithEntities[],
    filters: IncidentListFilterOptions = {},
    entityMap?: Map<string, string>
  ): Promise<void> {
    return this.excel.generate(buildIncidentListReport(incidents, filters, entityMap));
  }
}
