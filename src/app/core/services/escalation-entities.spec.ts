import { EntityDetail, Incident } from '../models/incident';
import {
  buildEscalationHistory,
  entitiesForEmergencyType,
  filterAndSortEntities,
  toSelectableEntity
} from './escalation-entities';

describe('escalation-entities (STD-011)', () => {
  const entity = (id: string, businessName: string, entityType: string, distanciaKm = 1) =>
    ({ id, businessName, entityType, distanciaKm, operadoresActivos: 1 }) as EntityDetail;
  const incident = {
    id: 'a'.repeat(24),
    trackingCode: 'INC-1',
    emergencyType: 'INCENDIO',
    responsibleEntityIds: ['own', 'e2'],
    logEvents: [{ action: 'DERIVACION', detail: `a ${'b'.repeat(24)}`, date: '' }]
  } as unknown as Incident;

  it('marca la recomendada y la que ya está en la sala', () => {
    const item = toSelectableEntity(entity('e2', 'Compañía B49', 'BOMBEROS'), incident);
    expect(item.isRecommended).toBeTrue();
    expect(item.isAlreadyInRoom).toBeTrue();
    expect(item.icon).toBe('🚒');
  });

  it('filtra por chip y texto, y ordena por distancia o nombre', () => {
    const list = [
      entity('1', 'Zeta Bomberos', 'BOMBEROS', 1),
      entity('2', 'Alfa Bomberos', 'BOMBEROS', 5),
      entity('3', 'Comisaría Sur', 'POLICIA', 2)
    ];
    const ids = (order: 'distance' | 'name', typeFilter = 'all', query = '') =>
      filterAndSortEntities(list, incident, { query, typeFilter, order }).map((e) => e.id);

    expect(ids('distance')).toEqual(['1', '3', '2']);
    expect(ids('name', 'BOMBEROS')).toEqual(['2', '1']);
    expect(ids('distance', 'all', 'comis')).toEqual(['3']);
  });

  it('deja fuera la propia entidad y las de otro tipo', () => {
    const list = [
      entity('own', 'Propia', 'BOMBEROS'),
      entity('2', 'B', 'BOMBEROS'),
      entity('3', 'C', 'SALUD')
    ];
    expect(entitiesForEmergencyType(list, 'own', 'INCENDIO').map((e) => e.id)).toEqual(['2']);
    expect(entitiesForEmergencyType(list, '', 'INCENDIO')).toEqual([]);
  });

  it('el historial muestra el apoyo activo y cambia ids por nombres', () => {
    const history = buildEscalationHistory(incident, 'own', {
      entities: [
        { ...entity('b'.repeat(24), 'Hospital Rezola', 'SALUD') },
        entity('e2', 'B49', 'BOMBEROS')
      ],
      incidents: [],
      alerts: []
    });
    expect(history.map((h) => h.type)).toEqual(['APOYO', 'DERIVAR']);
    expect(history[0].title).toBe('Apoyo activo · B49');
    expect(history[1].detail).toBe('a Hospital Rezola');
    expect(history[1].formattedDate).toBe('--');
  });
});
