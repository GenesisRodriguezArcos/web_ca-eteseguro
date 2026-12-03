/** Fila de una sección: qué se mide, cuántos hay y, si aplica, sobre qué total y qué significa. */
export interface IndicatorRow {
  indicator: string;
  total: number;
  /** Total de referencia para el porcentaje (vacío = la fila es el total de la sección). */
  base?: number;
  remark?: string;
}

export interface GeneralSection {
  title: string;
  /** Una línea que explica qué cubre la sección. */
  description: string;
  rows: IndicatorRow[];
}

export interface GeneralCard {
  label: string;
  value: number;
  note: string;
}

/** Reporte general ya interpretado: tarjetas, hallazgos en lenguaje llano y secciones por módulo. */
export interface GeneralReport {
  scope: string;
  cards: GeneralCard[];
  findings: string[];
  sections: GeneralSection[];
}

/** Datos crudos de cada módulo, tal como llegan de los servicios (solo los campos que se usan). */
export interface GeneralData {
  /** true = SUPER_ADMIN (todo PRS); false = una municipalidad. */
  isGlobal: boolean;
  scope: string;
  municipalities: { status?: string | null; type?: string | null }[];
  entities: { status?: string | null; estado?: string | null; entityType?: string | null }[];
  resources: { estadoDisponibilidad?: string | null; availability?: string | null }[];
  users: { estado?: string | null; entidadId?: string | null }[];
  penalties: {
    userId: string;
    newLevel: number;
    newLevelLabel?: string | null;
    action?: string | null;
    recordedAt: string;
  }[];
  incidents: {
    total: number;
    byStatus?: Record<string, number>;
    byType?: Record<string, number>;
    bySeverity?: Record<string, number>;
  } | null;
}

/** Código guardado a texto legible: `FUERA_DE_SERVICIO` -> `Fuera de servicio`. */
export function getReadable(code: string): string {
  const t = code.replace(/_/g, ' ').toLowerCase().trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** 3 sobre 4 -> "75 %"; sin base (o base 0) -> ''. */
export function getPercentage(n: number, base?: number): string {
  return base ? `${Math.round((n / base) * 100)} %` : '';
}

/** Cuenta los valores de un campo: una fila por valor, mayor primero; vacío = "Sin dato". */
export function getDistribution<T>(
  items: T[],
  field: (i: T) => string | null | undefined,
  prefix = ''
): IndicatorRow[] {
  const count = new Map<string, number>();
  items.forEach((i) => {
    const v = field(i);
    const k = v ? getReadable(v) : 'Sin dato';
    count.set(k, (count.get(k) ?? 0) + 1);
  });
  return [...count]
    .sort((a, b) => b[1] - a[1])
    .map(([k, n]) => ({ indicator: prefix + k, total: n, base: items.length }));
}

function mapToRows(
  map: Record<string, number> | undefined,
  base: number,
  prefix = ''
): IndicatorRow[] {
  return Object.entries(map ?? {})
    .sort((a, b) => b[1] - a[1])
    .map(([k, n]) => ({ indicator: prefix + getReadable(k), total: n, base }));
}

function countItems<T>(items: T[], f: (i: T) => boolean): number {
  return items.filter(f).length;
}
function matchesCode(v: string | null | undefined, ...codes: string[]): boolean {
  return codes.includes((v ?? '').toUpperCase());
}
/** Estados de incidente que ya no requieren atención. */
const CLOSED = /CERRAD|RESUELT|ARCHIV|FINALIZ|CANCEL|DESCART/i;
const SEVERE = /ALTA|ALTO|CRITIC|GRAVE/i;
function formatPlural(n: number, one: string, several: string): string {
  return `${n} ${n === 1 ? one : several}`;
}
function sumMatching(map: Record<string, number> | undefined, pattern: RegExp): number {
  return Object.entries(map ?? {})
    .filter(([k]) => pattern.test(k))
    .reduce((t, [, n]) => t + n, 0);
}

/** Convierte los datos de los módulos en el reporte: totales, desgloses con porcentaje y hallazgos legibles. */
export function buildGeneralReport(d: GeneralData): GeneralReport {
  const entityStatus = (e: GeneralData['entities'][number]) => e.status ?? e.estado;
  const resourceAvailability = (r: GeneralData['resources'][number]) =>
    r.estadoDisponibilidad ?? r.availability;

  const munTotal = d.municipalities.length;
  const activeMunicipalities = countItems(d.municipalities, (m) =>
    matchesCode(m.status, 'ACTIVA', 'ACTIVO')
  );
  const entTotal = d.entities.length;
  const activeEntities = countItems(d.entities, (e) =>
    matchesCode(entityStatus(e), 'ACTIVO', 'ACTIVA')
  );
  const recTotal = d.resources.length;
  const recDisp = countItems(d.resources, (r) =>
    matchesCode(resourceAvailability(r), 'DISPONIBLE')
  );
  const unavailableResources = countItems(d.resources, (r) =>
    matchesCode(resourceAvailability(r), 'MANTENIMIENTO', 'FUERA_DE_SERVICIO')
  );
  const usrTotal = d.users.length;
  const activeUsers = countItems(d.users, (u) => matchesCode(u.estado, 'ACTIVO'));
  const pendingUsers = countItems(d.users, (u) => matchesCode(u.estado, 'PENDIENTE_APROBACION'));
  const citizens = countItems(d.users, (u) => !u.entidadId);

  // Nivel vigente de cada usuario = el del último movimiento registrado.
  const last = new Map<string, GeneralData['penalties'][number]>();
  d.penalties.forEach((c) => {
    const prev = last.get(c.userId);
    if (!prev || c.recordedAt > prev.recordedAt) last.set(c.userId, c);
  });
  const current = [...last.values()].filter((c) => c.newLevel > 0);

  const inc = d.incidents;
  const incTotal = inc?.total ?? 0;
  const openIncidents = Math.max(0, incTotal - sumMatching(inc?.byStatus, CLOSED));
  const severeIncidents = sumMatching(inc?.bySeverity, SEVERE);
  const topType = Object.entries(inc?.byType ?? {}).sort((a, b) => b[1] - a[1])[0];

  const cards: GeneralCard[] = [
    ...(d.isGlobal
      ? [
          {
            label: 'Municipalidades activas',
            value: activeMunicipalities,
            note: `de ${munTotal} registradas`
          }
        ]
      : []),
    { label: 'Entidades activas', value: activeEntities, note: `de ${entTotal} registradas` },
    { label: 'Recursos disponibles', value: recDisp, note: `de ${recTotal} operativos` },
    { label: 'Incidentes abiertos', value: openIncidents, note: `de ${incTotal} registrados` },
    ...(d.isGlobal
      ? []
      : [{ label: 'Personal activo', value: activeUsers, note: `de ${usrTotal} registrados` }])
  ];

  const findings: string[] = [];
  if (d.isGlobal) {
    findings.push(
      munTotal
        ? `${activeMunicipalities} de ${formatPlural(munTotal, 'municipalidad registrada está activa', 'municipalidades registradas están activas')} (${getPercentage(activeMunicipalities, munTotal)}).`
        : 'Aún no hay municipalidades registradas en PRS.'
    );
  }
  findings.push(
    entTotal
      ? `${activeEntities} de ${formatPlural(entTotal, 'entidad de respuesta está activa', 'entidades de respuesta están activas')} (${getPercentage(activeEntities, entTotal)})` +
          (entTotal > activeEntities
            ? `; ${formatPlural(entTotal - activeEntities, 'no puede', 'no pueden')} atender emergencias.`
            : '.')
      : 'No hay entidades de respuesta registradas: las emergencias no pueden derivarse todavía.'
  );
  findings.push(
    recTotal
      ? `${recDisp} de ${formatPlural(recTotal, 'recurso operativo está disponible', 'recursos operativos están disponibles')} para despacho (${getPercentage(recDisp, recTotal)})` +
          (unavailableResources
            ? `; ${unavailableResources} en mantenimiento o fuera de servicio.`
            : '.')
      : 'No hay recursos operativos registrados (vehículos, equipos o personal de campo).'
  );
  if (incTotal) {
    findings.push(
      `Se registran ${formatPlural(incTotal, 'incidente', 'incidentes')}: ${openIncidents} siguen abiertos (${getPercentage(openIncidents, incTotal)})` +
        (severeIncidents ? ` y ${severeIncidents} son de gravedad alta o crítica.` : '.')
    );
    if (topType) {
      findings.push(
        `El tipo de emergencia más frecuente es "${getReadable(topType[0])}": ${formatPlural(topType[1], 'caso', 'casos')} (${getPercentage(topType[1], incTotal)} del total).`
      );
    }
  } else {
    findings.push('No se registran incidentes en el alcance del reporte.');
  }
  findings.push(
    current.length
      ? `${formatPlural(current.length, 'usuario tiene', 'usuarios tienen')} un castigo vigente por uso indebido de la app de alertas.`
      : 'Ningún usuario tiene un castigo vigente.'
  );
  if (pendingUsers) {
    findings.push(
      `${formatPlural(pendingUsers, 'solicitud de registro espera', 'solicitudes de registro esperan')} aprobación.`
    );
  }

  const sections: GeneralSection[] = [
    {
      title: d.isGlobal ? 'Municipalidades' : 'Municipalidad',
      description: d.isGlobal
        ? 'Gobiernos locales que usan PRS y su situación.'
        : 'Situación de la municipalidad del reporte.',
      rows: [
        { indicator: 'Total registradas', total: munTotal },
        ...getDistribution(d.municipalities, (m) => m.status, 'Estado: '),
        ...getDistribution(d.municipalities, (m) => m.type, 'Tipo: ')
      ]
    },
    {
      title: 'Entidades de respuesta',
      description:
        'Instituciones que atienden emergencias (bomberos, policía, serenazgo, salud, etc.).',
      rows: [
        { indicator: 'Total registradas', total: entTotal },
        ...getDistribution(d.entities, (e) => entityStatus(e), 'Estado: '),
        ...getDistribution(d.entities, (e) => e.entityType, 'Tipo: ')
      ]
    },
    {
      title: 'Recursos operativos',
      description: 'Vehículos, equipos y personal de campo, según su disponibilidad actual.',
      rows: [
        { indicator: 'Total registrados', total: recTotal },
        ...getDistribution(d.resources, (r) => resourceAvailability(r), 'Disponibilidad: ')
      ]
    },
    {
      title: d.isGlobal ? 'Usuarios' : 'Personal municipal',
      description: d.isGlobal
        ? 'Cuentas de ciudadanos y del personal de las entidades.'
        : 'Personas con acceso al panel de la municipalidad.',
      rows: [
        { indicator: d.isGlobal ? 'Total de cuentas' : 'Total de personal', total: usrTotal },
        ...(d.isGlobal
          ? [
              { indicator: 'Ciudadanos (app de alertas)', total: citizens, base: usrTotal },
              { indicator: 'Personal de entidades', total: usrTotal - citizens, base: usrTotal }
            ]
          : []),
        ...getDistribution(d.users, (u) => u.estado, 'Estado: ')
      ]
    },
    {
      title: 'Castigos',
      description:
        'Sanciones por alertas falsas o uso indebido; el nivel vigente es el del último movimiento.',
      rows: [
        {
          indicator: 'Usuarios con castigo vigente',
          total: current.length,
          base: last.size || undefined,
          remark: last.size
            ? `De ${formatPlural(last.size, 'usuario sancionado', 'usuarios sancionados')} alguna vez`
            : undefined
        },
        ...getDistribution(
          current,
          (c) => c.newLevelLabel || `Nivel ${c.newLevel}`,
          'Nivel vigente: '
        ),
        { indicator: 'Movimientos registrados', total: d.penalties.length },
        ...getDistribution(d.penalties, (c) => c.action, 'Movimiento: ')
      ]
    },
    {
      title: 'Incidentes',
      description: 'Emergencias registradas, por estado de atención, gravedad y tipo.',
      rows: [
        { indicator: 'Total registrados', total: incTotal },
        {
          indicator: 'Abiertos (requieren atención)',
          total: openIncidents,
          base: incTotal || undefined
        },
        ...mapToRows(inc?.byStatus, incTotal, 'Estado: '),
        ...mapToRows(inc?.bySeverity, incTotal, 'Gravedad: '),
        ...mapToRows(inc?.byType, incTotal, 'Tipo: ')
      ]
    }
  ];

  return { scope: d.scope, cards, findings, sections };
}
