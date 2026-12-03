import { Injectable, inject } from '@angular/core';

import { IncidentWithEntities } from '../../models/incident';
import { ReportPdfService } from '../template/report-pdf';
import { REPORT_CONSTANTS } from '../template/report-constants';
import { getStatusTone } from '../template/report-style';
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
export class IncidentPdfService {
  private readonly pdf = inject(ReportPdfService);

  /**
   * Generates a detailed PDF report for a single incident (A4 portrait).
   */
  async generateIncidentPdf(
    incident: IncidentWithEntities,
    entityMap?: Map<string, string>
  ): Promise<void> {
    const doc = await this.pdf.open(
      INCIDENT_REPORT.TITLE_DETAIL,
      getIncidentFilters(incident),
      'portrait'
    );

    this.pdf.drawSection(doc, 'Resumen');
    this.pdf.drawCards(doc, [
      {
        label: 'Estado actual',
        value: (incident.currentStatus || '—').replace(/_/g, ' '),
        color: getStatusTone(incident.currentStatus).text
      },
      {
        label: 'Gravedad',
        value: incident.severity || '—',
        color: getStatusTone(incident.severity).text
      },
      {
        label: 'Tipo de emergencia',
        value: (incident.emergencyType || '—').replace(/_/g, ' '),
        color: REPORT_CONSTANTS.HEADER_RGB
      },
      {
        label: 'Eventos en bitácora',
        value: incident.logEvents?.length ?? 0,
        color: REPORT_CONSTANTS.HEADER_RGB
      }
    ]);

    this.pdf.drawSection(doc, 'Detalles generales');
    this.pdf.drawTable(doc, {
      columns: INCIDENT_REPORT.DETAIL_COLUMNS,
      rows: buildIncidentDetailRows(incident, entityMap)
    });

    this.pdf.drawSection(doc, 'Historial de bitácora');
    this.pdf.drawTable(doc, {
      columns: INCIDENT_REPORT.BINNACLE_COLUMNS,
      rows: buildIncidentBinnacleRows(incident)
    });

    this.pdf.drawClosing(doc, 'Fin del reporte de incidente');
    await this.pdf.close(doc, INCIDENT_REPORT.DOCUMENT_DETAIL, getIncidentCode(incident));
  }

  /**
   * Generates a landscape PDF list for multiple filtered incidents.
   */
  async generateIncidentListPdf(
    incidents: IncidentWithEntities[],
    filters: IncidentListFilterOptions = {},
    entityMap?: Map<string, string>
  ): Promise<void> {
    await this.pdf.generate(buildIncidentListReport(incidents, filters, entityMap));
  }
}
