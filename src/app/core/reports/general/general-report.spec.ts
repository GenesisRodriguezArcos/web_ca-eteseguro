import { GeneralData, buildGeneralReport, getDistribution, getPercentage } from './general-report';

const base: GeneralData = {
  isGlobal: false,
  scope: 'Municipalidad Provincial de Cañete',
  municipalities: [{ status: 'ACTIVA', type: 'PROVINCIAL' }],
  entities: [
    { status: 'ACTIVO', entityType: 'BOMBEROS' },
    { status: 'INACTIVO', entityType: 'POLICIA' }
  ],
  resources: [{ estadoDisponibilidad: 'DISPONIBLE' }, { estadoDisponibilidad: 'MANTENIMIENTO' }],
  users: [
    { estado: 'ACTIVO', entidadId: null },
    { estado: 'INACTIVO', entidadId: null }
  ],
  penalties: [
    {
      userId: 'u1',
      newLevel: 1,
      newLevelLabel: 'Advertencia',
      action: 'APLICAR',
      recordedAt: '2026-10-01'
    },
    {
      userId: 'u1',
      newLevel: 0,
      newLevelLabel: 'Sin castigo',
      action: 'LEVANTAR',
      recordedAt: '2026-10-02'
    },
    {
      userId: 'u2',
      newLevel: 2,
      newLevelLabel: 'Suspensión',
      action: 'APLICAR',
      recordedAt: '2026-10-03'
    }
  ],
  incidents: {
    total: 4,
    byStatus: { EN_ATENCION: 3, CERRADO: 1 },
    bySeverity: { ALTA: 2, BAJA: 2 },
    byType: { INCENDIO: 3, ROBO: 1 }
  }
};

describe('general-reporte', () => {
  it('distribucion: agrupa por valor, mayor primero, vacío como Sin dato, con base para el %', () => {
    expect(
      getDistribution(
        [{ e: 'FUERA_DE_SERVICIO' }, { e: 'FUERA_DE_SERVICIO' }, { e: '' }],
        (x) => x.e,
        'Estado: '
      )
    ).toEqual([
      { indicator: 'Estado: Fuera de servicio', total: 2, base: 3 },
      { indicator: 'Estado: Sin dato', total: 1, base: 3 }
    ]);
    expect(getPercentage(3, 4)).toBe('75 %');
    expect(getPercentage(3, 0)).toBe('');
  });

  it('lee el estado de las entidades desde `status` (antes salía "Sin dato")', () => {
    const entitiesSection = buildGeneralReport(base).sections.find(
      (s) => s.title === 'Entidades de respuesta'
    )!;
    expect(entitiesSection.rows.map((f) => f.indicator)).toContain('Estado: Activo');
    expect(entitiesSection.rows.map((f) => f.indicator)).not.toContain('Estado: Sin dato');
  });

  it('tarjetas y hallazgos interpretan los datos: abiertos, vigentes y tipo más frecuente', () => {
    const r = buildGeneralReport(base);
    expect(r.cards.map((t) => [t.label, t.value])).toEqual([
      ['Entidades activas', 1],
      ['Recursos disponibles', 1],
      ['Incidentes abiertos', 3],
      ['Personal activo', 1]
    ]);
    expect(r.findings).toContain(
      '1 de 2 entidades de respuesta están activas (50 %); 1 no puede atender emergencias.'
    );
    expect(
      r.findings.some((h) =>
        h.includes('3 siguen abiertos (75 %) y 2 son de gravedad alta o crítica')
      )
    ).toBeTrue();
    expect(r.findings.some((h) => h.includes('"Incendio": 3 casos (75 % del total)'))).toBeTrue();
    // u1 levantó su castigo: solo u2 sigue vigente.
    expect(r.findings).toContain(
      '1 usuario tiene un castigo vigente por uso indebido de la app de alertas.'
    );
  });

  it('SUPER_ADMIN: tarjeta de municipalidades y desglose ciudadanos / personal', () => {
    const r = buildGeneralReport({ ...base, isGlobal: true, scope: 'Todas las municipalidades' });
    expect(r.cards[0]).toEqual({
      label: 'Municipalidades activas',
      value: 1,
      note: 'de 1 registradas'
    });
    const usersSection = r.sections.find((s) => s.title === 'Usuarios')!;
    expect(
      usersSection.rows.find((f) => f.indicator === 'Ciudadanos (app de alertas)')?.total
    ).toBe(2);
  });
});
