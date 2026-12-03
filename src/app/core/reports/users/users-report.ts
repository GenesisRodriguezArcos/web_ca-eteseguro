import { getIsoDateTime } from '../template/report-format';
import { ReportColumn, ReportTable } from '../template/report';

/** Nivel jerárquico de quien exporta: cada uno ve (y exporta) solo su alcance. */
export type UserScope = 'citizens' | 'municipal' | 'entity';

/** Contiene PII (DNI, contacto): solo roles con permiso de exportar (PermissionConstants.REPORTS_EXPORT). */
export interface UserReportRow {
  name: string;
  dni: string;
  role?: string;
  phone?: string | null;
  email?: string | null;
  status: string;
  createdAt?: string | null;
}

export interface UserReportFilters {
  status: string;
  search: string;
}

const SCOPES: Record<UserScope, { title: string; documentName: string; sheet: string }> = {
  citizens: {
    title: 'Reporte de Ciudadanos Registrados',
    documentName: 'Reporte_Ciudadanos',
    sheet: 'Ciudadanos'
  },
  municipal: {
    title: 'Reporte de Personal Municipal',
    documentName: 'Reporte_Personal_Municipal',
    sheet: 'Personal'
  },
  entity: {
    title: 'Reporte de Personal de Entidad',
    documentName: 'Reporte_Personal_Entidad',
    sheet: 'Personal'
  }
};

/**
 * Fuente: GET /api/auth/admin/users (SUPER_ADMIN, ciudadanos) o el listado de personal de la
 * municipalidad/entidad del JWT. `institucion` = nombre de la entidad o municipalidad del personal.
 */
export function buildUsersReport(
  scope: UserScope,
  rows: UserReportRow[],
  filters: UserReportFilters,
  institution?: string
): ReportTable {
  const hasRole = scope !== 'citizens';
  const columns: ReportColumn[] = [
    { title: 'Nombre completo', width: 50 },
    { title: 'DNI', width: 22 },
    ...(hasRole ? [{ title: 'Rol', width: 36 }] : []),
    { title: 'Teléfono', width: 26 },
    { title: 'Correo' },
    { title: 'Estado', width: 22, isStatus: true },
    { title: 'Registrado', width: 30 }
  ];
  return {
    ...SCOPES[scope],
    orientation: 'landscape',
    filters: [
      ...(institution
        ? [{ label: scope === 'municipal' ? 'Municipalidad' : 'Entidad', value: institution }]
        : []),
      { label: 'Estado', value: filters.status },
      { label: 'Búsqueda', value: filters.search }
    ],
    columns: columns,
    rows: rows.map((f) => [
      f.name,
      f.dni,
      ...(hasRole ? [f.role] : []),
      f.phone,
      f.email,
      f.status,
      getIsoDateTime(f.createdAt)
    ])
  };
}
