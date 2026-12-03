import { ComponentFixture, TestBed } from '@angular/core/testing';
import { IncidentListComponent } from './incident-list';
import { IncidentWithEntities } from '../../../../../core/models/incident';

describe('IncidentListComponent', () => {
  let component: IncidentListComponent;
  let fixture: ComponentFixture<IncidentListComponent>;

  const mockIncidents: IncidentWithEntities[] = [
    {
      id: 'inc-1',
      trackingCode: 'INC-2026-001',
      emergencyType: 'INCENDIO',
      severity: 'ALTA',
      currentStatus: 'VERIFICACION_PENDIENTE',
      createdAt: '2026-10-27T12:00:00Z',
      assignedOperator: null,
      responsibleEntities: [],
      responsibleEntityIds: ['ENT_1'],
      location: { lat: -13.08, lng: -76.37 }
    },
    {
      id: 'inc-2',
      trackingCode: 'INC-2026-002',
      emergencyType: 'SALUD',
      severity: 'MEDIA',
      currentStatus: 'EN_ATENCION',
      createdAt: '2026-10-27T12:05:00Z',
      assignedOperator: { id: 'OP_1', fullName: 'Carlos Operador' },
      responsibleEntities: [],
      responsibleEntityIds: ['ENT_1'],
      location: { lat: -13.09, lng: -76.38 }
    },
    {
      id: 'inc-3',
      trackingCode: 'INC-2026-003',
      emergencyType: 'SEGURIDAD',
      severity: 'BAJA',
      currentStatus: 'RESUELTO',
      createdAt: '2026-10-27T12:10:00Z',
      assignedOperator: { id: 'OP_1', fullName: 'Carlos Operador' },
      responsibleEntities: [],
      responsibleEntityIds: ['ENT_1'],
      location: { lat: -13.1, lng: -76.39 }
    }
  ];

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [IncidentListComponent]
    }).compileComponents();

    fixture = TestBed.createComponent(IncidentListComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('incidents', mockIncidents);
    fixture.componentRef.setInput('filteredIncidents', [mockIncidents[0]]);
    fixture.componentRef.setInput('pendingCount', 1);
    fixture.componentRef.setInput('myIncidentsCount', 1);
    fixture.componentRef.setInput('historyCount', 1);
    fixture.componentRef.setInput('isAdmin', false);
    fixture.detectChanges();
  });

  it('debe crearse correctamente como componente presentacional', () => {
    expect(component).toBeTruthy();
    expect(component.incidents().length).toBe(3);
    expect(component.filteredIncidents().length).toBe(1);
    expect(component.pendingCount()).toBe(1);
    expect(component.myIncidentsCount()).toBe(1);
    expect(component.historyCount()).toBe(1);
  });

  it('debe emitir tabChanged al cambiar de pestaña sin mutar estado propio', () => {
    const tabSpy = spyOn(component.tabChanged, 'emit');

    component.onChangeTab('PENDIENTES');
    expect(tabSpy).not.toHaveBeenCalled();

    component.onChangeTab('MIS_INCIDENTES');
    expect(tabSpy).toHaveBeenCalledWith('MIS_INCIDENTES');
  });

  it('debe emitir eventos de filtro y limpieza hacia el contenedor', () => {
    const searchSpy = spyOn(component.searchTermChanged, 'emit');
    const clearSpy = spyOn(component.filtersCleared, 'emit');

    component.onSearchTermChange('INC-2026');
    component.onClearFilters();

    expect(searchSpy).toHaveBeenCalledWith('INC-2026');
    expect(clearSpy).toHaveBeenCalled();
  });

  it('debe emitir detailSelected al seleccionar un incidente', () => {
    const detailSpy = spyOn(component.detailSelected, 'emit');
    component.onOpenDetail(mockIncidents[0]);
    expect(detailSpy).toHaveBeenCalledWith(mockIncidents[0]);
  });
});
