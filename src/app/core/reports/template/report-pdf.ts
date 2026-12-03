import { Injectable, inject } from '@angular/core';
import type { jsPDF } from 'jspdf';
import type { CellHookData, UserOptions } from 'jspdf-autotable';

import { ReportBrandingService } from './report-branding';
import { REPORT_CONSTANTS } from './report-constants';
import { getReportCode, getIsoDateTime, getReportFileName } from './report-format';
import { Tone, getDistribution, getStatusTone } from './report-style';
import { MIME, download } from './download-util';
import { ReportFilter, Letterhead, ReportTable } from './report';

export const MARGIN_MM = 14;
const CONTINUED_HEADER_HEIGHT_MM = 14;
type AutoTable = (doc: jsPDF, options: UserOptions) => void;
type Rgb = [number, number, number];

/** Documento abierto con membrete: `y` es donde empieza el cuerpo. */
export interface PdfDocument {
  doc: jsPDF;
  autoTable: AutoTable;
  y: number;
  title: string;
  institution: string;
  code: string;
  issuedAt: string;
  /** Contador para numerar las secciones (1. Resumen, 2. Detalle...). */
  sections: number;
}

/** Tarjeta de indicador (total, conteo por estado...). `nota` = texto pequeño bajo la etiqueta. */
export interface PdfCard {
  label: string;
  value: string | number;
  color: Rgb;
  note?: string;
}

/**
 * Único adaptador PDF del proyecto (jsPDF + autotable, lazy import). Formato de documento oficial igual
 * en todos los módulos: membrete institucional, código de reporte, ficha de emisión, secciones numeradas y pie.
 */
@Injectable({ providedIn: 'root' })
export class ReportPdfService {
  private readonly branding = inject(ReportBrandingService);

  /** Reporte tabular estándar: 1. Resumen (tarjetas) y 2. Detalle (tabla numerada). */
  async generate(report: ReportTable): Promise<void> {
    const pdf = await this.open(report.title, report.filters ?? [], report.orientation);
    const total = report.rows.length;
    const cards: PdfCard[] = [
      {
        label: 'Total de registros',
        value: total,
        color: REPORT_CONSTANTS.HEADER_RGB,
        note: 'Según los criterios de consulta'
      }
    ];
    const statusColumn = report.columns.findIndex((c) => c.isStatus);
    if (statusColumn >= 0) {
      getDistribution(report.rows, statusColumn)
        .slice(0, 3)
        .forEach(([value, n]) =>
          cards.push({
            label: value,
            value: n,
            color: getStatusTone(value).text,
            note: `${Math.round((n / total) * 100)} % del total`
          })
        );
    }
    this.drawSection(pdf, 'Resumen');
    this.drawCards(pdf, cards);
    this.drawSection(pdf, 'Detalle de registros');
    this.drawTable(pdf, {
      columns: [{ title: 'N.°', width: 11 }, ...report.columns],
      rows: report.rows.map((f, i) => [i + 1, ...f])
    });
    this.drawClosing(pdf, `Fin del reporte · ${total} ${total === 1 ? 'registro' : 'registros'}`);
    await this.close(pdf, report.documentName, report.placeholder);
  }

  /** Para reportes de varias secciones (p. ej. detalle de un incidente): membrete + cuerpo libre. */
  async open(
    title: string,
    filters: ReportFilter[] = [],
    orientation: 'portrait' | 'landscape' = 'portrait'
  ): Promise<PdfDocument> {
    const readyLetterhead = this.branding.getLetterhead();
    const { jsPDF } = await import('jspdf');
    const autoTable = (await import('jspdf-autotable')).default as unknown as AutoTable;
    const doc = new jsPDF({ orientation: orientation, unit: 'mm', format: 'a4' });
    const letterhead = await readyLetterhead;
    const now = new Date();
    const pdf: PdfDocument = {
      doc,
      autoTable,
      title: title,
      institution: letterhead.institution,
      code: getReportCode(now),
      issuedAt: getIsoDateTime(now),
      sections: 0,
      y: 0
    };
    doc.setProperties({
      title: title,
      subject: pdf.code,
      author: letterhead.generatedBy,
      creator: REPORT_CONSTANTS.PLATAFORMA
    });
    pdf.y = drawLetterhead(doc, letterhead, title, filters, pdf.code, pdf.issuedAt);
    return pdf;
  }

  /** Fila de hasta 4 tarjetas sobrias: filete de color arriba, cifra, etiqueta y nota. */
  drawCards(pdf: PdfDocument, items: PdfCard[]): void {
    const { doc } = pdf;
    const gap = 4,
      height = 20;
    const width = (doc.internal.pageSize.getWidth() - 2 * MARGIN_MM - gap * 3) / 4;
    items.slice(0, 4).forEach((t, i) => {
      const x = MARGIN_MM + i * (width + gap);
      doc
        .setFillColor(255, 255, 255)
        .setDrawColor(...REPORT_CONSTANTS.BORDE_RGB)
        .setLineWidth(0.25)
        .rect(x, pdf.y, width, height, 'FD');
      doc.setFillColor(...t.color).rect(x, pdf.y, width, 0.9, 'F');
      doc
        .setFont('helvetica', 'normal')
        .setFontSize(6.8)
        .setTextColor(...REPORT_CONSTANTS.TEXTO_SUAVE_RGB)
        .text(
          truncate(doc, t.label.replace(/_/g, ' ').toUpperCase(), width - 8),
          x + 4,
          pdf.y + 5.8
        );
      doc
        .setFont('helvetica', 'bold')
        .setFontSize(typeof t.value === 'number' ? 16 : 11)
        .setTextColor(...REPORT_CONSTANTS.TEXTO_RGB)
        .text(truncate(doc, String(t.value).replace(/_/g, ' '), width - 8), x + 4, pdf.y + 13);
      if (t.note) {
        doc
          .setFont('helvetica', 'normal')
          .setFontSize(6.5)
          .setTextColor(...t.color)
          .text(truncate(doc, t.note, width - 8), x + 4, pdf.y + 17.3);
      }
    });
    pdf.y += height + 9;
  }

  /** Texto corrido bajo una sección; con `vinetas` cada línea es un punto. Parte líneas y salta de página. */
  drawParagraphs(pdf: PdfDocument, lines: string[], hasBullets = false): void {
    const { doc } = pdf;
    const width = doc.internal.pageSize.getWidth() - 2 * MARGIN_MM - (hasBullets ? 5 : 0);
    const limit = doc.internal.pageSize.getHeight() - 22;
    doc
      .setFont('helvetica', 'normal')
      .setFontSize(hasBullets ? 8.6 : 7.8)
      .setTextColor(
        ...(hasBullets ? REPORT_CONSTANTS.TEXTO_RGB : REPORT_CONSTANTS.TEXTO_SUAVE_RGB)
      );
    for (const line of lines) {
      const parts: string[] = doc.splitTextToSize(line, width);
      if (pdf.y + parts.length * 4.2 > limit) {
        doc.addPage();
        pdf.y = CONTINUED_HEADER_HEIGHT_MM + 10;
      }
      if (hasBullets)
        doc
          .setFillColor(...REPORT_CONSTANTS.HEADER_RGB)
          .circle(MARGIN_MM + 1.2, pdf.y - 1.1, 0.8, 'F');
      doc.text(parts, MARGIN_MM + (hasBullets ? 5 : 0), pdf.y);
      pdf.y += parts.length * 4.2 + (hasBullets ? 1.6 : 0.8);
    }
    pdf.y += 3;
  }

  /** Título de sección numerado con filete; salta de página si no cabe con unas filas debajo. */
  drawSection(pdf: PdfDocument, text: string): void {
    const { doc } = pdf;
    if (pdf.y > doc.internal.pageSize.getHeight() - 45) {
      doc.addPage();
      pdf.y = CONTINUED_HEADER_HEIGHT_MM + 10;
    }
    pdf.sections++;
    const width = doc.internal.pageSize.getWidth();
    doc
      .setFont('helvetica', 'bold')
      .setFontSize(10.5)
      .setTextColor(...REPORT_CONSTANTS.HEADER_RGB)
      .text(`${pdf.sections}.`, MARGIN_MM, pdf.y);
    doc.setTextColor(...REPORT_CONSTANTS.TEXTO_RGB).text(text.toUpperCase(), MARGIN_MM + 6, pdf.y);
    doc
      .setDrawColor(...REPORT_CONSTANTS.BORDE_RGB)
      .setLineWidth(0.3)
      .line(MARGIN_MM, pdf.y + 2.2, width - MARGIN_MM, pdf.y + 2.2);
    doc.setFont('helvetica', 'normal');
    pdf.y += 7;
  }

  drawTable(pdf: PdfDocument, report: Pick<ReportTable, 'columns' | 'rows'>): void {
    const statuses = new Set(report.columns.flatMap((c, i) => (c.isStatus ? [i] : [])));
    // Columnas de estado: ancho mínimo para que la píldora quepa en una línea (no se parte ni entre páginas).
    pdf.doc.setFont('helvetica', 'bold').setFontSize(7);
    const pillWidth = (i: number) =>
      Math.max(
        report.columns[i].width ?? 0,
        ...report.rows.map((f) => pdf.doc.getTextWidth(String(f[i] ?? '')) + 12)
      );
    const pills = new Map([...statuses].map((i) => [i, pillWidth(i)]));
    // Si las píldoras empujan la tabla fuera de la página, se encogen en proporción las demás columnas fijas.
    const fixed = report.columns.reduce((t, c, i) => t + (statuses.has(i) ? 0 : (c.width ?? 0)), 0);
    const free =
      pdf.doc.internal.pageSize.getWidth() -
      2 * MARGIN_MM -
      [...pills.values()].reduce((a, b) => a + b, 0);
    const scale = fixed > free ? free / fixed : 1;
    const widths = Object.fromEntries(
      report.columns.map((c, i) => [
        i,
        statuses.has(i)
          ? { cellWidth: pills.get(i)!, halign: 'center' as const }
          : c.width
            ? { cellWidth: c.width * scale }
            : {}
      ])
    );
    const isNumbered = report.columns[0]?.title === 'N.°';
    if (isNumbered)
      Object.assign(widths[0], { halign: 'center', textColor: REPORT_CONSTANTS.TEXTO_SUAVE_RGB });
    const rows = report.rows.length
      ? report.rows.map((f) =>
          f.map((cell) => (cell === null || cell === undefined || cell === '' ? '—' : String(cell)))
        )
      : [
          [
            {
              content: 'Sin registros para los criterios de consulta',
              colSpan: report.columns.length,
              styles: {
                halign: 'center' as const,
                fontStyle: 'italic' as const,
                textColor: REPORT_CONSTANTS.TEXTO_SUAVE_RGB
              }
            }
          ]
        ];
    pdf.autoTable(pdf.doc, {
      startY: pdf.y,
      head: [report.columns.map((c) => c.title.toUpperCase())],
      body: rows,
      theme: 'plain',
      styles: {
        font: 'helvetica',
        fontSize: 7.8,
        cellPadding: { top: 2.4, bottom: 2.4, left: 2.6, right: 2.6 },
        overflow: 'linebreak',
        valign: 'middle',
        textColor: REPORT_CONSTANTS.TEXTO_RGB
      },
      headStyles: {
        fillColor: REPORT_CONSTANTS.HEADER_RGB,
        textColor: 255,
        fontStyle: 'bold',
        fontSize: 7,
        cellPadding: 2.8
      },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      columnStyles: widths,
      // Páginas siguientes: debajo de la cabecera continua (la cabecera de la tabla se repite) y sobre el pie.
      margin: {
        left: MARGIN_MM,
        right: MARGIN_MM,
        top: CONTINUED_HEADER_HEIGHT_MM + 6,
        bottom: 20
      },
      didParseCell: (d) => {
        if (d.section === 'body' && statuses.has(d.column.index) && d.cell.raw !== '—')
          d.cell.styles.fontStyle = 'bold';
      },
      didDrawCell: (d) => {
        if (d.section === 'body') {
          // Separador fino entre filas en vez de rejilla completa.
          d.doc
            .setDrawColor(...REPORT_CONSTANTS.BORDE_RGB)
            .setLineWidth(0.15)
            .line(
              d.cell.x,
              d.cell.y + d.cell.height,
              d.cell.x + d.cell.width,
              d.cell.y + d.cell.height
            );
          if (statuses.has(d.column.index)) drawStatusLabel(d);
        }
      }
    });
    // Filete de cierre de la tabla en el color institucional.
    const end = getFinalY(pdf.doc);
    pdf.doc
      .setDrawColor(...REPORT_CONSTANTS.HEADER_RGB)
      .setLineWidth(0.5)
      .line(MARGIN_MM, end, pdf.doc.internal.pageSize.getWidth() - MARGIN_MM, end);
    pdf.y = end + 9;
  }

  /** Nota centrada de fin de documento, con la leyenda de validez. */
  drawClosing(pdf: PdfDocument, text: string): void {
    const { doc } = pdf;
    if (pdf.y > doc.internal.pageSize.getHeight() - 32) {
      doc.addPage();
      pdf.y = CONTINUED_HEADER_HEIGHT_MM + 10;
    }
    const center = doc.internal.pageSize.getWidth() / 2;
    doc
      .setFont('helvetica', 'bold')
      .setFontSize(7.5)
      .setTextColor(...REPORT_CONSTANTS.TEXTO_SUAVE_RGB)
      .text(`— ${text} —`, center, pdf.y, { align: 'center' });
    doc
      .setFont('helvetica', 'normal')
      .setFontSize(6.8)
      .text(
        'Documento generado automáticamente. Refleja la información registrada en el sistema a la fecha de emisión.',
        center,
        pdf.y + 4.5,
        { align: 'center' }
      );
    pdf.y += 10;
  }

  /** Cabecera continua (páginas 2+), pie con código y paginación, y descarga con el nombre estándar. */
  close(pdf: PdfDocument, documentNumber: string, placeholder?: string): Promise<void> {
    const { doc } = pdf;
    const total = doc.getNumberOfPages();
    const width = doc.internal.pageSize.getWidth(),
      height = doc.internal.pageSize.getHeight();
    for (let p = 1; p <= total; p++) {
      doc.setPage(p);
      doc.setFillColor(...REPORT_CONSTANTS.HEADER_RGB).rect(0, 0, width, 2.5, 'F');
      if (p > 1) {
        doc
          .setFont('helvetica', 'bold')
          .setFontSize(7.5)
          .setTextColor(...REPORT_CONSTANTS.TEXTO_RGB)
          .text(truncate(doc, pdf.institution, width / 2 - MARGIN_MM), MARGIN_MM, 9);
        doc
          .setFont('helvetica', 'normal')
          .setTextColor(...REPORT_CONSTANTS.TEXTO_SUAVE_RGB)
          .text(
            truncate(doc, `${pdf.title} · ${pdf.code}`, width / 2 - MARGIN_MM),
            width - MARGIN_MM,
            9,
            { align: 'right' }
          );
        doc
          .setDrawColor(...REPORT_CONSTANTS.BORDE_RGB)
          .setLineWidth(0.3)
          .line(MARGIN_MM, 11.5, width - MARGIN_MM, 11.5);
      }
      doc
        .setDrawColor(...REPORT_CONSTANTS.HEADER_RGB)
        .setLineWidth(0.4)
        .line(MARGIN_MM, height - 13, width - MARGIN_MM, height - 13);
      doc
        .setFont('helvetica', 'normal')
        .setFontSize(6.8)
        .setTextColor(...REPORT_CONSTANTS.TEXTO_SUAVE_RGB);
      doc.text(
        `${REPORT_CONSTANTS.PLATAFORMA} · ${REPORT_CONSTANTS.PLATAFORMA_SUBTITULO}`,
        MARGIN_MM,
        height - 9
      );
      doc.text(`${pdf.code} · Emitido ${pdf.issuedAt}`, MARGIN_MM, height - 5.8);
      // Bajo el número de página: centrado se pisaba con la plataforma en hojas verticales.
      doc.text(
        'Documento de uso interno — información confidencial',
        width - MARGIN_MM,
        height - 5.8,
        { align: 'right' }
      );
      doc
        .setFont('helvetica', 'bold')
        .setFontSize(7.5)
        .setTextColor(...REPORT_CONSTANTS.TEXTO_RGB)
        .text(
          REPORT_CONSTANTS.PIE.replace('{X}', String(p)).replace('{Y}', String(total)),
          width - MARGIN_MM,
          height - 9,
          { align: 'right' }
        );
    }
    return download(
      doc.output('blob'),
      getReportFileName(documentNumber, 'pdf', placeholder),
      MIME.PDF
    );
  }
}

/**
 * Membrete de documento oficial: logo e institución, código del reporte, filete doble, título y
 * ficha de emisión (fecha, emisor y criterios de consulta). Devuelve dónde empieza el cuerpo.
 */
export function drawLetterhead(
  doc: jsPDF,
  m: Letterhead,
  title: string,
  filters: ReportFilter[],
  code = getReportCode(),
  issued = getIsoDateTime(new Date())
): number {
  const width = doc.internal.pageSize.getWidth();
  doc.setFillColor(...REPORT_CONSTANTS.HEADER_RGB).rect(0, 0, width, 2.5, 'F');
  if (m.logoDataUrl) {
    try {
      doc.addImage(m.logoDataUrl, 'PNG', MARGIN_MM, 8, 18, 18);
    } catch {
      try {
        doc.addImage(m.logoDataUrl, MARGIN_MM, 8, 18, 18);
      } catch (err) {
        console.warn('[dibujarMembrete] Error dibujando logo:', err);
      }
    }
  }

  const textX = MARGIN_MM + 23,
    textWidth = width - textX - MARGIN_MM - 50;
  doc
    .setFont('helvetica', 'bold')
    .setFontSize(12.5)
    .setTextColor(...REPORT_CONSTANTS.TEXTO_RGB)
    .text(truncate(doc, m.institution, textWidth), textX, 15.5);
  doc
    .setFont('helvetica', 'normal')
    .setFontSize(7.8)
    .setTextColor(...REPORT_CONSTANTS.TEXTO_SUAVE_RGB)
    .text(
      truncate(
        doc,
        `${REPORT_CONSTANTS.PLATAFORMA} · ${REPORT_CONSTANTS.PLATAFORMA_SUBTITULO}`,
        textWidth
      ),
      textX,
      20.5
    );

  doc
    .setFont('helvetica', 'bold')
    .setFontSize(6.5)
    .setTextColor(...REPORT_CONSTANTS.HEADER_RGB)
    .text('REPORTE N.°', width - MARGIN_MM, 14, { align: 'right' });
  doc
    .setFontSize(9)
    .setTextColor(...REPORT_CONSTANTS.TEXTO_RGB)
    .text(code, width - MARGIN_MM, 19, { align: 'right' });

  // Filete doble: grueso institucional + fino gris.
  doc
    .setDrawColor(...REPORT_CONSTANTS.HEADER_RGB)
    .setLineWidth(0.8)
    .line(MARGIN_MM, 30, width - MARGIN_MM, 30);
  doc
    .setDrawColor(...REPORT_CONSTANTS.BORDE_RGB)
    .setLineWidth(0.3)
    .line(MARGIN_MM, 31.4, width - MARGIN_MM, 31.4);

  doc
    .setFont('helvetica', 'bold')
    .setFontSize(16)
    .setTextColor(...REPORT_CONSTANTS.TEXTO_RGB)
    .text(truncate(doc, title, width - 2 * MARGIN_MM), MARGIN_MM, 42);

  // Ficha de emisión: tres celdas con etiqueta y valor; la de criterios se extiende y parte en líneas.
  const y = 47,
    usableWidth = width - 2 * MARGIN_MM;
  const criteria =
    filters
      .filter((f) => f.value)
      .map((f) => `${f.label}: ${f.value}`)
      .join('  ·  ') || 'Sin filtros (todos los registros)';
  const cells: [string, string, number][] = [
    ['FECHA DE EMISIÓN', issued, 0.2],
    ['EMITIDO POR', m.generatedBy, 0.28],
    ['CRITERIOS DE CONSULTA', criteria, 0.52]
  ];
  doc.setFontSize(8.3);
  const criteriaLines: string[] = doc.splitTextToSize(criteria, usableWidth * 0.52 - 8);
  const height = 9 + criteriaLines.length * 3.8;
  doc
    .setFillColor(...REPORT_CONSTANTS.FILA_ALTERNA_RGB)
    .setDrawColor(...REPORT_CONSTANTS.BORDE_RGB)
    .setLineWidth(0.25)
    .rect(MARGIN_MM, y, usableWidth, height, 'FD');
  let x = MARGIN_MM;
  cells.forEach(([label, value, fraction], i) => {
    const w = usableWidth * fraction;
    if (i > 0) doc.setDrawColor(...REPORT_CONSTANTS.BORDE_RGB).line(x, y + 2, x, y + height - 2);
    doc
      .setFont('helvetica', 'bold')
      .setFontSize(6.3)
      .setTextColor(...REPORT_CONSTANTS.TEXTO_SUAVE_RGB)
      .text(label, x + 4, y + 4.6);
    doc
      .setFont('helvetica', i === 2 ? 'normal' : 'bold')
      .setFontSize(8.3)
      .setTextColor(...REPORT_CONSTANTS.TEXTO_RGB)
      .text(i === 2 ? criteriaLines : truncate(doc, value, w - 8), x + 4, y + 8.8);
    x += w;
  });
  doc.setTextColor(...REPORT_CONSTANTS.TEXTO_RGB);
  return y + height + 10;
}

/** Píldora de color sobre la celda ya dibujada (una línea; si el texto ocupa más, queda solo el texto en negrita). */
function drawStatusLabel(d: CellHookData): void {
  const text = d.cell.text.join(' ').trim();
  if (!text || text === '—' || d.cell.text.length > 1) return;
  const tone: Tone = getStatusTone(text);
  const doc = d.doc as jsPDF;
  doc.setFont('helvetica', 'bold').setFontSize(6.8);
  const label = text.replace(/_/g, ' ');
  const w = Math.min(doc.getTextWidth(label) + 5, d.cell.width - 2),
    h = 4.4;
  const cx = d.cell.x + d.cell.width / 2,
    cy = d.cell.y + d.cell.height / 2;
  const rowBackground = Array.isArray(d.cell.styles.fillColor)
    ? (d.cell.styles.fillColor as Rgb)
    : ([255, 255, 255] as Rgb);
  doc
    .setFillColor(...rowBackground)
    .rect(d.cell.x + 0.3, d.cell.y + 0.3, d.cell.width - 0.6, d.cell.height - 0.6, 'F');
  doc.setFillColor(...tone.background).roundedRect(cx - w / 2, cy - h / 2, w, h, 1.2, 1.2, 'F');
  doc.setTextColor(...tone.text).text(label, cx, cy, { align: 'center', baseline: 'middle' });
}

/** Una línea: si no cabe, corta con "...". */
function truncate(doc: jsPDF, text: string, widthMm: number): string {
  if (doc.getTextWidth(text) <= widthMm) return text;
  let t = text;
  while (t.length > 1 && doc.getTextWidth(t + '...') > widthMm) t = t.slice(0, -1);
  return t.trimEnd() + '...';
}

function getFinalY(doc: jsPDF): number {
  return (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 40;
}
