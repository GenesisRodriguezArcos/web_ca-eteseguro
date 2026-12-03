import {
  Component,
  ViewEncapsulation,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  OnDestroy,
  inject,
  input
} from '@angular/core';
import { DatePipe, DOCUMENT } from '@angular/common';
import {
  AdminUser,
  PenaltyHistoryEntry,
  PenaltyResponse,
  getPenaltyLevelLabel
} from '../../../core/models/user';
import { ReportBrandingService } from '../../../core/reports/template/report-branding';
import { PenaltiesExcelService } from '../../../core/reports/penalties/penalties-excel';
import { PenaltiesPdfService } from '../../../core/reports/penalties/penalties-pdf';
import {
  AuditReportRow,
  PenalizedReportRow
} from '../../../core/reports/penalties/penalties-report';
import { REPORT_CONSTANTS } from '../../../core/reports/template/report-constants';
import { getReportCode, getIsoDateTime } from '../../../core/reports/template/report-format';
import { getDistribution, getStatusTone } from '../../../core/reports/template/report-style';
import { Letterhead } from '../../../core/reports/template/report';
import { CivicToastService } from '../../../shared/services/civic-toast.service';
import { lockPageScroll, unlockPageScroll } from '../../../shared/utils/modal-scroll-lock';
import { DialogDirective } from '../../../shared/directives/dialog-directive';

/** Todo dato del usuario va escapado: el HTML se escribe con document.write en una ventana del mismo origen. */
function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!
  );
}

function toCssRgb(c: readonly number[]): string {
  return `rgb(${c.join(',')})`;
}

/** Etiqueta con el mismo color semántico que el PDF y el Excel. */
function buildPill(text: unknown): string {
  const t = getStatusTone(String(text ?? ''));
  return `<span class="badge" style="background:${toCssRgb(t.background)};color:${toCssRgb(t.text)}">${escapeHtml(String(text ?? '—').replace(/_/g, ' '))}</span>`;
}

/** Fila de tarjetas: [etiqueta, valor, estado para el color ('' = color de marca)]. */
function buildCards(items: [string, number, string][]): string {
  return `<div class="summary-grid">${items
    .map(
      ([label, value, status]) => `
    <div class="summary-card"${status ? ` style="--card:${toCssRgb(getStatusTone(status).text)}"` : ''}>
      <div class="summary-val">${value}</div><div class="summary-lbl">${escapeHtml(label.replace(/_/g, ' '))}</div>
    </div>`
    )
    .join('')}</div>`;
}

type ReportType = 'penalized' | 'levels' | 'user' | 'audit' | 'summary';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-penalty-reports',
  imports: [DialogDirective],
  templateUrl: './penalties-reports.html',
  styleUrl: './penalties-reports.scss',
  encapsulation: ViewEncapsulation.None,
  providers: [DatePipe]
})
export class PenaltyReportsPanelComponent implements OnDestroy {
  readonly users = input<AdminUser[]>([]);
  readonly activePenalties = input<AdminUser[]>([]);
  readonly history = input<PenaltyHistoryEntry[]>([]);
  readonly penaltiesByUser = input<Record<string, PenaltyResponse>>({});
  readonly reportSelectedUser = input<AdminUser | null>(null);
  readonly hasActiveFilters = input(false);

  isPanelOpen = false;
  selectedType: ReportType | null = 'penalized';
  isGenerating = false;
  /** Ciudadano elegido dentro del modal; si no hay, se usa el que venga de la página. */
  reportCitizenId: string | null = null;

  readonly types: { id: ReportType; title: string; desc: string }[] = [
    {
      id: 'penalized',
      title: 'Sancionados',
      desc: 'Quiénes tienen una sanción vigente y hasta cuándo'
    },
    {
      id: 'levels',
      title: 'Por nivel',
      desc: 'Casos agrupados en aviso, bloqueo temporal y permanente'
    },
    { id: 'user', title: 'Expediente individual', desc: 'Todo el historial de un ciudadano' },
    { id: 'audit', title: 'Auditoría', desc: 'Cada acción registrada, con fecha y motivo' },
    { id: 'summary', title: 'Resumen ejecutivo', desc: 'Cifras clave para dirección' }
  ];

  get reportCitizen(): AdminUser | null {
    return this.users().find((u) => u.id === this.reportCitizenId) ?? this.reportSelectedUser();
  }

  get currentType() {
    return this.types.find((t) => t.id === this.selectedType) ?? null;
  }

  getLevelLabel(n: number): string {
    return getPenaltyLevelLabel(n);
  }

  getLevelCount(n: number): number {
    return this.activePenalties().filter((u) => this.getUserLevel(u) === n).length;
  }

  /** Cifra que acompaña a cada tipo en la lista y en la vista previa. */
  getTypeCount(type: ReportType): string {
    switch (type) {
      case 'penalized':
        return `${this.activePenalties().length} expedientes`;
      case 'levels':
        return '3 niveles';
      case 'user': {
        const u = this.reportCitizen;
        return u
          ? `${this.history().filter((h) => h.userId === u.id).length} movimientos`
          : 'Elegir ciudadano';
      }
      case 'audit':
        return `${this.history().length} acciones`;
      default:
        return '1 página';
    }
  }

  getTodayDate(): string {
    return new Intl.DateTimeFormat('es-PE', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23'
    })
      .format(new Date())
      .replace('.', '');
  }

  private readonly datePipe = inject(DatePipe);
  private readonly branding = inject(ReportBrandingService);
  private readonly penaltyPdf = inject(PenaltiesPdfService);
  private readonly penaltyExcel = inject(PenaltiesExcelService);
  private readonly toast = inject(CivicToastService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly document = inject(DOCUMENT);

  readonly canExport = this.branding.canExport();

  /** Sancionados y auditoría son tabulares: además de imprimirse, salen en PDF y Excel con la plantilla común. */
  get isTabular(): boolean {
    return this.selectedType === 'penalized' || this.selectedType === 'audit';
  }

  /** Sin filas no se exporta (botón deshabilitado, §3.4). */
  get hasTabularData(): boolean {
    return this.selectedType === 'penalized'
      ? this.activePenalties().length > 0
      : this.selectedType === 'audit'
        ? this.history().length > 0
        : false;
  }

  async onExportReport(format: 'pdf' | 'xlsx'): Promise<void> {
    if (!this.isTabular || !this.hasTabularData || this.isGenerating) return;
    const filters = this.hasActiveFilters()
      ? [{ label: 'Filtros', value: 'Filtros de la tabla activos' }]
      : [];
    const engine = format === 'pdf' ? this.penaltyPdf : this.penaltyExcel;
    this.isGenerating = true;
    try {
      await (this.selectedType === 'penalized'
        ? engine.generatePenalized(this.getPenalizedRows(), filters)
        : engine.generateAudit(this.getAuditRows(), filters));
    } catch {
      this.toast.showError('No se pudo generar el reporte.');
    } finally {
      this.isGenerating = false;
      // OnPush: la promesa termina fuera de un evento de la vista; sin esto el botón sigue en «Generando…».
      this.cdr.markForCheck();
    }
  }

  private getPenalizedRows(): PenalizedReportRow[] {
    return this.activePenalties().map((u) => ({
      dni: u.dni,
      name: this.formatName(u.nombres, u.apellidos),
      level: this.getUserLevel(u),
      reason: this.getPenaltyReason(u),
      access: this.isAccessAllowed(u) ? 'Permitido' : 'Bloqueado'
    }));
  }

  private getAuditRows(): AuditReportRow[] {
    return this.history().map((h) => ({
      date: h.recordedAt,
      citizen: h.fullName || 'Desconocido',
      dni: h.dni,
      action: h.action,
      previousLevel: h.previousLevel,
      newLevel: h.newLevel,
      reason: h.reason
    }));
  }

  onTogglePanel() {
    if (this.isPanelOpen) {
      this.selectedType = 'penalized';
      this.reportCitizenId = null;
    }
    this.setPanelOpen(!this.isPanelOpen);
  }

  ngOnDestroy(): void {
    if (this.isPanelOpen) unlockPageScroll(this.document);
  }

  /** OnPush: el padre abre el panel por referencia (#reportesPanel), así que se marca la vista;
   *  el bloqueo de página eleva civic-main sobre el sidebar como en los demás modales. */
  private setPanelOpen(isOpen: boolean): void {
    this.isPanelOpen = isOpen;
    if (isOpen) lockPageScroll(this.document);
    else unlockPageScroll(this.document);
    this.cdr.markForCheck();
  }

  onSelectType(type: ReportType) {
    this.selectedType = type;
  }

  async onGenerateReport() {
    if (!this.selectedType) return;

    this.isGenerating = true;
    // La ventana se abre en el mismo gesto del clic (si se abre tras un await, el navegador la bloquea).
    const w = window.open('', '_blank');
    const letterhead = await this.branding.getLetterhead();

    setTimeout(() => {
      if (!w) {
        alert('Por favor permita las ventanas emergentes (pop-ups) para ver el reporte.');
        this.isGenerating = false;
        this.cdr.markForCheck();
        return;
      }

      const html = this.buildReportHtml(letterhead);
      w.document.open();
      w.document.write(html);
      w.document.close();

      setTimeout(() => {
        w.print();
        this.isGenerating = false;
        this.setPanelOpen(false);
      }, 500);
    }, 100);
  }

  private buildReportHtml(m: Letterhead): string {
    const date = getIsoDateTime(new Date());
    const code = getReportCode();

    let content = '';
    let title = '';

    switch (this.selectedType) {
      case 'penalized':
        title = 'Reporte de Ciudadanos Sancionados';
        content = this.generatePenalizedTable();
        break;
      case 'levels':
        title = 'Reporte por Nivel de Sanción';
        content = this.generateLevelTable();
        break;
      case 'user':
        title = 'Reporte de Expediente Individual';
        content = this.generateUserRecord();
        break;
      case 'audit':
        title = 'Registro de Auditoría de Moderación';
        content = this.generateAuditTable();
        break;
      case 'summary':
        title = 'Resumen Ejecutivo de Sanciones';
        content = this.generateExecutiveSummary();
        break;
    }

    const html = `
      <!DOCTYPE html>
      <html lang="es">
      <head>
        <meta charset="UTF-8">
        <title>${title} — ${escapeHtml(m.institution)}</title>
        <style>
          :root {
            --c-brand: ${toCssRgb(REPORT_CONSTANTS.HEADER_RGB)};
            --c-ink: ${toCssRgb(REPORT_CONSTANTS.TEXTO_RGB)};
            --c-ink-light: ${toCssRgb(REPORT_CONSTANTS.TEXTO_SUAVE_RGB)};
            --c-border: ${toCssRgb(REPORT_CONSTANTS.BORDE_RGB)};
            --c-zebra: ${toCssRgb(REPORT_CONSTANTS.FILA_ALTERNA_RGB)};
            --font: 'Helvetica Neue', Helvetica, Arial, sans-serif;
          }
          @page {
            size: A4;
            margin: 12mm 12mm 16mm;
            @bottom-left { content: '${code} · Emitido ${date}'; font-family: Helvetica, Arial, sans-serif; font-size: 7.5pt; color: ${toCssRgb(REPORT_CONSTANTS.TEXTO_SUAVE_RGB)}; }
            @bottom-center { content: 'Documento de uso interno — información confidencial'; font-family: Helvetica, Arial, sans-serif; font-size: 7.5pt; color: ${toCssRgb(REPORT_CONSTANTS.TEXTO_SUAVE_RGB)}; }
            @bottom-right { content: 'Página ' counter(page) ' de ' counter(pages); font-family: Helvetica, Arial, sans-serif; font-size: 7.5pt; font-weight: 700; color: ${toCssRgb(REPORT_CONSTANTS.TEXTO_SUAVE_RGB)}; }
          }
          * { box-sizing: border-box; }
          body { font-family: var(--font); color: var(--c-ink); line-height: 1.45; margin: 0; font-size: 9.5pt; }
          .report-header {
            display: flex; align-items: center; gap: 14px;
            border-top: 6px solid var(--c-brand); padding: 14px 0 12px;
            border-bottom: 2.5px solid var(--c-brand); box-shadow: 0 3px 0 -2px var(--c-border);
          }
          .report-header .logo { width: 58px; height: 58px; flex: none; }
          .report-header .logo img { width: 100%; height: 100%; object-fit: contain; }
          .report-header .titles { flex: 1; min-width: 0; }
          .report-header .institution { font-size: 13pt; font-weight: 700; }
          .report-header .platform { font-size: 8pt; color: var(--c-ink-light); }
          .report-header .code { text-align: right; flex: none; }
          .report-header .code small { display: block; font-size: 6.5pt; font-weight: 700; letter-spacing: 0.6px; color: var(--c-brand); }
          .report-header .code strong { font-size: 9.5pt; }
          h1.report-title { font-size: 17pt; font-weight: 700; margin: 16px 0 10px; letter-spacing: -0.2px; }
          .issue-card { display: grid; grid-template-columns: 1fr 1.3fr 2.4fr; background: var(--c-zebra); border: 1px solid var(--c-border); margin-bottom: 20px; }
          .issue-card > div { padding: 7px 12px; }
          .issue-card > div + div { border-left: 1px solid var(--c-border); }
          .issue-card small { display: block; font-size: 6.5pt; font-weight: 700; letter-spacing: 0.6px; color: var(--c-ink-light); }
          .issue-card strong { font-size: 9pt; }
          .closing { text-align: center; color: var(--c-ink-light); font-size: 7.5pt; margin-top: 14px; }
          .closing strong { display: block; font-size: 8pt; }
          .filters { background: var(--c-zebra); border-radius: 6px; padding: 8px 12px; margin-bottom: 16px; font-size: 9pt; }
          .filters small { display: block; font-size: 7pt; font-weight: 700; letter-spacing: 0.6px; color: var(--c-brand); }
          table { width: 100%; border-collapse: collapse; margin-bottom: 20px; }
          thead { display: table-header-group; }
          tr { break-inside: avoid; }
          th {
            text-align: left; background: var(--c-brand); color: #fff; padding: 8px 9px;
            font-weight: 700; font-size: 7pt; letter-spacing: 0.5px; text-transform: uppercase;
          }
          table:not(.card) { border-bottom: 2px solid var(--c-brand); }
          td { padding: 8px 9px; border-bottom: 1px solid var(--c-border); vertical-align: middle; }
          tbody tr:nth-child(even) td { background: var(--c-zebra); }
          table.card td { border-bottom: 1px solid var(--c-border); background: none !important; }
          table.card td:first-child { color: var(--c-ink-light); font-weight: 600; }
          .badge { display: inline-block; padding: 2px 9px; border-radius: 999px; font-size: 7.5pt; font-weight: 700; white-space: nowrap; }
          .text-right { text-align: right; }
          .font-mono { font-family: ui-monospace, monospace; font-size: 8.5pt; }
          .mb-4 { margin-bottom: 1rem; }
          .section-title {
            font-size: 11.5pt; font-weight: 700; margin: 22px 0 10px; padding: 0 0 6px 10px;
            border-left: 4px solid var(--c-brand); border-bottom: 1px solid var(--c-border); break-after: avoid;
          }
          .panel { border: 1px solid var(--c-border); border-radius: 8px; padding: 4px 16px 10px; margin-bottom: 18px; break-inside: avoid; }
          .summary-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 12px; margin-bottom: 20px; }
          .summary-card { border: 1px solid var(--c-border); border-top: 3px solid var(--card, var(--c-brand)); padding: 9px 14px; }
          .summary-val { font-size: 18pt; font-weight: 700; color: var(--c-ink); line-height: 1.1; }
          .summary-lbl { font-size: 7.5pt; color: var(--c-ink-light); text-transform: uppercase; letter-spacing: 0.4px; }
          @media print {
            .no-print { display: none; }
            body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          }
          @media screen { body { max-width: 210mm; margin: 0 auto; padding: 16px; } }
        </style>
      </head>
      <body>
        <div class="no-print" style="background:#fef3c7; color:#92400e; padding:10px; text-align:center; margin-bottom:20px; border:1px solid #fde68a; border-radius:4px;">
          Esta es la vista de impresión. Utilice el diálogo del navegador para imprimir o guardar como PDF.
          <button onclick="window.print()" style="margin-left:10px; padding:4px 12px; background:#b45309; color:white; border:none; border-radius:4px; cursor:pointer;">Imprimir ahora</button>
          <button onclick="window.close()" style="margin-left:10px; padding:4px 12px; background:white; border:1px solid #b45309; color:#b45309; border-radius:4px; cursor:pointer;">Cerrar</button>
        </div>

        <header class="report-header">
          <div class="logo"><img src="${m.logoDataUrl}" alt="Logo de ${escapeHtml(m.institution)}"></div>
          <div class="titles">
            <div class="institution">${escapeHtml(m.institution)}</div>
            <div class="platform">${REPORT_CONSTANTS.PLATAFORMA} · ${REPORT_CONSTANTS.PLATAFORMA_SUBTITULO}</div>
          </div>
          <div class="code"><small>REPORTE N.°</small><strong>${code}</strong></div>
        </header>
        <h1 class="report-title">${title}</h1>
        <div class="issue-card">
          <div><small>FECHA DE EMISIÓN</small><strong>${date}</strong></div>
          <div><small>EMITIDO POR</small><strong>${escapeHtml(m.generatedBy)}</strong></div>
          <div><small>CRITERIOS DE CONSULTA</small>${this.hasActiveFilters() ? 'Filtros actuales de la tabla' : 'Sin filtros (todos los registros)'}</div>
        </div>

        <main>
          ${content}
        </main>
        <div class="closing"><strong>— Fin del reporte —</strong>Documento generado automáticamente. Refleja la información registrada en el sistema a la fecha de emisión.</div>
      </body>
      </html>
    `;
    return html;
  }

  private formatName(firstNames: string, lastNames: string): string {
    return [firstNames, lastNames].filter(Boolean).join(' ') || 'Sin nombre';
  }

  getUserLevel(u: AdminUser): number {
    return this.penaltiesByUser()[u.id]?.nivelCastigo ?? 0;
  }

  private getPenaltyReason(u: AdminUser): string {
    return this.penaltiesByUser()[u.id]?.motivoUltimoCastigo ?? 'Sin motivo registrado';
  }

  private isAccessAllowed(u: AdminUser): boolean {
    return this.penaltiesByUser()[u.id]?.hasAccess ?? true;
  }

  private getEndDate(u: AdminUser): string {
    const end = this.penaltiesByUser()[u.id]?.fechaFinBloqueoTemporal;
    return end ? this.datePipe.transform(end, 'dd/MM/yyyy HH:mm') || '—' : '—';
  }

  private generatePenalizedTable(): string {
    const rows = this.activePenalties()
      .map(
        (u) => `
      <tr>
        <td class="font-mono">${escapeHtml(u.dni)}</td>
        <td>${escapeHtml(this.formatName(u.nombres, u.apellidos))}</td>
        <td>${buildPill(getPenaltyLevelLabel(this.getUserLevel(u)))}</td>
        <td>${escapeHtml(this.getPenaltyReason(u))}</td>
        <td>${buildPill(this.isAccessAllowed(u) ? 'Permitido' : 'Bloqueado')}</td>
      </tr>
    `
      )
      .join('');

    const blocked = this.activePenalties().filter((u) => !this.isAccessAllowed(u)).length;
    return (
      buildCards([
        ['Sancionados', this.activePenalties().length, ''],
        ['Acceso bloqueado', blocked, 'Bloqueado'],
        ['Acceso permitido', this.activePenalties().length - blocked, 'Permitido']
      ]) +
      `
      <table>
        <thead>
          <tr>
            <th>DNI</th>
            <th>Nombre Completo</th>
            <th>Nivel</th>
            <th>Último Motivo</th>
            <th>Acceso</th>
          </tr>
        </thead>
        <tbody>
          ${rows.length > 0 ? rows : '<tr><td colspan="5" style="text-align:center;padding:20px;">No hay registros para mostrar.</td></tr>'}
        </tbody>
      </table>
    `
    );
  }

  private generateLevelTable(): string {
    const n1 = this.activePenalties().filter((u) => this.getUserLevel(u) === 1);
    const n2 = this.activePenalties().filter((u) => this.getUserLevel(u) === 2);
    const n3 = this.activePenalties().filter((u) => this.getUserLevel(u) === 3);

    const tableGenerator = (list: AdminUser[], title: string) => {
      if (list.length === 0) return '';
      return `
        <h2 class="section-title">${title} (${list.length})</h2>
        <table>
          <thead>
            <tr>
              <th width="15%">DNI</th>
              <th width="40%">Nombre Completo</th>
              <th width="45%">Motivo</th>
            </tr>
          </thead>
          <tbody>
            ${list
              .map(
                (u) => `
              <tr>
                <td class="font-mono">${escapeHtml(u.dni)}</td>
                <td>${escapeHtml(this.formatName(u.nombres, u.apellidos))}</td>
                <td>${escapeHtml(this.getPenaltyReason(u))}</td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>
      `;
    };

    let html = tableGenerator(n1, 'Nivel 1: Aviso');
    html += tableGenerator(n2, 'Nivel 2: Bloqueo Temporal');
    html += tableGenerator(n3, 'Nivel 3: Bloqueo Permanente');

    if (this.activePenalties().length === 0) {
      html = '<p>No hay ciudadanos sancionados en los filtros actuales.</p>';
    }

    return html;
  }

  private generateUserRecord(): string {
    const u = this.reportCitizen;
    if (!u) {
      return '<p>Debe seleccionar un ciudadano en el directorio para generar su expediente individual.</p>';
    }

    const level = this.getUserLevel(u);
    const c = this.penaltiesByUser()[u.id];

    const h = this.history().filter((entry) => entry.userId === u.id);

    const historyTable = h
      .map(
        (entry) => `
      <tr>
        <td>${getIsoDateTime(entry.recordedAt)}</td>
        <td>${buildPill(entry.action)}</td>
        <td>Nivel ${entry.previousLevel} &rarr; Nivel ${entry.newLevel}</td>
        <td>${escapeHtml(entry.reason || '—')}</td>
      </tr>
    `
      )
      .join('');

    return `
      <div class="panel">
        <h2 class="section-title">Datos del Ciudadano</h2>
        <table class="card" style="margin-bottom:0;">
          <tr><td width="20%"><strong>DNI:</strong></td><td class="font-mono">${escapeHtml(u.dni)}</td></tr>
          <tr><td><strong>Nombre:</strong></td><td>${escapeHtml(this.formatName(u.nombres, u.apellidos))}</td></tr>
          <tr><td><strong>Teléfono:</strong></td><td>${escapeHtml(u.telefono || '—')}</td></tr>
          <tr><td><strong>Email:</strong></td><td>${escapeHtml(u.email || '—')}</td></tr>
          <tr><td><strong>Estado Cuenta:</strong></td><td>${buildPill(u.estado)}</td></tr>
        </table>
      </div>

      <div class="panel">
        <h2 class="section-title">Estado de Sanción Actual</h2>
        <table class="card" style="margin-bottom:0;">
          <tr><td width="20%"><strong>Nivel Actual:</strong></td><td>${buildPill(getPenaltyLevelLabel(level))}</td></tr>
          <tr><td><strong>Advertencias:</strong></td><td>${c?.advertenciasAcumuladas ?? 0}</td></tr>
          <tr><td><strong>Acceso App:</strong></td><td>${buildPill(this.isAccessAllowed(u) ? 'Permitido' : 'Bloqueado')}</td></tr>
          ${level === 2 ? `<tr><td><strong>Bloqueado hasta:</strong></td><td>${this.getEndDate(u)}</td></tr>` : ''}
          <tr><td><strong>Último Motivo:</strong></td><td>${escapeHtml(c?.motivoUltimoCastigo || '—')}</td></tr>
        </table>
      </div>

      <h2 class="section-title">Historial Disciplinario (${h.length})</h2>
      <table>
        <thead>
          <tr>
            <th width="20%">Fecha</th>
            <th width="15%">Acción</th>
            <th width="25%">Transición</th>
            <th width="40%">Motivo</th>
          </tr>
        </thead>
        <tbody>
          ${historyTable.length > 0 ? historyTable : '<tr><td colspan="4" style="text-align:center;">Sin historial disciplinario.</td></tr>'}
        </tbody>
      </table>
    `;
  }

  private generateAuditTable(): string {
    const rows = this.history()
      .map(
        (h) => `
      <tr>
        <td>${getIsoDateTime(h.recordedAt)}</td>
        <td>
          <div><strong>${escapeHtml(h.fullName || 'Desconocido')}</strong></div>
          <div class="font-mono" style="font-size:8pt;color:var(--c-ink-light);">${escapeHtml(h.dni)}</div>
        </td>
        <td>${buildPill(h.action)}</td>
        <td>N${h.previousLevel} &rarr; N${h.newLevel}</td>
        <td>${escapeHtml(h.reason || '—')}</td>
      </tr>
    `
      )
      .join('');

    const byAction = getDistribution(
      this.history().map((h) => [h.action]),
      0
    ).slice(0, 3);
    return (
      buildCards([
        ['Acciones registradas', this.history().length, ''],
        ...byAction.map(([a, n]) => [a, n, a] as [string, number, string])
      ]) +
      `
      <table>
        <thead>
          <tr>
            <th width="15%">Fecha</th>
            <th width="25%">Ciudadano</th>
            <th width="12%">Acción</th>
            <th width="15%">Cambio</th>
            <th width="33%">Motivo</th>
          </tr>
        </thead>
        <tbody>
          ${rows.length > 0 ? rows : '<tr><td colspan="5" style="text-align:center;padding:20px;">No hay registros de auditoría en este filtro.</td></tr>'}
        </tbody>
      </table>
    `
    );
  }

  private generateExecutiveSummary(): string {
    const total = this.activePenalties().length;
    const n1 = this.activePenalties().filter((u) => this.getUserLevel(u) === 1).length;
    const n2 = this.activePenalties().filter((u) => this.getUserLevel(u) === 2).length;
    const n3 = this.activePenalties().filter((u) => this.getUserLevel(u) === 3).length;

    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

    let applied30d = 0;
    let lifted30d = 0;

    this.history().forEach((h) => {
      const date = new Date(h.recordedAt);
      if (date >= thirtyDaysAgo) {
        if (h.action === 'APLICAR') applied30d++;
        if (h.action === 'LEVANTAR') lifted30d++;
      }
    });

    return `
      <div class="summary-grid">
        <div class="summary-card">
          <div class="summary-val">${total}</div>
          <div class="summary-lbl">Sanciones Activas</div>
        </div>
        <div class="summary-card" style="--card:${toCssRgb(getStatusTone('Bloqueado').text)}">
          <div class="summary-val">${applied30d}</div>
          <div class="summary-lbl">Aplicadas (últimos 30d)</div>
        </div>
        <div class="summary-card" style="--card:${toCssRgb(getStatusTone('Levantado').text)}">
          <div class="summary-val">${lifted30d}</div>
          <div class="summary-lbl">Levantadas (últimos 30d)</div>
        </div>
      </div>

      <h2 class="section-title">Distribución por Nivel de Gravedad</h2>
      <div style="display:flex; height:30px; margin-bottom:10px; border-radius:4px; overflow:hidden;">
        ${n1 > 0 ? `<div style="background:#fde68a; width:${(n1 / total) * 100}%;" title="Nivel 1"></div>` : ''}
        ${n2 > 0 ? `<div style="background:#fca5a5; width:${(n2 / total) * 100}%;" title="Nivel 2"></div>` : ''}
        ${n3 > 0 ? `<div style="background:#991b1b; width:${(n3 / total) * 100}%;" title="Nivel 3"></div>` : ''}
      </div>
      <table style="width:50%;">
        <tr>
          <td><span style="display:inline-block;width:10px;height:10px;background:#fde68a;margin-right:8px;"></span>Nivel 1 (Aviso)</td>
          <td class="text-right"><strong>${n1}</strong></td>
          <td class="text-right">${total > 0 ? Math.round((n1 / total) * 100) : 0}%</td>
        </tr>
        <tr>
          <td><span style="display:inline-block;width:10px;height:10px;background:#fca5a5;margin-right:8px;"></span>Nivel 2 (Bloqueo Temporal)</td>
          <td class="text-right"><strong>${n2}</strong></td>
          <td class="text-right">${total > 0 ? Math.round((n2 / total) * 100) : 0}%</td>
        </tr>
        <tr>
          <td><span style="display:inline-block;width:10px;height:10px;background:#991b1b;margin-right:8px;"></span>Nivel 3 (Bloqueo Permanente)</td>
          <td class="text-right"><strong>${n3}</strong></td>
          <td class="text-right">${total > 0 ? Math.round((n3 / total) * 100) : 0}%</td>
        </tr>
      </table>

      <p style="margin-top:30px;font-size:9pt;color:var(--c-ink-light);">* Métrica basada en los registros actualmente mostrados en el sistema, afectada por los filtros activos si los hubiere.</p>
    `;
  }

  onReportCitizenChange(event: Event): void {
    this.reportCitizenId = (event.target as HTMLSelectElement).value || null;
  }
}
