import { getReportFileName } from '../template/report-format';
import { buildUsersReport } from './users-report';

const ROW = {
  name: 'Ana Peña',
  dni: '01111111',
  role: 'Operador',
  phone: '987654321',
  email: 'ana@vg.pe',
  status: 'ACTIVO'
};
const ALL = { status: 'Todos', search: '' };

describe('users-report (REP6-20)', () => {
  it('ciudadanos: título, columnas sin rol, filas en el orden de la tabla y nombre de archivo', () => {
    const r = buildUsersReport(
      'citizens',
      [{ ...ROW, createdAt: new Date(2026, 9, 5, 9, 15).toISOString() }],
      ALL
    );
    expect(r.title).toBe('Reporte de Ciudadanos Registrados');
    expect(r.orientation).toBe('landscape');
    expect(r.columns.map((c) => c.title)).toEqual([
      'Nombre completo',
      'DNI',
      'Teléfono',
      'Correo',
      'Estado',
      'Registrado'
    ]);
    expect(r.columns.filter((c) => c.isStatus).map((c) => c.title)).toEqual(['Estado']);
    expect(r.rows).toEqual([
      ['Ana Peña', '01111111', '987654321', 'ana@vg.pe', 'ACTIVO', '2026-10-05 09:15']
    ]);
    expect(r.filters).toEqual([
      { label: 'Estado', value: 'Todos' },
      { label: 'Búsqueda', value: '' }
    ]);
    expect(getReportFileName(r.documentName, 'pdf', '2026-10-21')).toBe(
      'Reporte_Ciudadanos_2026-10-21.pdf'
    );
  });

  it('personal de entidad: columna de rol, entidad en la cabecera y sin fecha = «—»', () => {
    const r = buildUsersReport(
      'entity',
      [ROW],
      { status: 'Activos', search: 'ana' },
      'Serenazgo Cañete'
    );
    expect(r.title).toBe('Reporte de Personal de Entidad');
    expect(r.columns.map((c) => c.title)).toEqual([
      'Nombre completo',
      'DNI',
      'Rol',
      'Teléfono',
      'Correo',
      'Estado',
      'Registrado'
    ]);
    expect(r.rows).toEqual([
      ['Ana Peña', '01111111', 'Operador', '987654321', 'ana@vg.pe', 'ACTIVO', '—']
    ]);
    expect(r.filters![0]).toEqual({ label: 'Entidad', value: 'Serenazgo Cañete' });
    expect(getReportFileName(r.documentName, 'xlsx', '2026-10-21')).toBe(
      'Reporte_Personal_Entidad_2026-10-21.xlsx'
    );
  });

  it('personal municipal: título y nombre de archivo propios', () => {
    const r = buildUsersReport('municipal', [ROW], ALL);
    expect(r.title).toBe('Reporte de Personal Municipal');
    expect(r.rows[0].length).toBe(r.columns.length);
    expect(getReportFileName(r.documentName, 'pdf', '2026-10-21')).toBe(
      'Reporte_Personal_Municipal_2026-10-21.pdf'
    );
  });
});
