import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { AuthService } from '../auth/auth.service';
import { buildApiUrl } from '../config/api-config';
import { authInterceptor } from '../interceptors/auth-interceptor';
import { MapService } from './map';

describe('MapService (STD-006)', () => {
  it('consulta direcciones y rutas solo por el gateway, con el token', () => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: { getToken: () => 'jwt' } }
      ]
    });
    const service = TestBed.inject(MapService);
    const http = TestBed.inject(HttpTestingController);

    service.searchAddress('Jr. Lima & 2 de Mayo', { limit: 5 }).subscribe();
    service.getAddress({ lat: -13.1, lng: -76.3 }).subscribe();
    service.getDrivingRoute({ lat: -13.1, lng: -76.3 }, { lat: -13.2, lng: -76.4 }).subscribe();

    const [search, reverse, route] = http.match(() => true).map((r) => r.request);
    expect(search.url).toBe(buildApiUrl('/api/v1/geocoding/search'));
    expect(search.params.get('q')).toBe('Jr. Lima & 2 de Mayo');
    expect(search.params.get('limit')).toBe('5');
    expect(reverse.urlWithParams).toBe(
      buildApiUrl('/api/v1/geocoding/reverse?format=json&lat=-13.1&lon=-76.3')
    );
    expect(route.url).toBe(buildApiUrl('/api/v1/routing/driving/-76.3,-13.1/-76.4,-13.2'));
    for (const request of [search, reverse, route]) {
      expect(request.headers.get('Authorization')).toBe('Bearer jwt');
    }
  });
});
