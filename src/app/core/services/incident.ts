import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, of } from 'rxjs';
import { map, switchMap } from 'rxjs/operators';
import { API_PATHS, buildApiUrl } from '../config/api-config';
import { AuthService } from '../auth/auth.service';
import { Envelope, unwrapData } from '../utils/envelope';
import {
  AvailableDispatchUnit,
  EmergencyType,
  Incident,
  IncidentStatistics,
  IncidentStatus,
  IncidentWithEntities,
  LinkedAlertDTO,
  RawLinkedAlert,
  normalizeLinkedAlert,
  ReopenIncidentRequest
} from '../models/incident';
import {
  DeriveIncidentRequest,
  SplitIncidentRequest,
  MergeIncidentRequest,
  SupportRequest,
  TakeIncidentRequest,
  TransferIncidentRequest,
  VerifyIncidentRequest
} from '../models/operator-request';

/**
 * Servicio de incidentes / emergencias.
 *
 * Apunta al `IncidenteEnriquecidoController` del microservicio `vg-ms-emergencias`,
 * que devuelve cada incidente con la lista de entidades responsables resuelta.
 */
@Injectable({ providedIn: 'root' })
export class IncidentService {
  private readonly http = inject(HttpClient);
  private readonly authService = inject(AuthService);

  private readonly apiUrl = buildApiUrl(API_PATHS.enrichedIncidents);
  private readonly incidentsBaseUrl = buildApiUrl(API_PATHS.incident);

  /**
   * Live incident changes from the gateway (SSE). Emits nothing without a session or a browser;
   * unsubscribing closes the stream.
   */
  streamIncidentEvents(): Observable<IncidentWithEntities> {
    return new Observable<IncidentWithEntities>((subscriber) => {
      const token = this.authService.getToken();
      if (!token || typeof EventSource === 'undefined') {
        subscriber.complete();
        return undefined;
      }
      const source = new EventSource(
        buildApiUrl(`${API_PATHS.incident}/stream?access_token=${encodeURIComponent(token)}`)
      );
      const onEvent = (event: MessageEvent<string>) => {
        try {
          subscriber.next(JSON.parse(event.data) as IncidentWithEntities);
        } catch {
          // A malformed event is skipped; the next one or a reload brings the state.
        }
      };
      source.addEventListener('incident-event', onEvent);
      source.addEventListener('incidente-event', onEvent);
      source.onmessage = onEvent;
      return () => source.close();
    });
  }

  /** Lista incidentes enriquecidos visibles para el usuario actual. */
  listIncidents(): Observable<IncidentWithEntities[]> {
    return this.http
      .get<Envelope<IncidentWithEntities[]>>(this.apiUrl)
      .pipe(map((response) => unwrapData<IncidentWithEntities[]>(response)));
  }

  /** Obtiene las estadísticas agregadas de incidentes. */
  getStatistics(): Observable<IncidentStatistics> {
    return this.http
      .get<Envelope<IncidentStatistics>>(`${this.incidentsBaseUrl}/stats`)
      .pipe(map((response) => unwrapData<IncidentStatistics>(response)));
  }

  /** Detalle enriquecido de un incidente por ID. */
  getById(id: string): Observable<IncidentWithEntities> {
    return this.http
      .get<Envelope<IncidentWithEntities>>(`${this.apiUrl}/${id}`)
      .pipe(map((response) => unwrapData<IncidentWithEntities>(response)));
  }

  /** Crea un incidente manualmente (operador de turno). */
  createManual(payload: {
    severity: string;
    location: { lat: number; lng: number };
    emergencyType?: EmergencyType;
    description?: string;
  }): Observable<unknown> {
    const body = {
      severity: payload.severity,
      location: payload.location,
      emergencyType: payload.emergencyType || 'OTRO',
      description: payload.description || 'Incidente registrado manualmente'
    };
    return this.http
      .post<Envelope<unknown>>(`${this.incidentsBaseUrl}/manual`, body)
      .pipe(map((response) => unwrapData<unknown>(response)));
  }

  /** Cierra un incidente (requiere ADMIN o entidad responsable). */
  closeIncident(id: string, finalResolution: string): Observable<Incident | null> {
    return this.http
      .patch<Envelope<Incident | null>>(`${this.incidentsBaseUrl}/${id}/close`, {
        reason: finalResolution,
        motivo: finalResolution,
        finalResolution,
        closingReason: finalResolution,
        tipoResolucion: 'ATENDIDO'
      })
      .pipe(map((response) => unwrapData<Incident | null>(response)));
  }

  /** Traspaso de mando a otra entidad. */
  handoffCommand(
    id: string,
    payload: { newCommandEntityId: string; justification: string }
  ): Observable<unknown> {
    return this.http
      .post<Envelope<unknown>>(`${this.incidentsBaseUrl}/${id}/handoff`, payload)
      .pipe(map((response) => unwrapData<unknown>(response)));
  }

  /** Reabre un incidente cerrado (requiere ADMIN o entidad responsable). */
  reopenIncident(id: string, request: ReopenIncidentRequest): Observable<Incident> {
    return this.http
      .patch<Envelope<Incident>>(`${this.incidentsBaseUrl}/${id}/reopen`, request)
      .pipe(map((response) => unwrapData<Incident>(response)));
  }

  /** Cambia gravedad / estado del incidente. */
  updateIncident(
    id: string,
    changes: { severity?: string; currentStatus?: IncidentStatus }
  ): Observable<unknown> {
    return this.http
      .put<Envelope<unknown>>(`${this.incidentsBaseUrl}/${id}`, changes)
      .pipe(map((response) => unwrapData<unknown>(response)));
  }

  // FUNCIONALIDADES DEL OPERADOR
  /** Asigna el incidente al operador logueado. */
  takeIncident(id: string, request?: TakeIncidentRequest): Observable<Incident> {
    const operatorName =
      request?.operatorName?.trim() || this.authService.getDisplayName() || 'Operador';
    return this.http
      .post<Envelope<Incident>>(`${this.incidentsBaseUrl}/${id}/take`, { operatorName })
      .pipe(map((response) => unwrapData<Incident>(response)));
  }

  /** Verifica gravedad y estado (Triage). */
  verifyIncident(id: string, request: VerifyIncidentRequest): Observable<Incident> {
    return this.http
      .post<Envelope<Incident>>(`${this.incidentsBaseUrl}/${id}/verify`, request)
      .pipe(map((response) => unwrapData<Incident>(response)));
  }

  /** Solicita apoyo a otra entidad (sala de crisis). */
  requestSupport(id: string, request: SupportRequest): Observable<Incident> {
    return this.http
      .post<Envelope<Incident>>(`${this.incidentsBaseUrl}/${id}/support`, request)
      .pipe(map((response) => unwrapData<Incident>(response)));
  }

  /** Lista unidades disponibles ordenadas por distancia y ETA estimado para el incidente. */
  getAvailableDispatchUnits(incidentId: string): Observable<AvailableDispatchUnit[]> {
    return this.http
      .get<Envelope<AvailableDispatchUnit[]>>(
        `${this.incidentsBaseUrl}/${incidentId}/dispatch/available-units`
      )
      .pipe(map((response) => unwrapData<AvailableDispatchUnit[]>(response)));
  }

  /** Registra despacho de unidad. */
  dispatchUnit(id: string, unitId: string): Observable<Incident> {
    return this.http
      .post<Envelope<Incident>>(`${this.incidentsBaseUrl}/${id}/dispatch`, null, {
        params: { unitId }
      })
      .pipe(map((response) => unwrapData<Incident>(response)));
  }

  /** Cancela despacho de unidad. */
  cancelDispatch(incidentId: string, unitId: string): Observable<Incident> {
    return this.http
      .delete<Envelope<Incident | null>>(
        `${this.incidentsBaseUrl}/${incidentId}/dispatch/${unitId}`
      )
      .pipe(
        map((response) => unwrapData<Incident | null>(response)),
        // Desde la 2.94 responde 204 sin cuerpo: se vuelve a leer el incidente.
        switchMap((incident) => (incident ? of(incident) : this.getRawDetail(incidentId)))
      );
  }

  /** Actualiza estado táctico de unidad despachada. */
  updateTacticalStatus(incidentId: string, unitId: string, status: string): Observable<Incident> {
    return this.http
      .patch<Envelope<Incident>>(
        `${this.incidentsBaseUrl}/${incidentId}/dispatch/${unitId}/status`,
        null,
        { params: { status } }
      )
      .pipe(map((response) => unwrapData<Incident>(response)));
  }

  /** Agrega nota a la bitácora del incidente. */
  addLogbookNote(id: string, action: string, detail: string): Observable<Incident> {
    return this.http
      .post<Envelope<Incident>>(`${this.incidentsBaseUrl}/${id}/logbook`, { action, detail })
      .pipe(map((response) => unwrapData<Incident>(response)));
  }

  /** Obtiene detalle crudo de MongoDB. */
  getRawDetail(id: string): Observable<Incident> {
    return this.http
      .get<Envelope<Incident>>(`${this.incidentsBaseUrl}/${id}`)
      .pipe(map((response) => unwrapData<Incident>(response)));
  }

  /** Obtiene alertas vinculadas al incidente. */
  getLinkedAlerts(id: string): Observable<LinkedAlertDTO[]> {
    return this.http
      .get<Envelope<RawLinkedAlert[]>>(`${this.incidentsBaseUrl}/${id}/linked-alerts`)
      .pipe(
        map((response) => unwrapData<RawLinkedAlert[]>(response)),
        map((items) => (items || []).map(normalizeLinkedAlert))
      );
  }

  // OPERACIONES DE ESCALAMIENTO
  transferIncident(id: string, request: TransferIncidentRequest): Observable<Incident> {
    return this.http
      .post<Envelope<Incident>>(`${this.incidentsBaseUrl}/${id}/transfer`, request)
      .pipe(map((response) => unwrapData<Incident>(response)));
  }

  splitIncident(id: string, request: SplitIncidentRequest): Observable<Incident> {
    return this.http
      .post<Envelope<Incident>>(`${this.incidentsBaseUrl}/${id}/split`, request)
      .pipe(map((response) => unwrapData<Incident>(response)));
  }

  mergeIncident(mainId: string, request: MergeIncidentRequest): Observable<Incident> {
    return this.http
      .post<Envelope<Incident>>(`${this.incidentsBaseUrl}/${mainId}/merge`, request)
      .pipe(map((response) => unwrapData<Incident>(response)));
  }

  deriveIncident(id: string, request: DeriveIncidentRequest): Observable<Incident> {
    return this.http
      .post<Envelope<Incident>>(`${this.incidentsBaseUrl}/${id}/derive`, request)
      .pipe(map((response) => unwrapData<Incident>(response)));
  }

  /** Conjunto fijo de tipos de emergencia conocidos. */
  readonly emergencyTypes: readonly { value: EmergencyType; label: string }[] = [
    { value: 'ACCIDENTE_TRANSITO', label: 'Accidente de tránsito' },
    { value: 'INCENDIO', label: 'Incendio' },
    { value: 'SALUD', label: 'Salud' },
    { value: 'EMERGENCIA_MEDICA', label: 'Emergencia médica' },
    { value: 'ROBO', label: 'Robo' },
    { value: 'VIOLENCIA', label: 'Violencia' },
    { value: 'SEGURIDAD', label: 'Seguridad' },
    { value: 'DESASTRE_NATURAL', label: 'Desastre natural' },
    { value: 'EXPLOSION', label: 'Explosión' },
    { value: 'OTRO', label: 'Otro' }
  ];

  /** Estados disponibles para filtro. */
  readonly incidentStatuses: readonly { value: IncidentStatus | 'TODOS'; label: string }[] = [
    { value: 'TODOS', label: 'Todos' },
    { value: 'NUEVO', label: 'Nuevo' },
    { value: 'EN_ATENCION', label: 'En atención' },
    { value: 'VERIFICACION_PENDIENTE', label: 'Verificación pendiente' },
    { value: 'CERRADO', label: 'Cerrado' },
    { value: 'ELIMINADO', label: 'Eliminado' }
  ];
}
