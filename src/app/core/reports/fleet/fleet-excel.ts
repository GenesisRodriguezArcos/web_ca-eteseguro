import { Injectable, inject } from '@angular/core';

import { MaintenanceOrderDetail } from '../../models/maintenance-order';
import { ReportExcelService } from '../template/report-excel';
import {
  FLEET_REPORT,
  buildFleetOrderDischargeRows,
  buildFleetOrderGeneralRows,
  buildFleetOrderWorkshopRows,
  getFleetOrderCode,
  getFleetOrderFilters,
  buildFleetReport
} from './fleet-report';

@Injectable({ providedIn: 'root' })
export class FleetExcelService {
  private readonly excel = inject(ReportExcelService);

  generateExcel(...args: Parameters<typeof buildFleetReport>): Promise<void> {
    return this.excel.generate(buildFleetReport(...args));
  }

  generateDetailExcel(order: MaintenanceOrderDetail): Promise<void> {
    const columns = FLEET_REPORT.DETAIL_COLUMNS.map((c) => c.title);
    return this.excel.downloadWorkbook(
      FLEET_REPORT.TITLE_DETAIL,
      getFleetOrderFilters(order),
      [
        {
          name: 'Datos Generales',
          columns: columns,
          rows: buildFleetOrderGeneralRows(order),
          widths: [32, 70]
        },
        {
          name: 'Taller y Diagnóstico',
          columns: columns,
          rows: buildFleetOrderWorkshopRows(order),
          widths: [32, 70]
        },
        {
          name: 'Alta Técnica',
          columns: columns,
          rows: buildFleetOrderDischargeRows(order),
          widths: [32, 70]
        }
      ],
      FLEET_REPORT.DOCUMENT_DETAIL,
      getFleetOrderCode(order)
    );
  }
}
