import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';

import { API_PATHS, getGatewayApiPath } from '../config/api-config';
import { AuthService } from '../auth/auth.service';

const LOGIN_PATHS: readonly string[] = [API_PATHS.authLogin, API_PATHS.authLoginEntity];

/**
 * Rutas cuyo 401 indica que la sesión expiró de verdad y hay que hacer logout.
 */
const SESSION_INVALIDATING_PATHS: readonly string[] = [
  API_PATHS.authProfile,
  API_PATHS.authEntityProfile
];

let isRedirectingToLogin = false;

/**
 * Captura errores HTTP 401 del gateway.
 */
export const errorInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(AuthService);
  const router = inject(Router);

  return next(req).pipe(
    catchError((error: unknown) => {
      if (
        error instanceof HttpErrorResponse &&
        error.status === 401 &&
        !isAuthBootstrapRequest(req.url)
      ) {
        const path = getGatewayApiPath(req.url) ?? '';
        const isSessionInvalid = SESSION_INVALIDATING_PATHS.some(
          (p) => path === p || path.startsWith(`${p}/`)
        );

        if (isSessionInvalid && !isRedirectingToLogin) {
          isRedirectingToLogin = true;
          auth.logout();

          const returnUrl = router.url;
          const target = returnUrl.startsWith('/login') ? '/login' : returnUrl;

          router
            .navigate(['/login'], {
              queryParams: target && target !== '/login' ? { returnUrl: target } : undefined,
              replaceUrl: true
            })
            .finally(() => {
              isRedirectingToLogin = false;
            });
        }
      }
      return throwError(() => error);
    })
  );
};

function isAuthBootstrapRequest(url: string): boolean {
  const path = getGatewayApiPath(url);
  if (!path) return false;
  if (LOGIN_PATHS.some((loginPath) => path.startsWith(loginPath))) return true;
  if (path === API_PATHS.authPenalty || path.startsWith(`${API_PATHS.authPenalty}/`)) return true;
  return false;
}
