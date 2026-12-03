import { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';

import { API_AUTHENTICATED_PREFIXES, getGatewayApiPath } from '../config/api-config';
import { AuthService } from '../auth/auth.service';
import { TenantContextService } from '../services/tenant-context.service';

/**
 * Adjunta `Authorization: Bearer <token>` y `X-Tenant-ID: <tenantId>` a las peticiones
 * dirigidas al API Gateway que apuntan a rutas protegidas.
 */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  if (!shouldAttachToken(req.url)) {
    return next(req);
  }

  const auth = inject(AuthService);
  const token = auth.getToken();

  if (!token) {
    return next(req);
  }

  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`
  };

  const tenantId = inject(TenantContextService).currentTenant()?.id;
  if (tenantId) {
    headers['X-Tenant-ID'] = tenantId;
  }

  const authReq = req.clone({
    setHeaders: headers
  });

  return next(authReq);
};

function shouldAttachToken(url: string): boolean {
  const path = getGatewayApiPath(url);
  if (!path) {
    return false;
  }
  return API_AUTHENTICATED_PREFIXES.some((prefix) => path.startsWith(prefix));
}
