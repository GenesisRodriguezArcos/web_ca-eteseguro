import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { AuthService } from './auth.service';

const encode = (value: object) => btoa(JSON.stringify(value)).replace(/=+$/, '');
const token = (claims: object) =>
  `${encode({ alg: 'none' })}.${encode({ exp: Math.floor(Date.now() / 1000) + 3600, ...claims })}.x`;

describe('AuthService: la sesión sobrevive a una recarga', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  function loginAndReload(claims: object): AuthService {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()]
    });
    TestBed.inject(AuthService)
      .loginWithDni({ dni: '12345678', password: 'ClaveSegura123!', context: 'APP' })
      .subscribe();
    const http = TestBed.inject(HttpTestingController);
    http
      .expectOne((r) => r.url.endsWith('/api/auth/login'))
      .flush({ token: token(claims), roles: [] });
    http.match(() => true).forEach((r) => r.flush({}));

    // Una recarga crea los servicios de nuevo y solo conserva localStorage.
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()]
    });
    return TestBed.inject(AuthService);
  }

  it('restaura la sesión de un usuario de la plataforma', () => {
    const auth = loginAndReload({ realm_access: { roles: ['SUPER_ADMIN'] } });
    expect(auth.isAuthenticated()).toBeTrue();
    expect(auth.hasRole('SUPER_ADMIN')).toBeTrue();
  });

  it('restaura la sesión y la municipalidad de un usuario municipal', () => {
    const auth = loginAndReload({ realm_access: { roles: ['MUNICIPALIDAD_ADMIN'] }, mid: 'm-1' });
    expect(auth.isAuthenticated()).toBeTrue();
    expect(auth.getMunicipalityId()).toBe('m-1');
  });

  it('al cerrar sesión borra la sesión guardada con la clave de su tenant (STD-130)', () => {
    const auth = loginAndReload({ realm_access: { roles: ['MUNICIPALIDAD_ADMIN'] }, mid: 'm-1' });
    expect(Object.keys(localStorage)).toContain('t:m-1:cs.auth.session');
    auth.logout();
    expect(Object.keys(localStorage).filter((k) => k.endsWith('cs.auth.session'))).toEqual([]);
    expect(auth.isAuthenticated()).toBeFalse();
  });
});
