import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { of, throwError } from 'rxjs';
import { IncidentCommunicationsContainerComponent } from './incident-communications';
import { CommunicationsService } from '../../../../../core/services/communications';
import { AuthService } from '../../../../../core/auth/auth.service';
import { CivicToastService } from '../../../../../shared/services/civic-toast.service';
import { CommunicationMessage } from '../../../../../core/models/communication-message';
import { IncidentWithEntities } from '../../../../../core/models/incident';

describe('IncidentCommunicationsContainerComponent', () => {
  let component: IncidentCommunicationsContainerComponent;
  let fixture: ComponentFixture<IncidentCommunicationsContainerComponent>;
  let mockCommsService: jasmine.SpyObj<CommunicationsService>;
  let mockToastService: jasmine.SpyObj<CivicToastService>;

  const mockIncident = {
    id: 'inc-999',
    trackingCode: 'INC-2026-999',
    emergencyType: 'INCENDIO',
    currentStatus: 'EN_ATENCION',
    assignedOperator: { fullName: 'Operador PNP' }
  } as any;

  const sampleMessages: CommunicationMessage[] = [
    {
      id: 'msg-1',
      incidentId: 'inc-999',
      senderRole: 'CIUDADANO',
      senderId: 'ciu-1',
      senderName: 'Juan Pérez',
      messageType: 'TEXTO',
      content: 'Fuego en el segundo piso',
      sentAt: new Date().toISOString()
    },
    {
      id: 'msg-2',
      incidentId: 'inc-999',
      senderRole: 'OPERADOR_ENTIDAD',
      senderId: 'op-1',
      senderName: 'Policía Nacional',
      messageType: 'TEXTO',
      content: 'Unidades en camino al lugar',
      sentAt: new Date().toISOString()
    }
  ];

  beforeEach(async () => {
    mockCommsService = jasmine.createSpyObj('CommunicationsService', [
      'getChatHistory',
      'sendMessage',
      'listenLiveMessages'
    ]);
    mockCommsService.getChatHistory.and.returnValue(of(sampleMessages));
    mockCommsService.sendMessage.and.returnValue(of(sampleMessages[1]));
    mockCommsService.listenLiveMessages.and.returnValue(of());

    mockToastService = jasmine.createSpyObj('CivicToastService', [
      'showError',
      'showSuccess',
      'showInfo',
      'warning'
    ]);

    await TestBed.configureTestingModule({
      imports: [IncidentCommunicationsContainerComponent],
      providers: [
        provideHttpClient(),
        { provide: CommunicationsService, useValue: mockCommsService },
        { provide: CivicToastService, useValue: mockToastService },
        {
          provide: AuthService,
          useValue: {
            canAttend: () => true,
            hasRole: () => true,
            isAdmin: () => true,
            getToken: () => 'fake-jwt-token'
          }
        }
      ]
    }).compileComponents();

    fixture = TestBed.createComponent(IncidentCommunicationsContainerComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('incident', mockIncident);
    fixture.componentRef.setInput('isOpen', true);
    fixture.componentRef.setInput('canOperate', true);
    fixture.detectChanges();
  });

  it('debe crearse correctamente', () => {
    expect(component).toBeTruthy();
  });

  it('debe inicializar y cargar historial de mensajes al abrir', () => {
    component.ngOnChanges({
      isOpen: {
        currentValue: true,
        previousValue: false,
        firstChange: true,
        isFirstChange: () => true
      }
    });

    expect(mockCommsService.getChatHistory).toHaveBeenCalledWith('inc-999', 'GENERAL');
    expect(component.messages.length).toBe(2);
    expect(component.chatError).toBeNull();
  });

  it('debe cambiar entre pestañas GENERAL y PRIVADO', () => {
    expect(component.activeTab).toBe('GENERAL');
    expect(component.roomType).toBe('GENERAL');

    component.onSwitchTab('PRIVADO');
    expect(component.activeTab).toBe('PRIVADO');
    expect(component.roomType).toBe('TACTICAL');
    expect(mockCommsService.getChatHistory).toHaveBeenCalledWith('inc-999', 'TACTICAL');
  });

  it('debe enviar mensaje y reflejar optimismo', async () => {
    component.newMessageText = 'Reporte de refuerzos';
    await component.onSendMessage();

    expect(mockCommsService.sendMessage).toHaveBeenCalledWith(
      'inc-999',
      { messageType: 'TEXTO', content: 'Reporte de refuerzos' },
      'GENERAL'
    );
  });

  it('debe mostrar toast y manejar error cuando falla la carga de mensajes', () => {
    mockCommsService.getChatHistory.and.returnValue(throwError(() => new Error('Error de red')));
    component.onRetryLoad();

    expect(component.isLoadingChat).toBeFalse();
    expect(component.chatError).toBeTruthy();
  });

  it('debe permitir ver historial pero bloquear envío cuando canOperate es falso', () => {
    const pendingIncident = {
      id: 'inc-pending',
      trackingCode: 'INC-2026-PEND',
      emergencyType: 'INCENDIO',
      currentStatus: 'VERIFICACION_PENDIENTE',
      assignedOperator: null
    } as unknown as IncidentWithEntities;

    fixture.componentRef.setInput('incident', pendingIncident);
    fixture.componentRef.setInput('canOperate', false);
    fixture.detectChanges();

    expect(mockCommsService.getChatHistory).toHaveBeenCalledWith('inc-pending', 'GENERAL');
    expect(component.canOperate()).toBeFalse();
  });
});
