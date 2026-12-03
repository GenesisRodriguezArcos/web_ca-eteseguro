import { IncidentWithEntities, isIncidentInEntityScope, upsertIncident } from './incident';

const incident = (id: string, extra: Partial<IncidentWithEntities> = {}) =>
  ({ id, responsibleEntityIds: [], ...extra }) as unknown as IncidentWithEntities;

describe('incident live changes', () => {
  it('scopes staff to their entity and lets admins see everything', () => {
    const inc = incident('1', { responsibleEntityIds: ['e-1'] });
    expect(isIncidentInEntityScope(inc, false, 'e-1')).toBeTrue();
    expect(isIncidentInEntityScope(inc, false, 'e-2')).toBeFalse();
    expect(isIncidentInEntityScope(inc, true, 'e-2')).toBeTrue();
  });

  it('merges known incidents and adds new ones only in scope', () => {
    const list = [incident('1', { severity: 'BAJA' } as Partial<IncidentWithEntities>)];
    const merged = upsertIncident(
      list,
      incident('1', { severity: 'ALTA' } as Partial<IncidentWithEntities>),
      false
    );
    expect(merged[0].severity as string).toBe('ALTA');
    expect(upsertIncident(list, incident('2'), true).map((i) => i.id)).toEqual(['2', '1']);
    expect(upsertIncident(list, incident('2'), false)).toBe(list);
  });
});
