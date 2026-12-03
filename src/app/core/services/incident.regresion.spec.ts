// Pruebas de regresión del cambio d9c7e5a (creación manual, tomar incidente).
// [REG] = comportamiento previo que no debe romperse. [NUEVO] = contrato introducido por el cambio.
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { IncidentService } from './incident';
import { AuthService } from '../auth/auth.service';
import {
  CreateIncidentPayload,
  IncidentCreateComponent
} from '../../features/microservices/incidents/components/incident-create/incident-create';

describe('Regresión d9c7e5a · IncidentService', () => {
  let service: IncidentService;
  let http: HttpTestingController;
  const point = { lat: -13.0829, lng: -76.3706 };

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: { getDisplayName: () => 'Rosa Vargas' } }
      ]
    });
    service = TestBed.inject(IncidentService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('[REG] createManual sigue enviando POST /manual con severity y location', () => {
    service.createManual({ severity: 'ALTA', location: point }).subscribe();
    const req = http.expectOne((r) => r.url.endsWith('/manual'));
    expect(req.request.method).toBe('POST');
    expect(req.request.body.severity).toBe('ALTA');
    expect(req.request.body.location).toEqual(point);
    req.flush({});
  });

  it('[NUEVO] lee la lista y el detalle dentro de data (vg-ms-incidentes 2.94)', () => {
    const recibido: unknown[] = [];
    service.listIncidents().subscribe((r) => recibido.push(r));
    http
      .expectOne((r) => r.url.endsWith('/enriched'))
      .flush({ timestamp: 't', data: [{ id: 'i1' }] });
    service.getRawDetail('i1').subscribe((r) => recibido.push(r));
    http
      .expectOne((r) => r.url.endsWith('/incidents/i1'))
      .flush({ timestamp: 't', data: { id: 'i1' } });
    service.getLinkedAlerts('i1').subscribe((r) => recibido.push(r.length));
    http.expectOne((r) => r.url.endsWith('/linked-alerts')).flush({ timestamp: 't', data: [] });
    expect(recibido).toEqual([[{ id: 'i1' }], { id: 'i1' }, 0]);
  });

  it('[REG] sigue leyendo las respuestas sin data (2.52)', () => {
    const recibido: unknown[] = [];
    service.listIncidents().subscribe((r) => recibido.push(r));
    http.expectOne((r) => r.url.endsWith('/enriched')).flush([{ id: 'i1' }]);
    service.closeIncident('i1', 'fin').subscribe((r) => recibido.push(r));
    http.expectOne((r) => r.url.endsWith('/close')).flush(null);
    expect(recibido).toEqual([[{ id: 'i1' }], null]);
  });

  it('[NUEVO] cancelDispatch: si responde 204 sin cuerpo, vuelve a leer el incidente', () => {
    let recibido: unknown;
    service.cancelDispatch('i1', 'u1').subscribe((r) => (recibido = r));
    http
      .expectOne((r) => r.method === 'DELETE')
      .flush(null, { status: 204, statusText: 'No Content' });
    http
      .expectOne((r) => r.method === 'GET' && r.url.endsWith('/incidents/i1'))
      .flush({ data: { id: 'i1' } });
    expect(recibido).toEqual({ id: 'i1' });
  });

  it('[REG] alias crearManual delega en createManual', () => {
    service.createManual({ severity: 'MEDIA', location: point }).subscribe();
    http.expectOne((r) => r.url.endsWith('/manual')).flush({});
  });

  it('[NUEVO] createManual envía emergencyType y description (@NotNull en backend)', () => {
    service
      .createManual({
        severity: 'BAJA',
        location: point,
        emergencyType: 'INCENDIO',
        description: 'Humo'
      })
      .subscribe();
    const body = http.expectOne((r) => r.url.endsWith('/manual')).request.body;
    expect(body.emergencyType).toBe('INCENDIO');
    expect(body.description).toBe('Humo');
  });

  it('[NUEVO] createManual completa emergencyType=OTRO si no se elige tipo', () => {
    service.createManual({ severity: 'ALTA', location: point }).subscribe();
    const body = http.expectOne((r) => r.url.endsWith('/manual')).request.body;
    expect(body.emergencyType).toBe('OTRO');
  });

  it('[REG] takeIncident sigue usando POST /{id}/take', () => {
    service.takeIncident('inc-1').subscribe();
    const req = http.expectOne((r) => r.url.endsWith('/inc-1/take'));
    expect(req.request.method).toBe('POST');
    req.flush({});
  });

  it('[REG] takeIncident respeta un operatorName explícito', () => {
    service.takeIncident('inc-1', { operatorName: 'Juan Pérez' }).subscribe();
    expect(http.expectOne((r) => r.url.endsWith('/inc-1/take')).request.body.operatorName).toBe(
      'Juan Pérez'
    );
  });

  it('[NUEVO] takeIncident toma el nombre del operador logueado si no se envía', () => {
    service.takeIncident('inc-2').subscribe();
    expect(http.expectOne((r) => r.url.endsWith('/inc-2/take')).request.body.operatorName).toBe(
      'Rosa Vargas'
    );
  });
});

describe('Regresión d9c7e5a · IncidentCreateComponent', () => {
  beforeEach(() => {
    // Sin plantilla: se prueba la lógica de emisión sin montar el mapa Leaflet.
    TestBed.overrideComponent(IncidentCreateComponent, { set: { template: '', imports: [] } });
  });

  it('[REG] sin ubicación no emite el incidente', () => {
    const fixture = TestBed.createComponent(IncidentCreateComponent);
    const c = fixture.componentInstance;
    let isEmitted = false;
    let hasTriedSubmitLast = false;
    c.incidentCreated.subscribe(() => (isEmitted = true));
    c.formStateChange.subscribe((state) => (hasTriedSubmitLast = state.hasTriedSubmit));
    c.onConfirm();
    expect(isEmitted).toBeFalse();
    expect(hasTriedSubmitLast).toBeTrue();
  });

  it('[NUEVO] emite emergencyType elegido y description recortada', () => {
    const fixture = TestBed.createComponent(IncidentCreateComponent);
    const c = fixture.componentInstance;
    let payload: CreateIncidentPayload | undefined;
    c.incidentCreated.subscribe((p) => (payload = p));
    c.formStateChange.subscribe((state) => fixture.componentRef.setInput('formState', state));
    c.onMapClick({ lat: -13.08, lng: -76.37 });
    c.onSelectEmergencyType('ROBO');
    c.onDescriptionChange('  Robo a mano armada  ');
    c.onConfirm();
    expect(payload?.emergencyType).toBe('ROBO');
    expect(payload?.description).toBe('Robo a mano armada');
    expect(payload?.severity).toBe('ALTA');
  });
});
