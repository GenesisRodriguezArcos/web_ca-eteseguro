import { getReportFileName } from '../template/report-format';
import { buildAuditReport, buildPenalizedReport } from './penalties-report';

const FILTERS = [{ label: 'Filtros', value: 'Filtros de la tabla activos' }];

describe('penalties-report (REP6-20)', () => {
  it('sancionados: título, columnas, filas en el orden de la tabla y nombre de archivo', () => {
    const r = buildPenalizedReport(
      [
        {
          dni: '44444444',
          name: 'Ana Pérez',
          level: 2,
          reason: 'Falsa alarma',
          access: 'Bloqueado'
        }
      ],
      FILTERS
    );
    expect(r.title).toBe('Reporte de Ciudadanos Sancionados');
    expect(r.filters).toEqual(FILTERS);
    expect(r.columns.map((c) => c.title)).toEqual([
      'DNI',
      'Nombre completo',
      'Nivel',
      'Último motivo',
      'Acceso'
    ]);
    expect(r.columns.filter((c) => c.isStatus).map((c) => c.title)).toEqual(['Acceso']);
    expect(r.rows).toEqual([['44444444', 'Ana Pérez', 2, 'Falsa alarma', 'Bloqueado']]);
    expect(getReportFileName(r.documentName, 'pdf', '2026-10-21')).toBe(
      'Reporte_Ciudadanos_Sancionados_2026-10-21.pdf'
    );
  });

  it('auditoría: horizontal, fecha en formato común, sin fecha = «—» y nombre de archivo', () => {
    const date = new Date(2026, 9, 5, 14, 30).toISOString();
    const r = buildAuditReport(
      [
        {
          date: date,
          citizen: 'Ana Pérez',
          dni: '44444444',
          action: 'APLICADO',
          previousLevel: 0,
          newLevel: 1,
          reason: 'Spam'
        },
        {
          date: null,
          citizen: 'Luis Rojas',
          dni: '55555555',
          action: 'LEVANTADO',
          previousLevel: 1,
          newLevel: 0
        }
      ],
      []
    );
    expect(r.title).toBe('Registro de Auditoría de Moderación');
    expect(r.orientation).toBe('landscape');
    expect(r.columns.map((c) => c.title)).toEqual([
      'Fecha',
      'Ciudadano',
      'DNI',
      'Acción',
      'Nivel anterior',
      'Nivel nuevo',
      'Motivo'
    ]);
    expect(r.rows[0]).toEqual([
      '2026-10-05 14:30',
      'Ana Pérez',
      '44444444',
      'APLICADO',
      0,
      1,
      'Spam'
    ]);
    expect(r.rows[1][0]).toBe('—');
    expect(getReportFileName(r.documentName, 'xlsx', '2026-10-21')).toBe(
      'Reporte_Auditoria_Moderacion_2026-10-21.xlsx'
    );
  });
});
