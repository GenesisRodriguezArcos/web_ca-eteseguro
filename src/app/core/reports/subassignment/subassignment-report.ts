import { getIsoDateTime } from '../template/report-format';
import { ReportTable } from '../template/report';

/**
 * Fila de reporte de subasignaciones (asignaciones de patrullaje).
 * Representa la información ya resuelta (nombres de recurso, entidad)
 * tal como se ve en la pantalla de asignaciones de patrullaje.
 *
 * Incluye información de recursos y entidades destino.
 */
export interface SubassignmentReportRow {
  // Identificador del recurso
  resource: string;

  // Entidad destino de la asignación
  destinationEntity: string;

  // Turno asignado
  shift: string;

  // Estado de la asignación
  status: string;

  // Fechas de vigencia
  start?: string | null;
  end?: string | null;

  // Auditoría
  assignedBy?: string | null;

  // Información adicional
  remarks?: string | null;
}

/**
 * Filtros aplicados al reporte.
 */
export interface SubassignmentReportFilters {
  status: string;
}

/**
 * Genera la configuración del reporte de asignaciones de patrullaje.
 *
 * Según estándar oficial (estandar-reports/02-formatos/formatos-reporte.md):
 *
 * PDF:
 * - Orientación landscape A4
 * - Encabezado: Banda REPORT_HEADER_COLOR con logo, institución, título, fecha ISO
 * - Cuerpo: autoTable tema striped, cabecera REPORT_HEADER_COLOR
 * - Pie: "Cañete Seguro · Sistema de Gestión de Seguridad Ciudadana" + REPORT_PDF_FOOTER
 * - Fechas: YYYY-MM-DD HH:mm
 * - Vacíos: "—"
 * - Nombre: Reporte_Asignaciones_Patrullaje_{YYYY-MM-DD}.pdf
 *
 * XLSX:
 * - Motor: exceljs (actualmente usa SheetJS, pendiente migración)
 * - Hoja 1 "Asignaciones de Patrullaje": fila 1 negrita, texto blanco sobre REPORT_HEADER_COLOR, fija con autofiltro
 * - Hoja 2 "Resumen": institución, título, fecha, autor, total, filtros
 * - Fechas: YYYY-MM-DD HH:mm
 * - Vacíos: celda vacía
 * - Nombre: Reporte_Asignaciones_Patrullaje_{YYYY-MM-DD}.xlsx
 *
 * @param filas - Array de subasignaciones con datos ya resueltos
 * @param filtros - Filtros aplicados (estado)
 * @returns Configuración del reporte
 *
 * Fuente: GET /api/v1/subassignments (vg-ms-subasignacion)
 */
export function buildSubassignmentsReport(
  rows: SubassignmentReportRow[],
  filters: SubassignmentReportFilters
): ReportTable {
  return {
    title: 'Reporte de Asignaciones de Patrullaje',
    documentName: 'Reporte_Asignaciones_Patrullaje',
    orientation: 'landscape',
    sheet: 'Asignaciones de Patrullaje',
    filters: [{ label: 'Estado', value: filters.status || '—' }],
    columns: [
      { title: 'N°', width: 9 },
      { title: 'Recurso', width: 28 },
      { title: 'Entidad Destino', width: 40 },
      { title: 'Turno', width: 20 },
      { title: 'Estado', width: 20, isStatus: true },
      { title: 'Fecha Inicio', width: 28 },
      { title: 'Fecha Fin', width: 28 },
      { title: 'Asignado Por', width: 30 },
      { title: 'Observaciones', width: 40 }
    ],
    rows: rows.map((f, i) => [
      i + 1,
      f.resource || '—',
      f.destinationEntity || '—',
      f.shift || '—',
      f.status || '—',
      getIsoDateTime(f.start),
      getIsoDateTime(f.end),
      f.assignedBy || '—',
      f.remarks || '—'
    ])
  };
}
