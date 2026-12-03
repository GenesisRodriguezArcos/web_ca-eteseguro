import { IncidentWithEntities } from '../../models/incident';
import { CommunicationMessage } from '../../models/communication-message';
import { ChatRoomType } from '../../services/communications';
import { getIsoDateTime } from '../template/report-format';
import { ReportCell, ReportColumn, ReportFilter } from '../template/report';

/**
 * Report constants and configurations for the Crisis Room (Sala de Crisis).
 * Conforms to AS241S6 standards.
 */
export const CRISIS_ROOM_REPORT = {
  TITLE: 'Reporte de Sala de Crisis — Transcripción Operativa',
  DOCUMENT: 'Reporte_SalaCrisis',
  SHEET_MESSAGES: 'Comunicaciones',
  SHEET_SUMMARY: 'Resumen',
  INCIDENT_COLUMNS: [{ title: 'Parámetro', width: 45 }, { title: 'Valor' }] as ReportColumn[],
  MESSAGE_COLUMNS: [
    { title: 'Hora', width: 22 },
    { title: 'Rol / Entidad', width: 32 },
    { title: 'Remitente', width: 38 },
    { title: 'Tipo', width: 20, isStatus: true },
    { title: 'Mensaje / Contenido' }
  ] as ReportColumn[]
} as const;

export function getCrisisRoomLabel(roomType: ChatRoomType): string {
  return roomType === 'TACTICAL' ? 'Canal Táctico (Privado)' : 'Canal General';
}

export function getCrisisRoomSlug(roomType: ChatRoomType): string {
  return roomType === 'TACTICAL' ? 'Tactico' : 'General';
}

export function buildCrisisRoomFilters(
  incident: IncidentWithEntities,
  roomType: ChatRoomType
): ReportFilter[] {
  return [
    { label: 'Incidente', value: incident.trackingCode || incident.id },
    { label: 'Sala', value: getCrisisRoomLabel(roomType) },
    { label: 'Tipo de Emergencia', value: (incident.emergencyType || '—').replace(/_/g, ' ') },
    { label: 'Gravedad', value: incident.severity || '—' }
  ];
}

export function buildCrisisRoomIncidentRows(
  incident: IncidentWithEntities,
  roomType: ChatRoomType
): ReportCell[][] {
  const operatorName = incident.assignedOperator?.fullName || 'No asignado';
  const entities = incident.responsibleEntities?.map((e) => e.businessName).join(', ') || 'Ninguna';

  return [
    ['Código de seguimiento', incident.trackingCode || incident.id],
    ['Sala de crisis', getCrisisRoomLabel(roomType)],
    ['Tipo de emergencia', (incident.emergencyType || '—').replace(/_/g, ' ')],
    ['Nivel de gravedad', incident.severity || '—'],
    ['Estado del incidente', (incident.currentStatus || '—').replace(/_/g, ' ')],
    ['Operador a cargo', operatorName],
    ['Entidades involucradas', entities],
    ['Fecha del incidente', getIsoDateTime(incident.createdAt)]
  ];
}

export function buildCrisisRoomMessageRows(messages: CommunicationMessage[]): ReportCell[][] {
  if (!messages.length) {
    return [['—', '—', '—', '—', 'Sin comunicaciones registradas en esta sala']];
  }

  return messages.map((msg) => {
    const formattedRole =
      msg.senderRole === 'OPERADOR_ENTIDAD' ? 'Operador de Entidad' : 'Ciudadano';
    return [
      getIsoDateTime(msg.sentAt),
      formattedRole,
      msg.senderName || 'Desconocido',
      msg.messageType || 'TEXTO',
      msg.content || ''
    ];
  });
}

export function getCrisisRoomParticipantsCount(messages: CommunicationMessage[]): number {
  const uniqueSenders = new Set(messages.map((m) => m.senderId || m.senderName).filter(Boolean));
  return uniqueSenders.size;
}

export function getCrisisRoomTimeSpan(messages: CommunicationMessage[]): string {
  if (!messages.length) return '—';
  const first = getIsoDateTime(messages[0].sentAt);
  const last = getIsoDateTime(messages[messages.length - 1].sentAt);
  return first === last ? first : `${first} → ${last}`;
}
