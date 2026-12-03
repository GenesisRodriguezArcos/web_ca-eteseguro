import { Entity } from '../models/entity';
import { IncidentStatistics } from '../models/incident';
import { OperationalResource } from '../models/operational-resource';
import { buildDashboardSummary } from './dashboard';

describe('buildDashboardSummary', () => {
  it('counts entities and resources by normalized status and sorts incident counts', () => {
    const entities = [
      { estado: 'activo', entityType: 'BOMBEROS' },
      { estado: 'INACTIVO', entityType: 'BOMBEROS' },
      { estado: 'ACTIVO', entityType: 'POLICIA' }
    ] as Entity[];
    const resources = [
      { estadoDisponibilidad: 'disponible', categoria: 'VEHICULO' },
      { estadoDisponibilidad: 'Fuera de servicio', categoria: 'VEHICULO' },
      { estadoDisponibilidad: 'OCUPADO', categoria: null }
    ] as OperationalResource[];
    const incidents = {
      total: 5,
      byStatus: { NUEVO: 1, EN_ATENCION: 4 },
      byType: {},
      bySeverity: {}
    } as IncidentStatistics;

    const summary = buildDashboardSummary(entities, resources, incidents);

    expect(summary.totalActiveEntities).toBe(2);
    expect(summary.totalInactiveEntities).toBe(1);
    expect(summary.activeEntitiesPercentage).toBe(67);
    expect(summary.availableResources).toBe(1);
    expect(summary.outOfServiceResources).toBe(1);
    expect(summary.totalEntityTypes).toBe(2);
    expect(summary.totalResourcesCategories).toBe(1);
    expect(summary.incidentsByStatus).toEqual([
      { key: 'En atencion', total: 4 },
      { key: 'Nuevo', total: 1 }
    ]);
  });

  it('returns zeros without data', () => {
    const summary = buildDashboardSummary([], [], null);
    expect(summary.totalIncidents).toBe(0);
    expect(summary.availableResourcesPercentage).toBe(0);
    expect(summary.incidentsByType).toEqual([]);
  });
});
