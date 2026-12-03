import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { AuthService } from '../auth/auth.service';
import { buildApiUrl } from '../config/api-config';
import { authInterceptor } from '../interceptors/auth-interceptor';
import { MunicipalityService } from './municipality';

describe('MunicipalityService.uploadLogo (STD-006)', () => {
  it('pide la firma y sube el logo por el gateway, nunca directo a Cloudinary', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: { getToken: () => 'jwt' } }
      ]
    });
    const http = TestBed.inject(HttpTestingController);
    const uploaded = TestBed.inject(MunicipalityService).uploadLogo(new File(['png'], 'logo.png'));

    http
      .expectOne(buildApiUrl('/api/municipalities/logo/signature'))
      .flush({ signature: 's', timestamp: 1, cloudName: 'c', apiKey: 'k', folder: 'logos' });
    await Promise.resolve();
    const upload = http.expectOne(
      (r) => r.method === 'POST' && r.url === buildApiUrl('/api/v1/media/logos')
    );
    const body = upload.request.body as FormData;
    expect(body.get('signature')).toBe('s');
    expect(body.get('folder')).toBe('logos');
    expect(upload.request.headers.get('Authorization')).toBe('Bearer jwt');
    upload.flush({ secure_url: 'https://res.cloudinary.com/c/logo.png' });

    expect(await uploaded).toBe('https://res.cloudinary.com/c/logo.png');
    http.verify();
  });
});
