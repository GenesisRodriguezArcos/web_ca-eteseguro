import { Injectable, inject } from '@angular/core';

import { ReportPdfService } from '../template/report-pdf';
import { REPORT_CONSTANTS } from '../template/report-constants';
import { GeneralReport, getPercentage } from './general-report';

/** Tono de cada tarjeta del resumen, en el orden en que llegan. */
const TONES: [number, number, number][] = [
  REPORT_CONSTANTS.HEADER_RGB,
  [21, 128, 61],
  [180, 83, 9],
  [185, 28, 28]
];

@Injectable({ providedIn: 'root' })
export class GeneralPdfService {
  private readonly pdf = inject(ReportPdfService);

  /** 1. Resumen (tarjetas) · 2. Hallazgos (lectura en lenguaje llano) · 3+. Una sección por módulo. */
  async generatePdf(r: GeneralReport): Promise<void> {
    const pdf = await this.pdf.open('Reporte General de PRS', [
      { label: 'Alcance', value: r.scope }
    ]);
    this.pdf.drawSection(pdf, 'Resumen');
    this.pdf.drawCards(
      pdf,
      r.cards.map((t, i) => ({
        label: t.label,
        value: t.value,
        note: t.note,
        color: TONES[i % TONES.length]
      }))
    );
    this.pdf.drawSection(pdf, 'Hallazgos');
    this.pdf.drawParagraphs(pdf, r.findings, true);
    for (const s of r.sections) {
      this.pdf.drawSection(pdf, s.title);
      this.pdf.drawParagraphs(pdf, [s.description]);
      this.pdf.drawTable(pdf, {
        columns: [
          { title: 'Indicador' },
          { title: 'Cantidad', width: 20 },
          { title: '% del total', width: 22 },
          { title: 'Observación', width: 58 }
        ],
        rows: s.rows.map((f) => [f.indicator, f.total, getPercentage(f.total, f.base), f.remark])
      });
    }
    this.pdf.drawClosing(pdf, `Fin del reporte · ${r.sections.length} módulos`);
    await this.pdf.close(pdf, 'Reporte_General_PRS');
  }
}
