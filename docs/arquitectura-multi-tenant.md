# Arquitectura multi-tenant del panel web

Un solo despliegue (la misma imagen y la misma URL) atiende a todas las instituciones. No hay compilaciones, dominios ni variables por institución: la institución sale de la sesión de cada usuario.

## Cómo se resuelve la institución

1. El usuario inicia sesión y recibe su JWT.
2. `AuthService` entrega los datos de la sesión a `TenantContextService.syncTenant`, el único lugar que los interpreta. El orden es: municipalidad del login, claim `mid` y, si no hay ninguna, la entidad.
3. El resto de la aplicación lee la institución solo de `TenantContextService`. El código no contiene identificadores de instituciones.

`SUPER_ADMIN` no pertenece a una institución: ve toda la plataforma con la marca general.

## Aislamiento de datos en el cliente (verificable en este repositorio)

| Capa | Control implementado en este repositorio | Evidencia verificable |
| --- | --- | --- |
| Peticiones HTTP y chat en vivo (SSE) | `auth-interceptor.ts` inyecta `Authorization: Bearer` y `X-Tenant-ID` desde `TenantContextService`. Ningún servicio construye estas cabeceras manualmente. | `src/app/core/interceptors/auth-interceptor.spec.ts`, `src/app/core/services/communications.spec.ts` |
| Rutas dependientes de institución | `tenantGuard` bloquea acceso a rutas institucionales sin contexto de tenant activo. | `src/app/core/guards/tenant-guard.ts`, `src/app/app.routes.ts` |
| Almacenamiento local y sesión | Todas las claves (`session`, `context`, notificaciones, última acción) se prefijan con `t:{slug}:` vía `TenantContextService.formatStorageKey`. | `src/app/core/services/tenant-context.service.ts`, `src/app/core/services/tenant-context.service.spec.ts` |
| Caché en memoria y reportes | `ReportBrandingService` indexa y limpia el membrete PDF/Excel reactivamente al cambiar de tenant o cerrar sesión (`effect()`). | `src/app/core/reports/template/report-branding.ts`, `src/app/core/reports/template/report-branding.spec.ts` |
| Filtrado defensivo en cliente | `IncidentAccessService` valida coincidencia de `municipalityId` / `tenantId` usando `TenantContextService`. | `src/app/core/services/incident-access.service.ts` |
| Cambio de institución o cierre de sesión | `setTenant` y `clearTenantState` eliminan claves `t:{slug}:*` en `localStorage` y `sessionStorage`, reinician el tema CSS (`--color-civic-primary`) y descartan branding previo. | `src/app/core/services/tenant-context.service.spec.ts` |

*(Complementariamente, el API Gateway y cada microservicio backend aplican el aislamiento definitivo en servidor a partir del JWT validado.)*

## Identidad visual

`MainLayout` consulta `GET /api/municipalities/public/{id}` y guarda el nombre y el logo con `TenantContextService.setBranding`. El menú los muestra y los reportes PDF y Excel usan el mismo membrete. Una respuesta que llega después de cambiar de institución se ignora. Si la consulta falla, se mantiene la marca de la plataforma.

`applyTenantTheme` aplica `primaryColor` si la institución lo tiene. Hoy ese endpoint no devuelve un color, así que todas usan el color de la plataforma.

## Pruebas

- `tenant-context.service.spec.ts`: resolución, cambio de institución, limpieza de datos y marca.
- `auth-interceptor.spec.ts` y `communications.spec.ts`: cabeceras de las peticiones y del chat en vivo.
- `report-branding.spec.ts`: membrete por institución.
