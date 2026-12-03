import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { of } from 'rxjs';
import { IncidentEscalationContainerComponent } from './incident-escalation';
import { IncidentService } from '../../../../../core/services/incident';
import { AuthService } from '../../../../../core/auth/auth.service';
import { EntityService } from '../../../../../core/services/entity';
import { IncidentEscalationService } from '../../../../../core/services/incident-escalation';
import { CivicToastService } from '../../../../../shared/services/civic-toast.service';

describe('IncidentEscalationContainerComponent', () => {
  let component: IncidentEscalationContainerComponent;
  let fixture: ComponentFixture<IncidentEscalationContainerComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [IncidentEscalationContainerComponent],
      providers: [
        provideHttpClient(),
        {
          provide: IncidentService,
          useValue: {
            escalarIncidente: () => of({}),
            obtenerIncidentePorId: () => of({})
          }
        },
        {
          provide: AuthService,
          useValue: {
            obtenerSesion: () => null,
            tieneRol: () => true,
            getEntityId: () => 'ENT_01',
            getUserId: () => 'USR_01'
          }
        },
        {
          provide: EntityService,
          useValue: {
            listEntities: () => of([])
          }
        }
      ]
    }).compileComponents();

    fixture = TestBed.createComponent(IncidentEscalationContainerComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('incident', {
      id: 'test-123',
      trackingCode: 'INC-001',
      emergencyType: 'ACCIDENTE_TRANSITO',
      currentStatus: 'EN_ATENCION',
      escalationHistory: []
    });
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});

describe('IncidentEscalationContainerComponent: flujo de apoyo con signals', () => {
  it('elige una entidad, envía el apoyo y limpia el formulario', () => {
    const requestSupport = jasmine.createSpy('requestSupport').and.returnValue(of({}));
    TestBed.configureTestingModule({
      imports: [IncidentEscalationContainerComponent],
      providers: [
        {
          provide: IncidentEscalationService,
          useValue: {
            getCurrentEntityId: () => 'own',
            loadAvailableEntities: () =>
              of([
                { id: 'own', businessName: 'Propia', entityType: 'POLICIA' },
                { id: 'e2', businessName: 'Bomberos B49', entityType: 'BOMBEROS', distanciaKm: 2 }
              ]),
            loadLastOperatorAction: () => null,
            saveLastOperatorAction: () => undefined,
            requestSupport
          }
        },
        {
          provide: CivicToastService,
          useValue: { showSuccess: () => undefined, showError: () => undefined }
        }
      ]
    });
    const fixture = TestBed.createComponent(IncidentEscalationContainerComponent);
    fixture.componentRef.setInput('incident', {
      id: 'i1',
      trackingCode: 'INC-1',
      emergencyType: 'INCENDIO',
      responsibleEntityIds: ['own']
    });
    fixture.detectChanges();
    const component = fixture.componentInstance;

    component.onSetMode('APOYO');
    expect(component.filteredSupportEntities().map((e) => e.id)).toEqual(['e2']);
    component.onSelectSupportEntity(component.recommendedSupportEntities()[0]);
    component.supportReason.set('Fuego en el segundo piso');
    expect(component.selectedSupportEntity()?.businessName).toBe('Bomberos B49');

    component.onConfirmSupport();
    expect(requestSupport).toHaveBeenCalledWith('i1', 'e2', 'Fuego en el segundo piso');
    expect(component.activeMode()).toBe('NINGUNO');
    expect(component.supportTargetId()).toBe('');
    expect(component.lastOperatorAction()).toBe('APOYO');
  });
});
