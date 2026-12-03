import { isPlatformBrowser } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable, PLATFORM_ID, signal, computed } from '@angular/core';
import { Observable, of, tap, throwError } from 'rxjs';
import { catchError, map, switchMap } from 'rxjs/operators';

import { API_PATHS, buildApiUrl } from '../config/api-config';
import { TenantContextService, TenantSource } from '../services/tenant-context.service';
import {
  EntityAuthResponse,
  AuthResponse,
  AuthSession,
  LoginContext,
  LoginDniRequest,
  EntityLoginRequest,
  RucLoginKind,
  UserProfileResponse
} from './auth.types';

const STORAGE_KEY = 'cs.auth.session';

/** Nombres exactos de roles según el backend (`vg-ms-auth/RoleName`). */
export const ROLES = {
  SUPER_ADMIN: 'SUPER_ADMIN',
  MUNICIPALIDAD_ADMIN: 'MUNICIPALIDAD_ADMIN',
  ENTIDAD_ADMIN: 'ENTIDAD_ADMIN',
  OPERADOR_ENTIDAD: 'OPERADOR_ENTIDAD',
  /** Solo lectura (métricas); de una entidad o de la municipalidad. */
  ANALISTA: 'ANALISTA',
  CIUDADANO: 'CIUDADANO'
} as const;

/** Orden en que el panel prueba el contexto de login por DNI. */
const LOGIN_CONTEXTS: LoginContext[] = ['APP', 'PANEL_ENTIDAD', 'PANEL_MUNICIPALIDAD'];

export type AppRole = (typeof ROLES)[keyof typeof ROLES];

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly tenantContext = inject(TenantContextService);
  private readonly _session = signal<AuthSession | null>(null);

  private get sessionKey(): string {
    return this.tenantContext.formatStorageKey(STORAGE_KEY);
  }

  /** Sesión observable como signal (read-only). */
  readonly session = this._session.asReadonly();
  /** True si hay token vigente (no expirado) en sesión. */
  readonly isAuthenticated = computed(() => {
    const session = this._session();
    if (!session?.token) {
      return false;
    }
    return !this.isTokenExpired(session.token);
  });

  /** True si el usuario es SUPER_ADMIN (ve todas las municipalidades). */
  readonly isAdmin = computed(() => this.hasRole(ROLES.SUPER_ADMIN));
  /** True si administra una municipalidad (cuenta titular por RUC o admin por DNI). */
  readonly isMunicipalityAdmin = computed(() => this.hasRole(ROLES.MUNICIPALIDAD_ADMIN));
  /** True si el usuario es admin de SU entidad (login por RUC de entidad o rol ENTIDAD_ADMIN por DNI). */
  readonly isEntityAdmin = computed(() => this.hasRole(ROLES.ENTIDAD_ADMIN));
  /** Atender emergencias (despachar, verificar, cerrar…): solo personal operativo de una entidad; SUPER_ADMIN solo lee. */
  readonly canAttend = computed(
    () => !!this.getEntityId() && this.hasRole(ROLES.ENTIDAD_ADMIN, ROLES.OPERADOR_ENTIDAD)
  );
  /** Personal municipal (admin o analista sin entidad): ve su municipalidad, no atiende emergencias. */
  readonly isMunicipalScope = computed(
    () => !this.isAdmin() && !this.getEntityId() && !!this.getMunicipalityId()
  );
  /** True si el usuario está limitado al ámbito de una entidad (cualquier rol no-ADMIN con entidad). */
  readonly isEntityScope = computed(() => !this.isAdmin() && !!this.getEntityId());

  constructor() {
    this._session.set(this.readStoredSession());
  }

  /** Token actual o null. Disponible solo en navegador. */
  getToken(): string | null {
    return this._session()?.token ?? null;
  }

  /** True si la sesión actual tiene alguno de estos roles. */
  hasRole(...roles: string[]): boolean {
    const session = this._session();
    if (!session) return false;
    return roles.some((r) => session.roles.includes(r));
  }

  /** Rol de mayor privilegio (ROLES va de mayor a menor); el backend no garantiza el orden de `roles`. */
  getPrimaryRole(): string | undefined {
    const roles = this._session()?.roles ?? [];
    return Object.values(ROLES).find((r) => roles.includes(r)) ?? roles[0];
  }

  /**
   * Devuelve el `entidadId` del usuario logueado, sin importar si llegó por
   * login institucional (RUC) o por login de usuario (DNI con perfil cargado).
   * Es la fuente única de verdad para filtrar datos por entidad en el panel.
   */
  getEntityId(): string | null {
    const session = this._session();
    if (!session) return null;
    // Intentar desde las propiedades directas (por si existen en otro flujo)
    if (session.entidad?.entidadId) return session.entidad.entidadId;
    if (session.profile?.entityId) return session.profile.entityId;
    // Si no existen, decodificar el payload del token JWT (claim `eid`)
    if (session.token) {
      try {
        const payload = this.decodeJwtPayload(session.token);
        const eid = payload?.['eid'];
        if (Array.isArray(eid) && eid.length > 0) {
          return String(eid[0]);
        }
        if (typeof eid === 'string' && eid) {
          return eid;
        }
      } catch (error) {
        console.error('Error al decodificar el token en getEntidadId:', error);
      }
    }

    return null;
  }

  /** Municipalidad del usuario. null para SUPER_ADMIN y ciudadanos. */
  getMunicipalityId(): string | null {
    if (!this._session()) return null;
    return this.tenantContext.currentTenant()?.municipalityId ?? null;
  }

  /** Tenant activo. Fuente única: TenantContextService, sincronizado desde la sesión en syncTenantContext. */
  getTenantId(): string | null {
    return this.tenantContext.currentTenant()?.id ?? null;
  }

  /** True si la cuenta es la titular (RUC) de la municipalidad: solo ella crea otros admins municipales. */
  isOwner(): boolean {
    const session = this._session();
    if (!session?.token) return false;
    const owner = this.readPayload(session.token)?.['titular'];
    return owner === true || owner === 'true';
  }

  private readPayload(token: string): Record<string, unknown> | null {
    try {
      return this.decodeJwtPayload(token);
    } catch {
      return null;
    }
  }

  /** Tipo de entidad del usuario (POLICIA, BOMBEROS, etc.) o null. */
  getEntityType(): string | null {
    const session = this._session();
    if (!session) return null;
    if (session.entidad?.tipoEntidad) {
      return session.entidad.tipoEntidad;
    }
    if (session.token) {
      try {
        const payload = this.decodeJwtPayload(session.token);
        const entityType = payload?.['tipoEntidad'] ?? payload?.['tipo_entidad'];
        if (typeof entityType === 'string' && entityType) {
          return entityType;
        }
      } catch (error) {
        console.error('Error al decodificar el token en getTipoEntidad:', error);
      }
    }
    return null;
  }

  /**
   * Devuelve el ID del usuario/operador logueado (claim 'uid' o 'sub' del JWT o profile.id).
   */
  getUserId(): string | null {
    const session = this._session();
    if (!session) return null;

    if (session.profile?.id) {
      return String(session.profile.id);
    }

    if (session.token) {
      try {
        const payload = this.decodeJwtPayload(session.token);
        if (payload) {
          const rawUid = payload['uid'] ?? payload['sub'] ?? payload['id'];
          if (Array.isArray(rawUid) && rawUid.length > 0) {
            return String(rawUid[0]);
          }
          if (typeof rawUid === 'string' && rawUid) {
            return rawUid;
          }
          const sub = payload['sub'];
          if (typeof sub === 'string' && sub) {
            return sub;
          }
        }
      } catch (error) {
        console.error('Error al decodificar el token en getUserId:', error);
      }
    }

    return null;
  }

  /**
   * Login con DNI + contraseña para el panel web.
   *
   * El backend separa `APP` (CIUDADANO/SUPER_ADMIN), `PANEL_ENTIDAD` (personal de entidad) y
   * `PANEL_MUNICIPALIDAD` (admins/analistas municipales). Probamos primero el contexto pedido y,
   * si el backend responde 403 por mismatch de rol, los demás en orden. Cualquier otro error se propaga.
   */
  loginWithDni(request: LoginDniRequest): Observable<AuthSession> {
    const order = [request.context, ...LOGIN_CONTEXTS.filter((c) => c !== request.context)];
    const attempt = (i: number): Observable<AuthSession> =>
      this.loginWithContext({ ...request, context: order[i] }).pipe(
        catchError((error: unknown) =>
          i + 1 < order.length && this.isContextMismatch(error)
            ? attempt(i + 1)
            : throwError(() => error)
        )
      );
    return attempt(0);
  }

  private loginWithContext(request: LoginDniRequest): Observable<AuthSession> {
    return this.http.post<AuthResponse>(buildApiUrl(API_PATHS.authLogin), request).pipe(
      tap((response) => {
        this.persistSession({
          token: response.token,
          roles: this.resolveRoles(response.roles, response.token),
          loginKind: 'dni'
        });
      }),
      switchMap(() =>
        this.refreshProfile().pipe(
          // Si el perfil falla mantenemos la sesión y devolvemos lo que haya.
          catchError(() => of(null))
        )
      ),
      map(() => this._session() as AuthSession)
    );
  }

  /**
   * Roles de la respuesta de login, o del JWT (claim `roles` / `realm_access`)
   * cuando el backend solo emite el access_token de Keycloak.
   */
  private resolveRoles(rolesFromApi: string[] | undefined, token: string): string[] {
    if (rolesFromApi && rolesFromApi.length > 0) {
      return rolesFromApi;
    }
    return this.extractRolesFromToken(token);
  }

  private static readonly APP_ROLES = new Set<string>(Object.values(ROLES));

  private extractRolesFromToken(token: string): string[] {
    try {
      const payload = this.decodeJwtPayload(token);
      if (!payload) {
        return [];
      }
      const collected: string[] = [];
      const flat = payload['roles'];
      if (Array.isArray(flat)) {
        collected.push(...flat.filter((r): r is string => typeof r === 'string'));
      }
      const realmAccess = payload['realm_access'];
      if (realmAccess && typeof realmAccess === 'object') {
        const realmRoles = (realmAccess as Record<string, unknown>)['roles'];
        if (Array.isArray(realmRoles)) {
          collected.push(...realmRoles.filter((r): r is string => typeof r === 'string'));
        }
      }
      return [...new Set(collected)].filter((r) => AuthService.APP_ROLES.has(r));
    } catch {
      return [];
    }
  }

  /** Decodifica el payload JWT (base64url) a objeto JSON. */
  private decodeJwtPayload(token: string): Record<string, unknown> | null {
    const payloadBase64 = token.split('.')[1];
    if (!payloadBase64) {
      return null;
    }
    const normalized = payloadBase64.replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized.padEnd(normalized.length + ((4 - (normalized.length % 4)) % 4), '=');
    // atob da bytes Latin-1: sin TextDecoder la ñ y las tildes de los claims salen como "Ã±".
    const bytes = Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
  }

  /**
   * `true` cuando el backend devuelve 403 porque el contexto no aplica al rol del usuario.
   * Detectamos por mensaje para no confundir con cuentas inhabilitadas (también 403).
   */
  private isContextMismatch(error: unknown): boolean {
    if (!(error instanceof HttpErrorResponse) || error.status !== 403) {
      return false;
    }
    const payload = error.error;
    const message =
      typeof payload === 'string'
        ? payload
        : payload && typeof payload === 'object'
          ? (((payload as Record<string, unknown>)['message'] as string | undefined) ??
            ((payload as Record<string, unknown>)['error'] as string | undefined) ??
            '')
          : '';
    return /panel/i.test(message) && /rol/i.test(message);
  }

  /** Login institucional con RUC + contraseña: entidad o cuenta titular de la municipalidad. */
  loginWithRuc(
    request: EntityLoginRequest,
    type: RucLoginKind = 'entidad'
  ): Observable<AuthSession> {
    const path =
      type === 'municipalidad' ? API_PATHS.authLoginMunicipality : API_PATHS.authLoginEntity;
    return this.http.post<EntityAuthResponse>(buildApiUrl(path), request).pipe(
      tap((response) => {
        this.persistSession({
          token: response.token,
          roles: this.resolveRoles(response.roles, response.token),
          loginKind: type,
          entidad: {
            entidadId: response.entityId,
            ruc: response.ruc,
            razonSocial: response.businessName,
            tipoEntidad: response.entityType,
            municipalidadId: response.municipalityId ?? null
          }
        });
      }),
      map(() => this._session() as AuthSession)
    );
  }

  /** Refresca el perfil del usuario (solo aplica al login DNI). */
  refreshProfile(): Observable<UserProfileResponse | null> {
    const current = this._session();
    if (!current || current.loginKind !== 'dni') {
      return of(null);
    }

    // Personal del panel (cualquier rol distinto de CIUDADANO) usa el perfil del panel.
    const isPanel = current.roles.some((r) => r !== ROLES.CIUDADANO);
    const urlProfile = isPanel ? API_PATHS.authEntityProfile : API_PATHS.authProfile;

    return this.http.get<UserProfileResponse>(buildApiUrl(urlProfile)).pipe(
      tap((profile) => this.updateSession({ ...current, profile })),
      catchError(() => of(null))
    );
  }

  /** Cambia la contraseña de la cuenta titular; el backend toma la cuenta del token. */
  changePassword(currentPassword: string, newPassword: string): Observable<void> {
    return this.http.put<void>(buildApiUrl(`${API_PATHS.authCredentials}/me`), {
      currentPassword,
      newPassword
    });
  }

  /** Limpia la sesión, caché y tema centralizado del tenant. */
  logout(): void {
    // The key depends on the tenant: remove it before clearTenantState resets the tenant to 'default'.
    if (this.isBrowser) {
      try {
        localStorage.removeItem(this.sessionKey);
      } catch (error) {
        console.warn('No se pudo limpiar la sesión heredada.', error);
      }
    }
    this._session.set(null);
    this.tenantContext.clearTenantState();
  }

  /**
   * Devuelve un nombre amigable para mostrar en el layout.
   * Prioriza el perfil DNI; si es login de entidad usa la razón social.
   */
  getDisplayName(): string {
    const current = this._session();
    if (!current) {
      return 'Invitado';
    }

    if (current.profile) {
      const { firstName, lastName } = current.profile;
      const composed = [firstName, lastName].filter(Boolean).join(' ').trim();
      if (composed) {
        return composed;
      }
    }

    // Antes que el token: en las cuentas con RUC, Keycloak guarda el tipo de entidad como apellido.
    if (current.entidad?.razonSocial) {
      return current.entidad.razonSocial;
    }

    if (current.token) {
      try {
        const payload = this.decodeJwtPayload(current.token);
        if (payload) {
          const givenName = payload['given_name'] ?? payload['firstName'] ?? payload['nombres'];
          const familyName = payload['family_name'] ?? payload['lastName'] ?? payload['apellidos'];
          const composed = [givenName as string, familyName as string]
            .filter(Boolean)
            .join(' ')
            .trim();
          if (composed) {
            return composed;
          }
          if (typeof payload['name'] === 'string' && payload['name'].trim()) {
            return payload['name'].trim();
          }
        }
      } catch (error) {
        console.error('Error al decodificar el token en getDisplayName:', error);
      }
    }

    if (current.roles.length > 0) {
      return this.getPrimaryRole() ?? current.roles[0];
    }

    return 'Usuario';
  }

  /** Iniciales (avatar) derivadas del nombre o RUC. */
  getInitials(): string {
    const name = this.getDisplayName();
    return (
      name
        .split(' ')
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part.charAt(0).toUpperCase())
        .join('') || 'CS'
    );
  }

  private persistSession(session: AuthSession): void {
    this._session.set(session);
    this.syncTenantContext(session);
    if (this.isBrowser) {
      try {
        // sessionKey is already tenant-scoped: removing formatStorageKey(STORAGE_KEY) here deleted this same session.
        localStorage.setItem(this.sessionKey, JSON.stringify(session));
      } catch (error) {
        console.warn('No se pudo persistir la sesión del tenant.', error);
      }
    }
  }

  private syncTenantContext(session: AuthSession): void {
    this.tenantContext.syncTenant(this.toTenantSource(session));
  }

  private toTenantSource(session: AuthSession): TenantSource {
    return {
      claims: session.token ? this.readPayload(session.token) : null,
      municipalityId: session.entidad?.municipalidadId,
      entityId: session.entidad?.entidadId,
      municipalityName:
        session.loginKind === 'municipalidad' ? session.entidad?.razonSocial : undefined
    };
  }

  private updateSession(session: AuthSession): void {
    this.persistSession(session);
  }

  private readStoredSession(): AuthSession | null {
    if (!this.isBrowser) {
      return null;
    }

    try {
      const currentKey = this.sessionKey;
      const currentRaw = localStorage.getItem(currentKey);
      if (currentRaw) {
        const session = this.parseStoredSession(currentRaw, currentKey);
        if (!session) return null;
        const currentTenantId = this.tenantContext.getTenantId();
        const sessionTenantId =
          this.tenantContext.resolveTenant(this.toTenantSource(session))?.id ?? null;
        if (
          currentTenantId !== 'default' &&
          sessionTenantId &&
          currentTenantId !== sessionTenantId
        ) {
          localStorage.removeItem(currentKey);
          return null;
        }
        this.syncTenantContext(session);
        const migratedKey = this.sessionKey;
        if (migratedKey !== currentKey) {
          localStorage.setItem(migratedKey, currentRaw);
          localStorage.removeItem(currentKey);
        }
        return session;
      }

      // Migration: attempt to read session stored under the legacy non-tenant-scoped key.
      const legacyRaw = localStorage.getItem(this.tenantContext.formatStorageKey(STORAGE_KEY));
      if (!legacyRaw) return null;

      const legacySession = this.parseStoredSession(
        legacyRaw,
        this.tenantContext.formatStorageKey(STORAGE_KEY)
      );
      if (!legacySession) return null;

      const currentTenantId = this.tenantContext.getTenantId();
      const sessionTenantId =
        this.tenantContext.resolveTenant(this.toTenantSource(legacySession))?.id ?? null;
      if (currentTenantId !== 'default' && currentTenantId !== sessionTenantId) return null;
      if (
        !sessionTenantId &&
        !legacySession.roles.some((role) => role === ROLES.SUPER_ADMIN || role === ROLES.CIUDADANO)
      ) {
        return null;
      }

      this.persistSession(legacySession);
      // Migration: clean up the legacy non-tenant-scoped key after migrating to scoped key.
      localStorage.removeItem(this.tenantContext.formatStorageKey(STORAGE_KEY));
      return legacySession;
    } catch (error) {
      console.warn('No se pudo restaurar la sesión persistida.', error);
      return null;
    }
  }

  private parseStoredSession(raw: string, storageKey: string): AuthSession | null {
    try {
      const parsed = JSON.parse(raw) as Partial<AuthSession>;
      if (typeof parsed.token !== 'string' || !parsed.token) {
        localStorage.removeItem(storageKey);
        return null;
      }
      if (!Array.isArray(parsed.roles)) parsed.roles = [];

      if (this.isTokenExpired(parsed.token)) {
        localStorage.removeItem(storageKey);
        return null;
      }

      return parsed as AuthSession;
    } catch (error) {
      localStorage.removeItem(storageKey);
      console.warn('Se eliminó una sesión persistida que no se pudo leer.', error);
      return null;
    }
  }

  /** Evita usar JWT expirados guardados en localStorage. */
  private isTokenExpired(token: string): boolean {
    try {
      const payload = this.decodeJwtPayload(token);
      if (!payload) {
        // Token malformado → conservar la sesión y dejar que el servidor rechace
        return false;
      }
      const exp = payload['exp'];
      if (typeof exp !== 'number') {
        // Sin claim exp → token sin vencimiento definido, lo consideramos válido
        return false;
      }
      // Expirado si la fecha de expiración (menos 30s de margen) ya pasó
      return (exp - 30) * 1000 < Date.now();
    } catch {
      // Si no se puede decodificar conservar la sesión; el servidor validará
      return false;
    }
  }
}
