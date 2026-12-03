import { Injectable, inject } from '@angular/core';

import { IncidentWithEntities } from '../../models/incident';
import { CommunicationMessage } from '../../models/communication-message';
import { ChatRoomType } from '../../services/communications';
import { ReportPdfService } from '../template/report-pdf';
import { REPORT_CONSTANTS } from '../template/report-constants';
import {
  CRISIS_ROOM_REPORT,
  buildCrisisRoomFilters,
  buildCrisisRoomIncidentRows,
  buildCrisisRoomMessageRows,
  getCrisisRoomLabel,
  getCrisisRoomParticipantsCount,
  getCrisisRoomSlug,
  getCrisisRoomTimeSpan
} from './crisis-room-report';

@Injectable({ providedIn: 'root' })
export class CrisisRoomPdfService {
  private readonly pdf = inject(ReportPdfService);

  /**
   * Generates a formal PDF transcript of the Crisis Room communications.
   */
  async generateCrisisRoomPdf(
    incident: IncidentWithEntities,
    messages: CommunicationMessage[],
    roomType: ChatRoomType = 'GENERAL'
  ): Promise<void> {
    const filters = buildCrisisRoomFilters(incident, roomType);
    const doc = await this.pdf.open(CRISIS_ROOM_REPORT.TITLE, filters, 'portrait');

    const totalMessages = messages.length;
    const participantsCount = getCrisisRoomParticipantsCount(messages);
    const timeSpan = getCrisisRoomTimeSpan(messages);

    // Section 1: KPIs
    this.pdf.drawSection(doc, 'Resumen operativo de la sala');
    this.pdf.drawCards(doc, [
      {
        label: 'Total mensajes',
        value: totalMessages,
        color: REPORT_CONSTANTS.HEADER_RGB,
        note: `${participantsCount} participantes activos`
      },
      {
        label: 'Canal operativo',
        value: getCrisisRoomLabel(roomType),
        color: roomType === 'TACTICAL' ? [185, 28, 28] : [37, 99, 235],
        note: 'Canal encriptado'
      },
      {
        label: 'Intervalo temporal',
        value: timeSpan.length > 25 ? `${totalMessages} mensajes` : timeSpan,
        color: REPORT_CONSTANTS.TEXTO_RGB,
        note: timeSpan.length > 25 ? timeSpan : 'Registro cronológico'
      }
    ]);

    // Section 2: Incident Context
    this.pdf.drawSection(doc, 'Contexto del incidente vinculado');
    this.pdf.drawTable(doc, {
      columns: CRISIS_ROOM_REPORT.INCIDENT_COLUMNS,
      rows: buildCrisisRoomIncidentRows(incident, roomType)
    });

    // Section 3: Messages Transcription
    this.pdf.drawSection(doc, 'Transcripción cronológica de comunicaciones');
    this.pdf.drawTable(doc, {
      columns: [{ title: 'N.°', width: 10 }, ...CRISIS_ROOM_REPORT.MESSAGE_COLUMNS],
      rows: buildCrisisRoomMessageRows(messages).map((row, index) => [
        messages.length ? index + 1 : '—',
        ...row
      ])
    });

    this.pdf.drawClosing(
      doc,
      `Fin del reporte de sala de crisis · ${totalMessages} mensajes registrados`
    );

    const placeholder = `${incident.trackingCode || incident.id}_${getCrisisRoomSlug(roomType)}`;
    await this.pdf.close(doc, CRISIS_ROOM_REPORT.DOCUMENT, placeholder);
  }
}
