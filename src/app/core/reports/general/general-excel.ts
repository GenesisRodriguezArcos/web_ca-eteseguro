import { Injectable, inject } from '@angular/core';

import { ReportSheet, ReportExcelService } from '../template/report-excel';
import { GeneralReport, getPercentage } from './general-report';

@Injectable({ providedIn: 'root' })
export class GeneralExcelService {
  private readonly excel = inject(ReportExcelService);

  /** Resumen (membrete) + Panorama (tarjetas) + Hallazgos + una hoja por módulo. */
  generateExcel(r: GeneralReport): Promise<void> {
    const sheets: ReportSheet[] = [
      {
        name: 'Panorama',
        columns: ['Indicador clave', 'Valor', 'Referencia'],
        widths: [32, 12, 30],
        rows: r.cards.map((t) => [t.label, t.value, t.note])
      },
      {
        name: 'Hallazgos',
        columns: ['N.°', 'Hallazgo'],
        widths: [6, 110],
        rows: r.findings.map((h, i) => [i + 1, h])
      },
      ...r.sections.map((s) => ({
        name: s.title.slice(0, 31),
        columns: ['Indicador', 'Cantidad', '% del total', 'Observación'],
        widths: [44, 12, 14, 44],
        rows: s.rows.map((f) => [
          f.indicator,
          f.total,
          getPercentage(f.total, f.base),
          f.remark ?? ''
        ])
      }))
    ];
    return this.excel.downloadWorkbook(
      'Reporte General de PRS',
      [{ label: 'Alcance', value: r.scope }],
      sheets,
      'Reporte_General_PRS'
    );
  }
}
