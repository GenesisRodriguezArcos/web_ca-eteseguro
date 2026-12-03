import { MaintenanceOrderDetail } from '../../models/maintenance-order';
import { getIsoDateTime } from '../template/report-format';
import { ReportCell, ReportColumn, ReportFilter, ReportTable } from '../template/report';

export const FLEET_REPORT = {
  TITLE_DETAIL: 'Ficha Técnica de Orden de Mantenimiento',
  DOCUMENT_DETAIL: 'Reporte_Orden_Mantenimiento',
  DETAIL_COLUMNS: [
    { title: 'Campo', width: 50 },
    { title: 'Detalle Registrado', width: 132 }
  ] as ReportColumn[]
} as const;

export interface FleetReportRow {
  orderCode: string;
  resourcePlate: string;
  maintenanceType: string;
  priority: string;
  orderStatus: string;
  failureReason: string;
  reportedMileage: number | string;
  workshopName: string;
  mechanicInCharge: string;
  estimatedCost: number | string;
  finalCost: number | string;
  createdAt: string;
}

export interface FleetReportFilters {
  status: string;
  priority: string;
  search: string;
}

export function formatOrderStatus(status?: string | null): string {
  switch (status) {
    case 'REGISTRADA':
    case 'REGISTERED':
      return 'Registrada';
    case 'EN_DIAGNOSTICO':
    case 'IN_DIAGNOSIS':
      return 'En Diagnóstico';
    case 'EN_TALLER':
    case 'IN_WORKSHOP':
      return 'En Taller';
    case 'EN_CONTROL_CALIDAD':
    case 'QUALITY_CONTROL':
      return 'Control Calidad';
    case 'FINALIZADA':
    case 'COMPLETED':
      return 'Completada / Alta';
    case 'CANCELADA':
    case 'CANCELLED':
      return 'Cancelada';
    default:
      return status || '—';
  }
}

export function formatOrderPriority(priority?: string | null): string {
  switch (priority) {
    case 'BAJA':
    case 'LOW':
      return 'Baja';
    case 'MEDIA':
    case 'MEDIUM':
      return 'Media';
    case 'ALTA':
    case 'HIGH':
      return 'Alta';
    case 'CRITICA':
    case 'CRITICAL':
      return 'Crítica';
    default:
      return priority || '—';
  }
}

export function formatMaintenanceType(type?: string | null): string {
  switch (type) {
    case 'PREVENTIVO':
    case 'PREVENTIVE':
      return 'Preventivo';
    case 'CORRECTIVO':
    case 'CORRECTIVE':
      return 'Correctivo';
    case 'CORRECTIVO_ACCIDENTE':
    case 'CORRECTIVE_ACCIDENT':
      return 'Por Siniestro / Accidente';
    case 'INSPECCION_REGLAMENTARIA':
    case 'REGULATORY_INSPECTION':
      return 'Revisión Técnica';
    default:
      return type || '—';
  }
}

export function getFleetOrderCode(order: MaintenanceOrderDetail): string {
  return order.orderCode || order.id || 'SIN_CODIGO';
}

export function getFleetOrderFilters(order: MaintenanceOrderDetail): ReportFilter[] {
  return [
    { label: 'Código de Orden', value: getFleetOrderCode(order) },
    { label: 'Vehículo / Placa', value: order.resourcePlate || '—' }
  ];
}

export function buildFleetOrderGeneralRows(order: MaintenanceOrderDetail): ReportCell[][] {
  return [
    ['Código de orden', order.orderCode || '—'],
    ['Placa / Código vehicular', order.resourcePlate || '—'],
    ['Tipo de mantenimiento', formatMaintenanceType(order.maintenanceType)],
    ['Prioridad operativa', formatOrderPriority(order.priority)],
    ['Estado actual', formatOrderStatus(order.orderStatus)],
    ['Motivo de avería / requerimiento', order.failureReason || '—'],
    ['Kilometraje al ingreso', order.reportedMileage != null ? `${order.reportedMileage} km` : '—'],
    ['DNI reportante', order.reportedByDni || '—'],
    ['Incidente vinculado', order.incidentId || 'Ninguno'],
    ['Observaciones / Bitácora', order.remarks || 'Sin observaciones'],
    ['Fecha de registro', order.createdAt ? getIsoDateTime(order.createdAt) : '—'],
    ['Última actualización', order.updatedAt ? getIsoDateTime(order.updatedAt) : '—']
  ];
}

export function buildFleetOrderWorkshopRows(order: MaintenanceOrderDetail): ReportCell[][] {
  const ws = order.workshopDetail;
  if (!ws) {
    return [['Estado de taller', 'Pendiente de asignación de taller mecánico']];
  }
  return [
    ['Nombre / Razón social del taller', ws.workshopName || '—'],
    ['RUC del taller', ws.workshopRuc || '—'],
    ['Mecánico responsable', ws.mechanicInCharge || '—'],
    ['Teléfono de contacto', ws.contactPhone || '—'],
    ['Dirección del taller', ws.workshopAddress || '—'],
    [
      'Presupuesto estimado',
      ws.estimatedCost != null && ws.estimatedCost !== 0 ? `S/. ${ws.estimatedCost}` : '—'
    ],
    [
      'Costo final facturado',
      ws.finalCost != null && ws.finalCost !== 0 ? `S/. ${ws.finalCost}` : '—'
    ],
    [
      'Fecha estimada de entrega',
      ws.estimatedDeliveryDate ? getIsoDateTime(ws.estimatedDeliveryDate) : '—'
    ],
    ['Diagnóstico preliminar / tareas', ws.initialDiagnosis || '—']
  ];
}

export function buildFleetOrderDischargeRows(order: MaintenanceOrderDetail): ReportCell[][] {
  const td = order.technicalDischargeReport;
  if (!td) {
    return [['Estado de alta técnica', 'La orden aún no cuenta con acta de alta técnica']];
  }
  return [
    ['Dictamen técnico de conformidad', td.technicalVerdict || '—'],
    ['Pruebas efectuadas', td.testsPerformed || '—'],
    ['Kilometraje de salida', td.exitMileage != null ? `${td.exitMileage} km` : '—'],
    [
      'Costo final facturado',
      order.workshopDetail?.finalCost != null ? `S/. ${order.workshopDetail.finalCost}` : '—'
    ],
    ['Aprobado por (DNI)', td.approvedByDni || '—'],
    ['Fecha de alta técnica', td.dischargeDate ? getIsoDateTime(td.dischargeDate) : '—'],
    ['Observaciones de alta', td.remarks || '—'],
    ['Evidencia / Acta adjunta', td.mediaUrl || '—']
  ];
}

export function buildFleetReport(rows: FleetReportRow[], filters: FleetReportFilters): ReportTable {
  return {
    title: 'Reporte de Mantenimiento de Flota Vehicular',
    documentName: 'Reporte_Mantenimiento_Flota',
    orientation: 'landscape',
    sheet: 'Órdenes de Mantenimiento',
    filters: [
      { label: 'Estado', value: filters.status },
      { label: 'Prioridad', value: filters.priority },
      { label: 'Búsqueda', value: filters.search || '—' }
    ],
    columns: [
      { title: 'Código Orden', width: 26 },
      { title: 'Placa', width: 20 },
      { title: 'Tipo', width: 22 },
      { title: 'Prioridad', width: 18 },
      { title: 'Estado', width: 24, isStatus: true },
      { title: 'Motivo / Avería', width: 45 },
      { title: 'Km Inicial', width: 18 },
      { title: 'Taller Asignado', width: 32 },
      { title: 'Mecánico Responsable', width: 28 },
      { title: 'Costo Final', width: 20 },
      { title: 'Fecha Registro', width: 25 }
    ],
    rows: rows.map((f) => [
      f.orderCode || '—',
      f.resourcePlate || '—',
      f.maintenanceType || '—',
      f.priority || '—',
      f.orderStatus || '—',
      f.failureReason || '—',
      f.reportedMileage !== null && f.reportedMileage !== undefined
        ? String(f.reportedMileage)
        : '—',
      f.workshopName || '—',
      f.mechanicInCharge || '—',
      f.finalCost ? `S/. ${f.finalCost}` : f.estimatedCost ? `Est. S/. ${f.estimatedCost}` : '—',
      f.createdAt || '—'
    ])
  };
}
