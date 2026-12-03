import { isPlatformBrowser } from '@angular/common';
import { inject, PLATFORM_ID } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';

import { AuthService, ROLES } from '../auth/auth.service';
import { TenantContextService } from '../services/tenant-context.service';

/**
 * Protege las rutas que dependen del ámbito de una institución/municipalidad (tenant).
 * Los SUPER_ADMIN tienen acceso global transversal.
 */
export const tenantGuard: CanActivateFn = (_route, state) => {
  const platformId = inject(PLATFORM_ID);
  if (!isPlatformBrowser(platformId)) {
    return true;
  }

  const auth = inject(AuthService);
  const router = inject(Router);
  const tenantContext = inject(TenantContextService);

  if (!auth.isAuthenticated()) {
    return router.createUrlTree(['/login'], {
      queryParams: state.url && state.url !== '/' ? { returnUrl: state.url } : undefined
    });
  }

  if (auth.hasRole(ROLES.SUPER_ADMIN)) {
    return true;
  }

  // AuthService ya sincronizó el tenant desde el JWT (STD-128): aquí solo se lee.
  if (tenantContext.currentTenant()?.id?.trim()) {
    return true;
  }

  // The dashboard is the fallback, so a session without an institution cannot use the panel at all.
  if (state.url.startsWith('/dashboard')) {
    auth.logout();
    return router.createUrlTree(['/login']);
  }
  return router.createUrlTree(['/dashboard']);
};
