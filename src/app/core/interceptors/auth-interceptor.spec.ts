import { HttpRequest, HttpResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom, of } from 'rxjs';

import { AuthService } from '../auth/auth.service';
import { buildApiUrl } from '../config/api-config';
import { TenantContextService } from '../services/tenant-context.service';
import { authInterceptor } from './auth-interceptor';

describe('authInterceptor (STD-128)', () => {
  it('toma X-Tenant-ID de TenantContextService, no de la sesión', async () => {
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: { getToken: () => 'jwt', getTenantId: () => 'sesion' } },
        {
          provide: TenantContextService,
          useValue: { currentTenant: () => ({ id: 'm-7', slug: 'm-7', name: 'X' }) }
        }
      ]
    });
    let enviada: HttpRequest<unknown> | undefined;
    const req = new HttpRequest('GET', buildApiUrl('/api/municipalities'));
    await firstValueFrom(
      TestBed.runInInjectionContext(() =>
        authInterceptor(req, (r) => {
          enviada = r;
          return of(new HttpResponse());
        })
      )
    );
    expect(enviada?.headers.get('Authorization')).toBe('Bearer jwt');
    expect(enviada?.headers.get('X-Tenant-ID')).toBe('m-7');
  });
});
