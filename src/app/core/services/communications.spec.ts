import { HttpEventType, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { AuthService } from '../auth/auth.service';
import { authInterceptor } from '../interceptors/auth-interceptor';
import { CommunicationsService } from './communications';
import { TenantContextService } from './tenant-context.service';

describe('CommunicationsService.listenLiveMessages (STD-129)', () => {
  it('usa las cabeceras del interceptor y entrega cada mensaje completo una sola vez', () => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: { getToken: () => 'jwt' } },
        { provide: TenantContextService, useValue: { currentTenant: () => ({ id: 'm-7' }) } }
      ]
    });
    const received: string[] = [];
    const subscription = TestBed.inject(CommunicationsService)
      .listenLiveMessages('i1', 'TACTICAL')
      .subscribe((message) => received.push(message.id));

    const stream = TestBed.inject(HttpTestingController).expectOne((r) =>
      r.url.endsWith('/api/incidents/i1/chat/tactical/stream')
    );
    expect(stream.request.headers.get('Authorization')).toBe('Bearer jwt');
    expect(stream.request.headers.get('X-Tenant-ID')).toBe('m-7');

    const sendChunk = (partialText: string) =>
      stream.event({
        type: HttpEventType.DownloadProgress,
        loaded: partialText.length,
        partialText
      });
    const first = 'data:{"id":"a"}\n\n';
    sendChunk('data:{"id"');
    expect(received).toEqual([]);
    sendChunk(first);
    sendChunk(first + 'data:{"id":"b"}\n\ndata:{"id":"c"}');
    expect(received).toEqual(['a', 'b']);
    sendChunk(first + 'data:{"id":"b"}\n\ndata:{"id":"c"}\n\n');
    expect(received).toEqual(['a', 'b', 'c']);

    subscription.unsubscribe();
    expect(stream.cancelled).toBeTrue();
  });
});
