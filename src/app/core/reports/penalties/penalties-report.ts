import { getIsoDateTime } from '../template/report-format';
import { ReportFilter, ReportTable } from '../template/report';

/** Contiene PII (DNI): solo roles con permiso de exportar (PermissionConstants.REPORTS_EXPORT). */
export interface PenalizedReportRow {
  dni: string;
  name: string;
  level: number;
  reason: string;
  access: string;
}

export interface AuditReportRow {
  date?: string | null;
  citizen: string;
  dni: string;
  action: string;
  previousLevel: number;
  newLevel: number;
  reason?: string | null;
}

/** Fuente: GET /api/auth/admin/users + GET /api/penalties (lista de sancionados en pantalla). */
export function buildPenalizedReport(
  rows: PenalizedReportRow[],
  filters: ReportFilter[]
): ReportTable {
  return {
    title: 'Reporte de Ciudadanos Sancionados',
    documentName: 'Reporte_Ciudadanos_Sancionados',
    sheet: 'Sancionados',
    filters: filters,
    columns: [
      { title: 'DNI', width: 22 },
      { title: 'Nombre completo', width: 50 },
      { title: 'Nivel', width: 16 },
      { title: 'Último motivo' },
      { title: 'Acceso', width: 22, isStatus: true }
    ],
    rows: rows.map((f) => [f.dni, f.name, f.level, f.reason, f.access])
  };
}

/** Fuente: GET /api/penalties/history (historial en pantalla). */
export function buildAuditReport(rows: AuditReportRow[], filters: ReportFilter[]): ReportTable {
  return {
    title: 'Registro de Auditoría de Moderación',
    documentName: 'Reporte_Auditoria_Moderacion',
    sheet: 'Auditoría',
    filters: filters,
    orientation: 'landscape',
    columns: [
      { title: 'Fecha', width: 32 },
      { title: 'Ciudadano', width: 50 },
      { title: 'DNI', width: 22 },
      { title: 'Acción', width: 26, isStatus: true },
      { title: 'Nivel anterior', width: 24 },
      { title: 'Nivel nuevo', width: 24 },
      { title: 'Motivo' }
    ],
    rows: rows.map((f) => [
      getIsoDateTime(f.date),
      f.citizen,
      f.dni,
      f.action,
      f.previousLevel,
      f.newLevel,
      f.reason
    ])
  };
}
