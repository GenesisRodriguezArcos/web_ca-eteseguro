import { environment } from '../../../environments/environment';
import { BUILD_ENV } from './build-env-config';

/**
 * Configuración centralizada del API Gateway.
 *
 * Todos los servicios HTTP deben construir sus URLs a partir de aquí para
 * tener un único punto de entrada (gateway en `:9000`) y evitar llamadas
 * directas a microservicios.
 */

function normalizeBaseUrl(value: string): string {
  return value.replace(/\/$/, '');
}

// Production gateway; `npm run start:local` (build-env-config.local.ts) points to http://localhost:9000.
const DEFAULT_API_URL = 'https://lab.vallegrande.edu.pe/canete-seguro';

const ENV_API_URL = BUILD_ENV.apiUrl
  ? BUILD_ENV.apiUrl
  : environment.apiUrl
    ? environment.apiUrl
    : undefined;

export const API_BASE_URL = normalizeBaseUrl(ENV_API_URL ?? DEFAULT_API_URL);

/** Rutas expuestas por el gateway. */
export const API_PATHS = {
  authLogin: '/api/auth/login',
  authLoginEntity: '/api/auth/login/entity',
  authLoginMunicipality: '/api/auth/login/municipality',
  authProfile: '/api/auth/profile',
  authCredentials: '/api/auth/credentials',
  authEntityProfile: '/api/auth/entity/profile',
  /** Personal de la entidad (ENTIDAD_ADMIN): listar / crear / estado. */
  entityUsers: '/api/auth/entity/users',
  authPenalty: '/api/auth/penalty',
  adminUsers: '/api/auth/admin/users',
  adminRoles: '/api/auth/admin/roles',
  adminPenaltyHistory: '/api/auth/admin/penalties/history',
  /** Castigos del personal (vg-ms-castigos): castigar desde una alerta, estado e historial por alcance. */
  penalties: '/api/penalties',
  entities: '/api/v1/entities',
  /** Municipalidades (SUPER_ADMIN: todas; MUNICIPALIDAD_ADMIN: la suya). */
  municipalities: '/api/municipalities',
  catalogs: '/api/catalogs',
  operationalResources: '/api/v1/resources',
  subassignments: '/api/subassignments',
  /** Tracking GPS en tiempo real de subasignaciones (vg-ms-subasignacion). */
  tracking: '/api/tracking',
  /** Incidentes enriquecidos con entidades responsables. */
  enrichedIncidents: '/api/incidents/enriched',
  /** Incidentes (operaciones CRUD básicas vía gateway → /api/incidents). */
  incident: '/api/incidents',
  /** Alertas ciudadanas (crudo). */
  alerts: '/api/alerts',
  /** Mantenimiento de flota vehicular (vg-ms-flota-mantenimiento). */
  maintenanceOrders: '/api/maintenance-orders',
  entityChat: '/api/entity-chat',
  /** Microservicio centralizado de notificaciones en tiempo real (vg-ms-notifications). */
  notifications: '/api/v1/notifications',
  /** Búsqueda de direcciones (el gateway consulta Nominatim). */
  geocoding: '/api/v1/geocoding',
  /** Rutas por calles (el gateway consulta OSRM). */
  routing: '/api/v1/routing',
  /** Logo firmado de la municipalidad: el gateway lo reenvía a Cloudinary (STD-006). */
  logoUpload: '/api/v1/media/logos'
} as const;

/** Prefijos cuyas peticiones deben llevar el token JWT al gateway. */
export const API_AUTHENTICATED_PREFIXES: readonly string[] = [
  API_PATHS.entities,
  API_PATHS.municipalities,
  API_PATHS.catalogs,
  API_PATHS.operationalResources,
  API_PATHS.subassignments,
  API_PATHS.tracking,
  API_PATHS.enrichedIncidents,
  API_PATHS.incident,
  API_PATHS.alerts,
  API_PATHS.maintenanceOrders,
  API_PATHS.authProfile,
  API_PATHS.authCredentials,
  API_PATHS.authEntityProfile,
  API_PATHS.entityUsers,
  API_PATHS.adminUsers,
  API_PATHS.adminRoles,
  API_PATHS.adminPenaltyHistory,
  API_PATHS.penalties,
  API_PATHS.entityChat,
  API_PATHS.notifications,
  API_PATHS.geocoding,
  API_PATHS.routing,
  API_PATHS.logoUpload
];

/** Las teselas del mapa (OSM/CARTO) son recursos estáticos, no tráfico de backend: es lo único que no pasa por el gateway. */

/** Construye una URL absoluta hacia el gateway. */
export function buildApiUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE_URL}${normalizedPath}`;
}

/** Ruta /api/... de una petición al gateway (relativa o absoluta). */
export function getGatewayApiPath(url: string): string | null {
  if (url.startsWith('/api/')) {
    return url;
  }
  if (API_BASE_URL && url.startsWith(API_BASE_URL)) {
    return url.substring(API_BASE_URL.length);
  }
  const apiIdx = url.indexOf('/api/');
  if (apiIdx >= 0) {
    return url.substring(apiIdx);
  }
  return null;
}
