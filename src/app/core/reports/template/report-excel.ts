import { Injectable, inject } from '@angular/core';
import type { Borders, Cell, Fill, Font, Row, Workbook, Worksheet } from 'exceljs';

import { ReportBrandingService } from './report-branding';
import { REPORT_CONSTANTS } from './report-constants';
import { MIME, download } from './download-util';
import { getReportCode, getIsoDateTime, getReportFileName } from './report-format';
import { getDistribution, convertRgbToArgb, getStatusTone } from './report-style';
import { ReportCell, ReportFilter, Letterhead, ReportTable } from './report';

/** Hoja de datos: primera fila = encabezados. */
export interface ReportSheet {
  name: string;
  columns: string[];
  rows: ReportCell[][];
  widths?: number[];
  /** Índices de columnas de estado: celda con color semántico; la primera se resume en `Resumen`. */
  statuses?: number[];
}

const ARGB_HEADER = 'FF' + REPORT_CONSTANTS.HEADER_HEX.slice(1);

/**
 * Único adaptador XLSX del proyecto (exceljs, lazy import). Todo libro tiene la misma forma:
 * hojas de datos (cabecera en negrita sobre el color institucional, autofiltro, fila fija) y `Resumen`
 * (membrete, filtros y total). exceljs en vez de SheetJS Community: este último no escribe estilos (§7).
 */
@Injectable({ providedIn: 'root' })
export class ReportExcelService {
  private readonly branding = inject(ReportBrandingService);

  /** Reporte tabular estándar: una hoja de detalle + Resumen. */
  async generate(report: ReportTable, extras: ReportSheet[] = []): Promise<void> {
    const detail: ReportSheet = {
      name: report.sheet ?? 'Detalle',
      columns: report.columns.map((c) => c.title),
      rows: report.rows,
      widths: report.columns.map((c) => Math.max(12, Math.round((c.width ?? 30) * 0.9))),
      statuses: report.columns.flatMap((c, i) => (c.isStatus ? [i] : []))
    };
    await this.downloadWorkbook(
      report.title,
      report.filters ?? [],
      [detail, ...extras],
      report.documentName,
      report.placeholder,
      report.rows.length
    );
  }

  async downloadWorkbook(
    title: string,
    filters: ReportFilter[],
    sheets: ReportSheet[],
    documentNumber: string,
    placeholder?: string,
    totalRecords?: number
  ): Promise<void> {
    const wb = await this.build(
      title,
      filters,
      sheets,
      await this.branding.getLetterhead(),
      totalRecords
    );
    await download(
      await wb.xlsx.writeBuffer(),
      getReportFileName(documentNumber, 'xlsx', placeholder),
      MIME.XLSX
    );
  }

  /** Arma el libro sin descargarlo (lo usan las pruebas de estructura). */
  async build(
    title: string,
    filters: ReportFilter[],
    sheets: ReportSheet[],
    letterhead: Letterhead,
    totalRecords?: number
  ): Promise<Workbook> {
    const ExcelJS = (await import('exceljs')).default;
    const wb = new ExcelJS.Workbook();
    wb.creator = letterhead.generatedBy;
    wb.created = new Date();
    // Resumen primero: es lo que se ve al abrir el libro.
    const summary = wb.addWorksheet('Resumen', { views: [{ showGridLines: false }] });
    for (const h of sheets) addDataSheet(wb.addWorksheet(h.name.slice(0, 31)), h);

    summary.columns = [{ width: 28 }, { width: 50 }, { width: 14 }];
    const band = (text: string, font: Partial<Font>, background: string, height: number) => {
      const row = summary.addRow([text]);
      summary.mergeCells(row.number, 1, row.number, 3);
      row.height = height;
      row.font = font;
      row.alignment = { vertical: 'middle', indent: 1 };
      row.getCell(1).fill = createFill(background);
    };
    band(
      letterhead.institution,
      { bold: true, size: 15, color: { argb: 'FFFFFFFF' } },
      ARGB_HEADER,
      30
    );
    band(title, { bold: true, size: 12, color: { argb: ARGB_TEXT } }, ARGB_ALTERNATE, 22);
    summary.addRow([]);
    const data: [string, ReportCell][] = [
      ['Reporte N.°', getReportCode()],
      ['Fecha de emisión', getIsoDateTime(new Date())],
      ['Emitido por', letterhead.generatedBy],
      ...(totalRecords !== undefined
        ? [['Total de registros', totalRecords] as [string, ReportCell]]
        : []),
      ...filters.filter((f) => f.value).map((f) => [f.label, f.value] as [string, ReportCell])
    ];
    for (const [label, value] of data) {
      const row = summary.addRow([label, value ?? '']);
      summary.mergeCells(row.number, 2, row.number, 3);
      row.height = 18;
      row.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true, indent: 1 };
      row.getCell(1).font = { bold: true, color: { argb: ARGB_TEXT } };
      row.getCell(1).fill = createFill(ARGB_ALTERNATE);
      row.eachCell((c: { border: unknown }) => {
        c.border = BORDERS;
      });
    }
    const withStatus = sheets.find((h) => h.statuses?.length && h.rows.length);
    if (withStatus) {
      const col = withStatus.statuses![0];
      summary.addRow([]);
      const cab = summary.addRow([
        `Distribución por ${withStatus.columns[col].toLowerCase()}`,
        'Registros',
        '%'
      ]);
      cab.height = 20;
      cab.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      cab.eachCell((c: { fill: unknown; border: unknown; alignment: unknown }) => {
        c.fill = createFill(ARGB_HEADER);
        c.border = BORDERS;
        c.alignment = { vertical: 'middle', indent: 1 };
      });
      for (const [value, n] of getDistribution(withStatus.rows, col)) {
        const row = summary.addRow([value, n, n / withStatus.rows.length]);
        row.height = 18;
        row.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
        row.getCell(3).numFmt = '0.0%';
        row.eachCell((c: { border: unknown }) => {
          c.border = BORDERS;
        });
        paintStatus(row.getCell(1), value);
      }
    }
    summary.addRow([]);
    summary.addRow([
      `${REPORT_CONSTANTS.PLATAFORMA} · ${REPORT_CONSTANTS.PLATAFORMA_SUBTITULO}`
    ]).font = { italic: true, size: 9, color: { argb: ARGB_SOFT } };
    summary.addRow([
      'Documento de uso interno — información confidencial. Refleja lo registrado en el sistema a la fecha de emisión.'
    ]).font = { italic: true, size: 8, color: { argb: ARGB_SOFT } };
    return wb;
  }
}

function addDataSheet(ws: Worksheet, h: ReportSheet): void {
  ws.columns = h.columns.map((title, i) => ({
    header: title,
    width: h.widths?.[i] ?? Math.max(12, title.length + 2)
  }));
  h.rows.forEach((f) => ws.addRow(f.map((c) => c ?? '')));
  const header = ws.getRow(1);
  header.height = 24;
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  header.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  header.eachCell((cell: Cell) => {
    cell.fill = createFill(ARGB_HEADER);
    cell.border = BORDERS;
  });
  ws.eachRow((row: Row, n: number) => {
    if (n === 1) return;
    row.alignment = { vertical: 'top', wrapText: true };
    row.font = { color: { argb: ARGB_TEXT } };
    for (let c = 1; c <= h.columns.length; c++) {
      const cell = row.getCell(c);
      cell.border = BORDERS;
      if (n % 2 === 1) cell.fill = createFill(ARGB_ALTERNATE);
    }
    h.statuses?.forEach((i) => {
      if (row.getCell(i + 1).value) paintStatus(row.getCell(i + 1), row.getCell(i + 1).value);
    });
  });
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  ws.pageSetup = {
    orientation: 'landscape',
    paperSize: 9,
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    printTitlesRow: '1:1'
  };
  if (h.rows.length)
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: h.columns.length } };
}

const ARGB = convertRgbToArgb;
const ARGB_ALTERNATE = ARGB(REPORT_CONSTANTS.FILA_ALTERNA_RGB);
const ARGB_TEXT = ARGB(REPORT_CONSTANTS.TEXTO_RGB);
const ARGB_SOFT = ARGB(REPORT_CONSTANTS.TEXTO_SUAVE_RGB);
const BORDER = { style: 'thin' as const, color: { argb: ARGB(REPORT_CONSTANTS.BORDE_RGB) } };
const BORDERS: Partial<Borders> = { top: BORDER, left: BORDER, bottom: BORDER, right: BORDER };

/** Celda de estado: fondo y texto del tono semántico, en negrita y centrada. */
function paintStatus(cell: Cell, value: unknown): void {
  const tone = getStatusTone(String(value));
  cell.fill = createFill(ARGB(tone.background));
  cell.font = { bold: true, color: { argb: ARGB(tone.text) } };
  cell.alignment = { vertical: 'middle', horizontal: 'center' };
}

function createFill(color: string): Fill {
  return { type: 'pattern', pattern: 'solid', fgColor: { argb: color } };
}
