/** Vista de castigo desde vg-ms-castigos (ya no embebido en db_auth). */
export interface PenaltySystem {
  nivel_castigo?: number;
  advertencias_acumuladas?: number;
  fecha_fin_bloqueo_temporal?: string | null;
  isPermanentlySuspended?: boolean;
  motivo_ultimo_castigo?: string | null;
}

export interface AdminUser {
  id: string;
  dni: string;
  nombres: string;
  apellidos: string;
  telefono?: string | null;
  email?: string | null;
  rolesIds?: string[];
  /** Nombres de rol (vg-ms-usuarios los envía en el listado de personal). */
  roles?: string[] | null;
  entidadId?: string | null;
  estado: string;
  /** @deprecated Los castigos viven en vg-ms-castigos; usar CastigoResponse del API. */
  sistemaCastigos?: PenaltySystem | null;
  creadoEn?: string;
  fotoPerfilUrl?: string | null;
  fotoPerfilPublicId?: string | null;
  verificacionLivenessEstado?: string | null;
  verificacionReniecEstado?: string | null;
  registroSolicitadoEn?: string | null;
  registroRevisadoEn?: string | null;
  registroRevisadoPor?: string | null;
  registroRechazoMotivo?: string | null;
}

/** GET /entity/users/lookup: ¿el DNI ya está registrado? */
export interface ExistingStaff {
  hasExistingUser: boolean;
  isAlreadyStaff: boolean;
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  email: string | null;
}

export interface AdminCreateUserRequest {
  dni: string;
  /** Solo para usuarios nuevos; a un DNI existente únicamente se le agrega el rol. */
  password?: string;
  firstName: string;
  lastName: string;
  phone?: string;
  email?: string;
  roleIds?: string[];
  entityId?: string | null;
}

export interface AdminUpdateUserRequest {
  firstName?: string;
  lastName?: string;
  phone?: string;
  email?: string;
  roleIds?: string[];
  entityId?: string | null;
}

export interface PenaltyResponse {
  usuarioId: string;
  dni: string;
  nivelCastigo: number;
  nivelEtiqueta: string;
  proximoNivel: number | null;
  proximoNivelEtiqueta: string | null;
  advertenciasAcumuladas: number;
  fechaFinBloqueoTemporal: string | null;
  isPermanentlySuspended: boolean;
  motivoUltimoCastigo: string | null;
  isBlockActive: boolean;
  hasAccess: boolean;
  /** Saga: falta confirmar ACTIVO/SUSPENDIDO en vg-ms-usuarios. */
  isSyncPending?: boolean;
  syncEstadoUsuario?: string | null;
  syncIntentos?: number;
}

/** Body de POST /api/auth/admin/users/{id}/penalty (vg-ms-castigos, JSON en inglés). */
export interface ApplyPenaltyRequest {
  reason: string;
  blockHours?: number;
}

/** Entrada del historial de vg-ms-castigos (JSON en inglés). */
export interface PenaltyHistoryEntry {
  id: string;
  userId: string;
  dni: string;
  fullName: string;
  action: 'APLICAR' | 'ACTUALIZAR' | 'LEVANTAR' | 'SYNC_COMPLETADA' | 'SYNC_FALLIDA';
  previousLevel: number;
  newLevel: number;
  previousLevelLabel: string;
  newLevelLabel: string;
  reason: string;
  recordedAt: string;
  /** Origen del castigo (null en historial antiguo o castigo manual de administración). */
  municipalidadId?: string | null;
  entidadId?: string | null;
  incidenteId?: string | null;
  alertaId?: string | null;
  appliedBy?: string | null;
}

export const PENALTY_LEVEL = {
  SIN_CASTIGO: 0,
  AVISO: 1,
  BLOQUEO_TEMPORAL: 2,
  BLOQUEO_PERMANENTE: 3
} as const;

/** Acepta snake_case o camelCase desde el API. */
export function normalizePenaltySystem(
  raw?: PenaltySystem | Record<string, unknown> | null
): PenaltySystem | null {
  if (!raw || typeof raw !== 'object') return null;
  const sc = raw as Record<string, unknown>;
  return {
    nivel_castigo: Number(sc['nivel_castigo'] ?? sc['nivelCastigo'] ?? 0),
    advertencias_acumuladas: Number(
      sc['advertencias_acumuladas'] ?? sc['advertenciasAcumuladas'] ?? 0
    ),
    fecha_fin_bloqueo_temporal: (sc['fecha_fin_bloqueo_temporal'] ??
      sc['fechaFinBloqueoTemporal'] ??
      null) as string | null,
    isPermanentlySuspended: Boolean(
      sc['isPermanentlySuspended'] ??
      sc['suspendido_permanente'] ??
      sc['suspendidoPermanente'] ??
      sc['permanentlySuspended'] ??
      false
    ),
    motivo_ultimo_castigo: (sc['motivo_ultimo_castigo'] ?? sc['motivoUltimoCastigo'] ?? null) as
      string | null
  };
}

export function resolvePenaltyLevel(sc?: PenaltySystem | null): number {
  if (!sc) return PENALTY_LEVEL.SIN_CASTIGO;
  if ((sc.nivel_castigo ?? 0) > 0) return sc.nivel_castigo!;
  if (sc.isPermanentlySuspended) return PENALTY_LEVEL.BLOQUEO_PERMANENTE;
  if (sc.fecha_fin_bloqueo_temporal && new Date(sc.fecha_fin_bloqueo_temporal) > new Date()) {
    return PENALTY_LEVEL.BLOQUEO_TEMPORAL;
  }
  if ((sc.advertencias_acumuladas ?? 0) > 0) return PENALTY_LEVEL.AVISO;
  return PENALTY_LEVEL.SIN_CASTIGO;
}

export function getPenaltyLevelLabel(level: number): string {
  switch (level) {
    case PENALTY_LEVEL.AVISO:
      return 'Aviso';
    case PENALTY_LEVEL.BLOQUEO_TEMPORAL:
      return 'Bloqueo temporal';
    case PENALTY_LEVEL.BLOQUEO_PERMANENTE:
      return 'Bloqueo permanente';
    default:
      return 'Sin castigo';
  }
}

export function getUserFullName(u: AdminUser): string {
  return [u.nombres, u.apellidos].filter(Boolean).join(' ').trim() || u.dni;
}

export function isPenaltyBlockActive(sc?: PenaltySystem | null, level?: number): boolean {
  const n = level ?? resolvePenaltyLevel(sc);
  if (n === PENALTY_LEVEL.BLOQUEO_PERMANENTE) return true;
  if (n === PENALTY_LEVEL.BLOQUEO_TEMPORAL && sc?.fecha_fin_bloqueo_temporal) {
    return new Date(sc.fecha_fin_bloqueo_temporal) > new Date();
  }
  return false;
}

function getNextPenaltyLevel(level: number): { codigo: number; etiqueta: string } | null {
  if (level >= PENALTY_LEVEL.BLOQUEO_PERMANENTE) return null;
  const code = level === PENALTY_LEVEL.SIN_CASTIGO ? PENALTY_LEVEL.AVISO : level + 1;
  return { codigo: code, etiqueta: getPenaltyLevelLabel(code) };
}

/** Convierte la respuesta del microservicio de castigos al formato legado. */
export function toPenaltySystem(c: PenaltyResponse): PenaltySystem {
  return {
    nivel_castigo: c.nivelCastigo,
    advertencias_acumuladas: c.advertenciasAcumuladas,
    fecha_fin_bloqueo_temporal: c.fechaFinBloqueoTemporal,
    isPermanentlySuspended: c.isPermanentlySuspended,
    motivo_ultimo_castigo: c.motivoUltimoCastigo
  };
}
export function buildPenaltyResponse(u: AdminUser): PenaltyResponse {
  const sc = normalizePenaltySystem(u.sistemaCastigos ?? null);
  const level = resolvePenaltyLevel(sc);
  const isBlockActive = isPenaltyBlockActive(sc, level);
  const next = getNextPenaltyLevel(level);

  return {
    usuarioId: u.id,
    dni: u.dni,
    nivelCastigo: level,
    nivelEtiqueta: getPenaltyLevelLabel(level),
    proximoNivel: next?.codigo ?? null,
    proximoNivelEtiqueta: next?.etiqueta ?? null,
    advertenciasAcumuladas: sc?.advertencias_acumuladas ?? 0,
    fechaFinBloqueoTemporal: sc?.fecha_fin_bloqueo_temporal ?? null,
    isPermanentlySuspended: sc?.isPermanentlySuspended ?? false,
    motivoUltimoCastigo: sc?.motivo_ultimo_castigo ?? null,
    isBlockActive,
    hasAccess: !isBlockActive,
    isSyncPending: false,
    syncEstadoUsuario: null,
    syncIntentos: 0
  };
}
