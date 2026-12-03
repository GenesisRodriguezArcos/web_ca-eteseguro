import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, forkJoin, of, throwError } from 'rxjs';
import { catchError, map, switchMap } from 'rxjs/operators';

import { API_PATHS, buildApiUrl } from '../config/api-config';
import { AuthService, ROLES } from '../auth/auth.service';
import {
  ExistingStaff,
  AdminCreateUserRequest,
  AdminUpdateUserRequest,
  ApplyPenaltyRequest,
  PenaltyHistoryEntry,
  PenaltyResponse,
  AdminUser,
  normalizePenaltySystem
} from '../models/user';

export interface SystemRole {
  id: string;
  roleName: string;
  status?: string;
  description?: string;
  createdAt?: string;
}
export interface RoleImportResult {
  roleName: string;
  result: 'CREADO' | 'OMITIDO';
  detail?: string;
}

@Injectable({ providedIn: 'root' })
export class UserAdminService {
  private readonly usersUrl = buildApiUrl(API_PATHS.adminUsers);
  private readonly rolesUrl = buildApiUrl(API_PATHS.adminRoles);
  private readonly entityUsersUrl = buildApiUrl(API_PATHS.entityUsers);
  private readonly credentialsUrl = buildApiUrl(API_PATHS.authCredentials);
  private readonly penaltiesUrl = buildApiUrl(API_PATHS.penalties);
  private readonly auth = inject(AuthService);
  private readonly http = inject(HttpClient);

  /** Colección de roles (SUPER_ADMIN): solo nombres que el sistema reconoce. */
  listRoles(): Observable<SystemRole[]> {
    return this.http.get<SystemRole[]>(this.rolesUrl);
  }

  getAvailableRoles(): Observable<string[]> {
    return this.http.get<string[]>(`${this.rolesUrl}/available`);
  }

  createRole(roleName: string, description: string): Observable<SystemRole> {
    return this.http.post<SystemRole>(this.rolesUrl, { roleName, description });
  }

  /** Alta en lote; cada fila vuelve como CREADO u OMITIDO con el motivo. */
  importRoles(rows: { roleName: string; description?: string }[]): Observable<RoleImportResult[]> {
    return this.http.post<RoleImportResult[]>(`${this.rolesUrl}/import`, rows);
  }

  updateRole(
    id: string,
    changeSet: { description?: string; status?: string }
  ): Observable<SystemRole> {
    return this.http.put<SystemRole>(`${this.rolesUrl}/${id}`, changeSet);
  }

  deleteRole(id: string): Observable<void> {
    return this.http.delete<void>(`${this.rolesUrl}/${id}`);
  }

  listUsers(): Observable<AdminUser[]> {
    return this.http
      .get<unknown>(this.usersUrl)
      .pipe(map((raw) => this.asArray(raw).map((row) => this.normalizeListedUser(row))));
  }

  /** Personal de la entidad autenticada (claim eid). */
  listEntityStaff(): Observable<AdminUser[]> {
    return this.http.get<unknown>(this.entityUsersUrl).pipe(
      map((raw) => this.asArray(raw).map((row) => this.normalizeListedUser(row))),
      catchError((err) => this.rethrowHttpError(err))
    );
  }

  /** Usuario con ese DNI, o null si no está registrado (404). Solo SUPER_ADMIN. */
  searchUserByDni(dni: string): Observable<AdminUser | null> {
    return this.http.get<unknown>(`${this.usersUrl}/dni/${encodeURIComponent(dni)}`).pipe(
      map((raw) => this.normalizeListedUser(raw)),
      catchError((err) =>
        (err as { status?: number })?.status === 404 ? of(null) : this.rethrowHttpError(err)
      )
    );
  }

  createUser(body: AdminCreateUserRequest): Observable<AdminUser> {
    return this.withCredential(body, (withoutPassword) =>
      this.http.post<unknown>(this.usersUrl, withoutPassword)
    ).pipe(
      map((raw) => this.normalizeListedUser(raw)),
      catchError((err) => this.rethrowHttpError(err))
    );
  }

  /**
   * SEC-002: vg-ms-usuarios no recibe contraseñas. Se crea el usuario sin ella y la primera contraseña va a vg-ms-auth
   * (Keycloak). 409 = el DNI ya existía con contraseña: conserva la suya.
   */
  private withCredential(
    body: AdminCreateUserRequest,
    create: (withoutPassword: AdminCreateUserRequest) => Observable<unknown>
  ): Observable<unknown> {
    const { password, ...withoutPassword } = body;
    return create(withoutPassword).pipe(
      switchMap((raw) =>
        !password
          ? of(raw)
          : this.http.post<void>(this.credentialsUrl, { dni: body.dni, password }).pipe(
              catchError((err) =>
                (err as { status?: number })?.status === 409 ? of(null) : throwError(() => err)
              ),
              map(() => raw)
            )
      )
    );
  }

  /** 403 si el DNI es de otra entidad o municipalidad. */
  searchStaffByDni(dni: string): Observable<ExistingStaff> {
    return this.http
      .get<Record<string, unknown>>(`${this.entityUsersUrl}/lookup`, { params: { dni } })
      .pipe(
        map((raw) => ({
          hasExistingUser: Boolean(raw['exists']),
          isAlreadyStaff: Boolean(raw['alreadyStaff']),
          firstName: typeof raw['firstName'] === 'string' ? raw['firstName'] : null,
          lastName: typeof raw['lastName'] === 'string' ? raw['lastName'] : null,
          phone: typeof raw['phone'] === 'string' ? raw['phone'] : null,
          email: typeof raw['email'] === 'string' ? raw['email'] : null
        })),
        catchError((err) => this.rethrowHttpError(err))
      );
  }

  createEntityStaff(body: AdminCreateUserRequest): Observable<AdminUser> {
    return this.withCredential(body, (withoutPassword) =>
      this.http.post<unknown>(this.entityUsersUrl, withoutPassword)
    ).pipe(
      map((raw) => this.normalizeListedUser(raw)),
      catchError((err) => this.rethrowHttpError(err))
    );
  }

  changeEntityStaffStatus(id: string, status: 'ACTIVO' | 'INACTIVO'): Observable<AdminUser> {
    return this.http
      .patch<unknown>(
        `${this.entityUsersUrl}/status/${id}`,
        {},
        {
          params: { status: status }
        }
      )
      .pipe(
        map((raw) => this.normalizeListedUser(raw)),
        catchError((err) => this.rethrowHttpError(err))
      );
  }

  updateUser(id: string, body: AdminUpdateUserRequest): Observable<AdminUser> {
    return this.http.put<unknown>(`${this.usersUrl}/${id}`, body).pipe(
      map((raw) => this.normalizeListedUser(raw)),
      catchError((err) => this.rethrowHttpError(err))
    );
  }

  listRequests(
    status: 'PENDIENTE_APROBACION' | 'RECHAZADO' = 'PENDIENTE_APROBACION'
  ): Observable<AdminUser[]> {
    const expected = status.toUpperCase();
    return this.listRegistrationQueue().pipe(
      map((queue) => (expected === 'RECHAZADO' ? queue.rechazadas : queue.pendientes))
    );
  }

  /** Una sola lectura del directorio, partida en colas de registro. */
  listRegistrationQueue(): Observable<{ pendientes: AdminUser[]; rechazadas: AdminUser[] }> {
    return this.listUsers().pipe(
      map((rows) => {
        const pending: AdminUser[] = [];
        const rejected: AdminUser[] = [];
        for (const u of rows) {
          const status = (u.estado ?? '').toUpperCase();
          if (status === 'PENDIENTE_APROBACION') pending.push(u);
          else if (status === 'RECHAZADO') rejected.push(u);
        }
        pending.sort(compareRequestByWait);
        rejected.sort(compareRequestByRecent);
        return { pendientes: pending, rechazadas: rejected };
      }),
      catchError((err) => this.rethrowHttpError(err))
    );
  }

  approveRegistration(id: string): Observable<AdminUser> {
    return this.http.post<unknown>(`${this.usersUrl}/${id}/approve-request`, {}).pipe(
      map((raw) => this.normalizeListedUser(raw)),
      catchError((err) => this.rethrowHttpError(err))
    );
  }

  rejectRegistration(id: string, reason: string): Observable<AdminUser> {
    return this.http
      .post<unknown>(`${this.usersUrl}/${id}/reject-request`, { reason: reason })
      .pipe(
        map((raw) => this.normalizeListedUser(raw)),
        catchError((err) => this.rethrowHttpError(err))
      );
  }

  changeStatus(id: string, status: 'ACTIVO' | 'INACTIVO'): Observable<AdminUser> {
    return this.http.patch<unknown>(`${this.usersUrl}/status/${id}`, { status: status }).pipe(
      map((raw) => this.normalizeListedUser(raw)),
      catchError((err) => this.rethrowHttpError(err))
    );
  }

  /** SUPER_ADMIN ve el castigo completo; el resto del personal solo el estado (sin motivo). */
  getPenalty(userId: string): Observable<PenaltyResponse> {
    const url = this.auth.hasRole(ROLES.SUPER_ADMIN)
      ? `${this.usersUrl}/${userId}/penalty`
      : `${this.penaltiesUrl}/status/${userId}`;
    return this.http.get<unknown>(url).pipe(map((body) => this.normalizePenalty(body)));
  }

  /** Castiga al emisor de una alerta del incidente (operador, admins de entidad/municipalidad). */
  penalizeAlert(incidentId: string, alertId: string, reason: string): Observable<PenaltyResponse> {
    // Una clave por clic (obligatoria en vg-ms-castigos, SEC-022): un reintento HTTP reusa la misma y no castiga dos veces.
    const headers = { 'Idempotency-Key': crypto.randomUUID() };
    return this.http
      .post<unknown>(
        `${this.penaltiesUrl}/incidents/${incidentId}/alerts/${alertId}`,
        { reason: reason },
        { headers }
      )
      .pipe(
        map((raw) => this.normalizePenalty(raw)),
        catchError((err) => this.rethrowHttpError(err))
      );
  }

  applyPenalty(userId: string, body: ApplyPenaltyRequest): Observable<PenaltyResponse> {
    return this.http.post<unknown>(`${this.usersUrl}/${userId}/penalty`, body).pipe(
      map((raw) => this.normalizePenalty(raw)),
      catchError((err) => this.rethrowHttpError(err))
    );
  }

  /** vg-ms-castigos responde 204 sin cuerpo: el estado ya levantado se lee después con GET. */
  liftPenalty(userId: string): Observable<PenaltyResponse> {
    return this.http.delete<void>(`${this.usersUrl}/${userId}/penalty`).pipe(
      switchMap(() => this.getPenalty(userId)),
      catchError((err) => this.rethrowHttpError(err))
    );
  }

  /** Historial dentro del alcance del token (SUPER_ADMIN: todo). */
  listPenaltyHistory(): Observable<PenaltyHistoryEntry[]> {
    return this.http.get<PenaltyHistoryEntry[]>(`${this.penaltiesUrl}/history`);
  }

  listUserHistory(userId: string): Observable<PenaltyHistoryEntry[]> {
    return this.http.get<PenaltyHistoryEntry[]>(`${this.penaltiesUrl}/history`, {
      params: { userId: userId }
    });
  }

  /** Carga castigos en paralelo para varios usuarios (vg-ms-castigos). */
  listPenalties(userIds: string[]): Observable<Map<string, PenaltyResponse>> {
    const ids = [...new Set(userIds.filter(Boolean))];
    if (ids.length === 0) {
      return of(new Map());
    }
    return forkJoin(
      ids.map((id) =>
        this.getPenalty(id).pipe(
          map((penalty) => [id, penalty] as const),
          catchError(() => of([id, null] as const))
        )
      )
    ).pipe(
      map((entries) => {
        const ubigeoMap = new Map<string, PenaltyResponse>();
        for (const [id, penalty] of entries) {
          if (penalty) ubigeoMap.set(id, penalty);
        }
        return ubigeoMap;
      })
    );
  }

  private asArray(raw: unknown): unknown[] {
    if (Array.isArray(raw)) {
      return raw;
    }
    if (raw && typeof raw === 'object') {
      const obj = raw as Record<string, unknown>;
      if (Array.isArray(obj['body'])) {
        return obj['body'];
      }
      if (Array.isArray(obj['content'])) {
        return obj['content'];
      }
    }
    return [];
  }

  private normalizeListedUser(raw: unknown): AdminUser {
    const user = this.normalizeUser(raw);
    if (raw && typeof raw === 'object') {
      const obj = raw as Record<string, unknown>;
      const rawPenalties = obj['sistemaCastigos'] ?? obj['sistema_castigos'];
      user.sistemaCastigos = normalizePenaltySystem(
        rawPenalties as Record<string, unknown> | null | undefined
      );
    }
    return user;
  }

  private normalizeUser(raw: unknown): AdminUser {
    if (raw && typeof raw === 'object') {
      const obj = raw as Record<string, unknown>;
      if (obj['body'] && typeof obj['body'] === 'object' && !Array.isArray(obj['body'])) {
        return this.normalizeListedUser(obj['body']);
      }
      const id = obj['id'] ?? obj['_id'];
      if (id != null && String(id).length > 0) {
        const rawRoles = obj['roleIds'] ?? obj['rolesIds'] ?? obj['roles_ids'];
        const roleIds = Array.isArray(rawRoles) ? rawRoles.map(String) : undefined;
        const rawEntity =
          obj['entityId'] ??
          obj['entidadId'] ??
          obj['entityId'] ??
          obj['entidad_perteneciente_id'] ??
          obj['entidad_id'];
        return {
          ...(raw as AdminUser),
          id: String(id),
          dni: String(obj['dni'] ?? ''),
          nombres: String(obj['firstName'] ?? obj['nombres'] ?? ''),
          apellidos: String(obj['lastName'] ?? obj['apellidos'] ?? ''),
          email: (obj['email'] ?? null) as string | null,
          telefono: (obj['phone'] ?? obj['telefono'] ?? null) as string | null,
          rolesIds: roleIds,
          entidadId: rawEntity != null ? String(rawEntity) : null,
          estado: String(obj['status'] ?? obj['estado'] ?? ''),
          creadoEn: (obj['createdAt'] ??
            obj['creadoEn'] ??
            obj['createdAt'] ??
            obj['creado_en'] ??
            null) as string | undefined,
          fotoPerfilUrl: (obj['profilePhotoUrl'] ??
            obj['fotoPerfilUrl'] ??
            obj['profilePhotoUrl'] ??
            obj['foto_perfil_url'] ??
            null) as string | null,
          fotoPerfilPublicId: (obj['profilePhotoPublicId'] ??
            obj['fotoPerfilPublicId'] ??
            obj['profilePhotoPublicId'] ??
            obj['foto_perfil_public_id'] ??
            null) as string | null,
          verificacionLivenessEstado: (obj['livenessVerificationStatus'] ??
            obj['verificacionLivenessEstado'] ??
            obj['livenessVerificationStatus'] ??
            obj['verificacion_liveness_estado'] ??
            null) as string | null,
          verificacionReniecEstado: (obj['reniecVerificationStatus'] ??
            obj['verificacionReniecEstado'] ??
            obj['verificacion_reniec_estado'] ??
            null) as string | null,
          registroSolicitadoEn: (obj['registrationRequestedAt'] ??
            obj['registroSolicitadoEn'] ??
            obj['registro_solicitado_en'] ??
            obj['createdAt'] ??
            obj['creadoEn'] ??
            obj['createdAt'] ??
            obj['creado_en'] ??
            null) as string | null,
          registroRevisadoEn: (obj['registrationReviewedAt'] ??
            obj['registroRevisadoEn'] ??
            obj['registro_revisado_en'] ??
            null) as string | null,
          registroRevisadoPor: (obj['registrationReviewedBy'] ??
            obj['registroRevisadoPor'] ??
            obj['registro_revisado_por'] ??
            null) as string | null,
          registroRechazoMotivo: (obj['registrationRejectionReason'] ??
            obj['registroRechazoMotivo'] ??
            obj['registro_rechazo_motivo'] ??
            null) as string | null
        };
      }
    }
    throw new Error('Respuesta de usuario inválida');
  }

  private normalizePenalty(raw: unknown): PenaltyResponse {
    if (raw && typeof raw === 'object') {
      const obj = raw as Record<string, unknown>;
      if (obj['body'] && typeof obj['body'] === 'object') {
        return this.normalizePenalty(obj['body']);
      }

      const userId = obj['userId'] ?? obj['usuarioId'];
      if (typeof userId === 'string') {
        const penaltyLevel = Number(obj['penaltyLevel'] ?? obj['nivelCastigo'] ?? 0);
        const rawNextLevel = obj['nextLevel'] ?? obj['proximoNivel'];
        return {
          usuarioId: userId,
          dni: String(obj['dni'] ?? ''),
          nivelCastigo: penaltyLevel,
          nivelEtiqueta: String(obj['levelLabel'] ?? obj['nivelEtiqueta'] ?? ''),
          proximoNivel: rawNextLevel == null ? null : Number(rawNextLevel),
          proximoNivelEtiqueta: (obj['nextLevelLabel'] ?? obj['proximoNivelEtiqueta'] ?? null) as
            string | null,
          advertenciasAcumuladas: Number(
            obj['accumulatedWarnings'] ?? obj['advertenciasAcumuladas'] ?? 0
          ),
          fechaFinBloqueoTemporal: (obj['temporaryBlockEndDate'] ??
            obj['fechaFinBloqueoTemporal'] ??
            null) as string | null,
          isPermanentlySuspended: Boolean(
            obj['permanentlySuspended'] ?? obj['suspendidoPermanente'] ?? false
          ),
          motivoUltimoCastigo: (obj['lastPenaltyReason'] ?? obj['motivoUltimoCastigo'] ?? null) as
            string | null,
          isBlockActive: Boolean(obj['blockActive'] ?? obj['bloqueoActivo'] ?? false),
          hasAccess: Boolean(
            obj['accessAllowed'] ??
            obj['accesoPermitido'] ??
            !(obj['blockActive'] ?? obj['bloqueoActivo'])
          ),
          isSyncPending: Boolean(obj['syncPending'] ?? obj['syncPendiente'] ?? false),
          syncEstadoUsuario: (obj['syncUserStatus'] ?? obj['syncEstadoUsuario'] ?? null) as
            string | null,
          syncIntentos: Number(obj['syncAttempts'] ?? obj['syncIntentos'] ?? 0)
        };
      }
    }
    throw new Error('Respuesta de castigo inválida');
  }

  private rethrowHttpError(err: unknown): Observable<never> {
    if (err && typeof err === 'object' && 'error' in err) {
      const payload = (err as { error?: unknown }).error;
      if (payload && typeof payload === 'object' && payload !== null && 'error' in payload) {
        return throwError(() => new Error(String((payload as { error: unknown }).error)));
      }
      if (typeof payload === 'string') {
        return throwError(() => new Error(payload));
      }
    }
    return throwError(() => err);
  }
}

function requestDateMs(u: AdminUser): number {
  const raw = u.registroSolicitadoEn ?? u.creadoEn;
  if (!raw) return 0;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : 0;
}

/** Pendientes: quien espera más tiempo primero (FIFO). */
function compareRequestByWait(a: AdminUser, b: AdminUser): number {
  const da = requestDateMs(a);
  const db = requestDateMs(b);
  if (da === 0 && db === 0) return 0;
  if (da === 0) return 1;
  if (db === 0) return -1;
  return da - db;
}

/** Rechazadas: más recientes primero. */
function compareRequestByRecent(a: AdminUser, b: AdminUser): number {
  return requestDateMs(b) - requestDateMs(a);
}
