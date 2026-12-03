import { Injectable, inject } from '@angular/core';

import { MaintenanceOrderDetail } from '../../models/maintenance-order';
import { REPORT_CONSTANTS } from '../template/report-constants';
import { getStatusTone } from '../template/report-style';
import { ReportPdfService } from '../template/report-pdf';
import {
  FLEET_REPORT,
  buildFleetOrderDischargeRows,
  buildFleetOrderGeneralRows,
  buildFleetOrderWorkshopRows,
  formatMaintenanceType,
  formatOrderPriority,
  formatOrderStatus,
  getFleetOrderCode,
  getFleetOrderFilters,
  buildFleetReport
} from './fleet-report';

@Injectable({ providedIn: 'root' })
export class FleetPdfService {
  private readonly pdf = inject(ReportPdfService);

  generatePdf(...args: Parameters<typeof buildFleetReport>): Promise<void> {
    return this.pdf.generate(buildFleetReport(...args));
  }

  async generateDetailPdf(order: MaintenanceOrderDetail): Promise<void> {
    const doc = await this.pdf.open(
      FLEET_REPORT.TITLE_DETAIL,
      getFleetOrderFilters(order),
      'portrait'
    );

    const statusLabel = formatOrderStatus(order.orderStatus);
    const priorityLabel = formatOrderPriority(order.priority);
    const typeLabel = formatMaintenanceType(order.maintenanceType);

    this.pdf.drawSection(doc, 'Resumen');
    this.pdf.drawCards(doc, [
      { label: 'Estado actual', value: statusLabel, color: getStatusTone(statusLabel).text },
      { label: 'Prioridad', value: priorityLabel, color: getStatusTone(priorityLabel).text },
      {
        label: 'Placa Vehículo',
        value: order.resourcePlate || '—',
        color: REPORT_CONSTANTS.HEADER_RGB
      },
      { label: 'Tipo Mantenimiento', value: typeLabel, color: REPORT_CONSTANTS.HEADER_RGB }
    ]);

    this.pdf.drawSection(doc, 'Datos generales de la orden');
    this.pdf.drawTable(doc, {
      columns: FLEET_REPORT.DETAIL_COLUMNS,
      rows: buildFleetOrderGeneralRows(order)
    });

    this.pdf.drawSection(doc, 'Taller mecánico y diagnóstico');
    this.pdf.drawTable(doc, {
      columns: FLEET_REPORT.DETAIL_COLUMNS,
      rows: buildFleetOrderWorkshopRows(order)
    });

    this.pdf.drawSection(doc, 'Acta de alta técnica y conformidad');
    this.pdf.drawTable(doc, {
      columns: FLEET_REPORT.DETAIL_COLUMNS,
      rows: buildFleetOrderDischargeRows(order)
    });

    this.pdf.drawClosing(doc, 'Fin del reporte de orden de mantenimiento');
    await this.pdf.close(doc, FLEET_REPORT.DOCUMENT_DETAIL, getFleetOrderCode(order));
  }
}
