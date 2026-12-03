import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  ActivatedRouteSnapshot,
  provideRouter,
  Router,
  RouterStateSnapshot,
  UrlTree
} from '@angular/router';

import { AuthService } from '../auth/auth.service';
import { TenantContextService } from '../services/tenant-context.service';
import { tenantGuard } from './tenant-guard';

describe('tenantGuard (STD-131)', () => {
  function run(url: string, tenantId: string | null, isSuperAdmin = false) {
    const logout = jasmine.createSpy('logout');
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {
          provide: AuthService,
          useValue: { isAuthenticated: () => true, hasRole: () => isSuperAdmin, logout }
        },
        {
          provide: TenantContextService,
          useValue: { currentTenant: signal(tenantId ? { id: tenantId } : null) }
        }
      ]
    });
    const result = TestBed.runInInjectionContext(() =>
      tenantGuard({} as ActivatedRouteSnapshot, { url } as RouterStateSnapshot)
    );
    const target = result instanceof UrlTree ? TestBed.inject(Router).serializeUrl(result) : result;
    return { target, logout };
  }

  it('deja pasar con institución o a SUPER_ADMIN', () => {
    expect(run('/dashboard', 'm-1').target).toBeTrue();
    expect(run('/dashboard', null, true).target).toBeTrue();
  });

  it('sin institución, las demás rutas vuelven al dashboard', () => {
    const { target, logout } = run('/emergencias', null);
    expect(target).toBe('/dashboard');
    expect(logout).not.toHaveBeenCalled();
  });

  it('sin institución, el dashboard cierra la sesión en vez de redirigir en bucle', () => {
    const { target, logout } = run('/dashboard', null);
    expect(target).toBe('/login');
    expect(logout).toHaveBeenCalled();
  });
});
