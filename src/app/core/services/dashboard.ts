import { Injectable, inject } from '@angular/core';
import { Observable, catchError, forkJoin, map, of } from 'rxjs';

import { AuthService } from '../auth/auth.service';
import { Entity } from '../models/entity';
import { IncidentStatistics } from '../models/incident';
import { Municipality } from '../models/municipality';
import { OperationalResource } from '../models/operational-resource';
import { AdminUser, PenaltyHistoryEntry } from '../models/user';
import { GeneralReport, buildGeneralReport } from '../reports/general/general-report';
import { EntityService } from './entity';
import { IncidentService } from './incident';
import { MunicipalityService } from './municipality';
import { OperationalResourceService } from './operational-resource';
import { UserAdminService } from './user-admin';

export interface DashboardCount {
  key: string;
  total: number;
}

export interface DashboardSummary {
  totalEntities: number;
  totalResources: number;
  totalActiveEntities: number;
  totalInactiveEntities: number;
  availableResources: number;
  busyResources: number;
  maintenanceResources: number;
  outOfServiceResources: number;
  totalEntityTypes: number;
  totalResourcesCategories: number;
  availableResourcesPercentage: number;
  activeEntitiesPercentage: number;
  totalIncidents: number;
  incidentsByStatus: DashboardCount[];
  incidentsByType: DashboardCount[];
  incidentsBySeverity: DashboardCount[];
}

/** `fuera de servicio`, `Fuera-de-servicio` → `FUERA_DE_SERVICIO`. */
export function normalizeStatus(value: string | null | undefined): string {
  return String(value || '')
    .trim()
    .toUpperCase()
    .replaceAll(' ', '_')
    .replaceAll('-', '_');
}

export function getRoundedPercentage(value: number, total: number): number {
  return total ? Math.round((value * 100) / total) : 0;
}

/** Counts by key, largest first, with `EN_ATENCION` shown as `En atencion`. */
export function toCountList(counts: Record<string, number> | undefined): DashboardCount[] {
  return Object.entries(counts ?? {})
    .map(([key, total]) => {
      const text = key.replace(/_/g, ' ').toLowerCase();
      return { key: text.charAt(0).toUpperCase() + text.slice(1), total };
    })
    .sort((a, b) => b.total - a.total);
}

export function buildDashboardSummary(
  entities: Entity[],
  resources: OperationalResource[],
  incidents: IncidentStatistics | null
): DashboardSummary {
  const activeEntities = entities.filter((e) => normalizeStatus(e.estado) === 'ACTIVO').length;
  const countResources = (status: string) =>
    resources.filter((r) => normalizeStatus(r.estadoDisponibilidad) === status).length;
  const availableResources = countResources('DISPONIBLE');

  return {
    totalEntities: entities.length,
    totalResources: resources.length,
    totalActiveEntities: activeEntities,
    totalInactiveEntities: entities.length - activeEntities,
    availableResources,
    busyResources: countResources('OCUPADO'),
    maintenanceResources: countResources('MANTENIMIENTO'),
    outOfServiceResources: countResources('FUERA_DE_SERVICIO'),
    totalEntityTypes: new Set(entities.map((e) => e.entityType).filter(Boolean)).size,
    totalResourcesCategories: new Set(resources.map((r) => r.categoria).filter(Boolean)).size,
    availableResourcesPercentage: getRoundedPercentage(availableResources, resources.length),
    activeEntitiesPercentage: getRoundedPercentage(activeEntities, entities.length),
    totalIncidents: incidents?.total ?? 0,
    incidentsByStatus: toCountList(incidents?.byStatus),
    incidentsByType: toCountList(incidents?.byType),
    incidentsBySeverity: toCountList(incidents?.bySeverity)
  };
}

/** A failing module must not break the dashboard or the report: it falls back to `empty`. */
function orEmpty<T>(source: Observable<T>, empty: T, label: string): Observable<T> {
  return source.pipe(
    catchError((err) => {
      console.error(`Dashboard: ${label}`, err);
      return of(empty);
    })
  );
}

/** Dashboard and general report data, scoped by the session (entity staff see only their entity). */
@Injectable({ providedIn: 'root' })
export class DashboardService {
  private readonly auth = inject(AuthService);
  private readonly entityService = inject(EntityService);
  private readonly resourceService = inject(OperationalResourceService);
  private readonly incidentService = inject(IncidentService);
  private readonly municipalityService = inject(MunicipalityService);
  private readonly userAdminService = inject(UserAdminService);

  loadSummary(): Observable<DashboardSummary> {
    const entityId = this.auth.isAdmin() ? null : this.auth.getEntityId();
    const entities$ = entityId
      ? this.entityService.getById(entityId).pipe(map((e) => (e ? [e] : [])))
      : this.entityService.listEntities();
    const resources$ = entityId
      ? this.resourceService.getByEntity(entityId)
      : this.resourceService.listResources();

    return forkJoin({
      entities: orEmpty(entities$, [] as Entity[], 'entidades'),
      resources: orEmpty(resources$, [] as OperationalResource[], 'recursos'),
      incidents: orEmpty(this.incidentService.getStatistics(), null, 'incidentes')
    }).pipe(
      map(({ entities, resources, incidents }) =>
        buildDashboardSummary(entities, resources, incidents)
      )
    );
  }

  /** SUPER_ADMIN gets every municipality; a municipality only its own scope (the backend enforces it). */
  loadGeneralReport(): Observable<GeneralReport> {
    const isGlobal = this.auth.isAdmin();
    const municipalityId = this.auth.getMunicipalityId();
    return forkJoin({
      municipalities: orEmpty(
        isGlobal
          ? this.municipalityService.listMunicipalities()
          : this.municipalityService.getMunicipality(municipalityId!).pipe(map((m) => [m])),
        [] as Municipality[],
        'municipalidades'
      ),
      entities: orEmpty(this.entityService.listEntities(), [] as Entity[], 'entidades'),
      resources: orEmpty(
        this.resourceService.listResources(),
        [] as OperationalResource[],
        'recursos'
      ),
      users: orEmpty(
        isGlobal ? this.userAdminService.listUsers() : this.userAdminService.listEntityStaff(),
        [] as AdminUser[],
        'usuarios'
      ),
      penalties: orEmpty(
        this.userAdminService.listPenaltyHistory(),
        [] as PenaltyHistoryEntry[],
        'castigos'
      ),
      incidents: orEmpty(
        this.incidentService.getStatistics(),
        null as IncidentStatistics | null,
        'incidentes'
      )
    }).pipe(
      map((d) => {
        const scope = isGlobal
          ? 'Todas las municipalidades'
          : (d.municipalities[0]?.businessName ?? 'Su municipalidad');
        return buildGeneralReport({ isGlobal, scope, ...d });
      })
    );
  }
}
