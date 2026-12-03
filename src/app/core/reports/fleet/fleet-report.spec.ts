import {
  FleetReportRow,
  FleetReportFilters,
  buildFleetOrderDischargeRows,
  buildFleetOrderGeneralRows,
  buildFleetOrderWorkshopRows,
  getFleetOrderFilters,
  buildFleetReport
} from './fleet-report';

const MOCK_ROWS: FleetReportRow[] = [
  {
    orderCode: 'ORD-2026-001',
    resourcePlate: 'EUA-402',
    maintenanceType: 'Correctivo Urgente',
    priority: 'ALTA',
    orderStatus: 'EN_TALLER',
    failureReason: 'Falla en el sistema de frenos ABS',
    reportedMileage: 85200,
    workshopName: 'Taller Central San Vicente',
    mechanicInCharge: 'Ing. Carlos Mendoza',
    estimatedCost: 1500,
    finalCost: '',
    createdAt: '2026-10-25 14:00'
  },
  {
    orderCode: 'ORD-2026-002',
    resourcePlate: 'POL-105',
    maintenanceType: 'Preventivo Programado',
    priority: 'MEDIA',
    orderStatus: 'FINALIZADA',
    failureReason: 'Mantenimiento de 50,000 km',
    reportedMileage: 50120,
    workshopName: 'Taller Municipal',
    mechanicInCharge: 'Téc. Luis Ramos',
    estimatedCost: 800,
    finalCost: 750,
    createdAt: '2026-10-24 09:30'
  }
];

const MOCK_FILTERS: FleetReportFilters = {
  status: 'TODOS',
  priority: 'TODAS',
  search: ''
};

describe('fleet-report model', () => {
  it('genera la estructura correcta de ReporteTabla', () => {
    const report = buildFleetReport(MOCK_ROWS, MOCK_FILTERS);
    expect(report.title).toBe('Reporte de Mantenimiento de Flota Vehicular');
    expect(report.documentName).toBe('Reporte_Mantenimiento_Flota');
    expect(report.orientation).toBe('landscape');
    expect(report.sheet).toBe('Órdenes de Mantenimiento');
  });

  it('incluye los filtros configurados', () => {
    const report = buildFleetReport(MOCK_ROWS, {
      status: 'EN_TALLER',
      priority: 'ALTA',
      search: 'EUA-402'
    });
    expect(report.filters?.length).toBe(3);
    expect(report.filters?.find((f) => f.label === 'Estado')?.value).toBe('EN_TALLER');
    expect(report.filters?.find((f) => f.label === 'Prioridad')?.value).toBe('ALTA');
    expect(report.filters?.find((f) => f.label === 'Búsqueda')?.value).toBe('EUA-402');
  });

  it('define las columnas requeridas con columna estado habilitada', () => {
    const report = buildFleetReport(MOCK_ROWS, MOCK_FILTERS);
    expect(report.columns.length).toBe(11);
    const statusColumn = report.columns.find((c) => c.title === 'Estado');
    expect(statusColumn?.isStatus).toBeTrue();
  });

  it('mapea correctamente las filas formateando costos y campos vacíos', () => {
    const report = buildFleetReport(MOCK_ROWS, MOCK_FILTERS);
    expect(report.rows.length).toBe(2);

    // Fila 1: Costo estimado
    const firstRow = report.rows[0];
    expect(firstRow[0]).toBe('ORD-2026-001');
    expect(firstRow[1]).toBe('EUA-402');
    expect(firstRow[4]).toBe('EN_TALLER');
    expect(firstRow[9]).toBe('Est. S/. 1500');

    // Fila 2: Costo final facturado
    const secondRow = report.rows[1];
    expect(secondRow[0]).toBe('ORD-2026-002');
    expect(secondRow[9]).toBe('S/. 750');
  });

  it('maneja filas con valores nulos o vacíos usando guiones', () => {
    const emptyRow: FleetReportRow = {
      orderCode: '',
      resourcePlate: '',
      maintenanceType: '',
      priority: '',
      orderStatus: '',
      failureReason: '',
      reportedMileage: '',
      workshopName: '',
      mechanicInCharge: '',
      estimatedCost: '',
      finalCost: '',
      createdAt: ''
    };
    const report = buildFleetReport([emptyRow], MOCK_FILTERS);
    expect(report.rows[0][0]).toBe('—');
    expect(report.rows[0][1]).toBe('—');
    expect(report.rows[0][9]).toBe('—');
  });

  it('construye las filas de detalle individual para una orden de mantenimiento', () => {
    const detail = {
      id: 'ord-1',
      orderCode: 'ORD-2026-010',
      resourceId: 'res-1',
      resourcePlate: 'EUA-999',
      entityId: 'ent-1',
      maintenanceType: 'CORRECTIVO' as const,
      orderStatus: 'EN_TALLER' as const,
      priority: 'ALTA' as const,
      failureReason: 'Revisión de embrague',
      reportedMileage: 45000,
      workshopDetail: {
        workshopName: 'Taller Sur',
        mechanicInCharge: 'Juan Pérez',
        estimatedCost: 950
      }
    };

    const filters = getFleetOrderFilters(detail);
    expect(filters.length).toBe(2);
    expect(filters[0].value).toBe('ORD-2026-010');

    const generalRows = buildFleetOrderGeneralRows(detail);
    expect(generalRows.find((r) => r[0] === 'Código de orden')?.[1]).toBe('ORD-2026-010');

    const workshopRows = buildFleetOrderWorkshopRows(detail);
    expect(workshopRows.find((r) => r[0] === 'Nombre / Razón social del taller')?.[1]).toBe(
      'Taller Sur'
    );

    const dischargeRows = buildFleetOrderDischargeRows(detail);
    expect(dischargeRows[0][1]).toContain('aún no cuenta con acta');
  });
});
