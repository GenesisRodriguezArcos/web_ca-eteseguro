import { Injectable, inject } from '@angular/core';

import { IncidentWithEntities } from '../../models/incident';
import { CommunicationMessage } from '../../models/communication-message';
import { ChatRoomType } from '../../services/communications';
import { ReportExcelService } from '../template/report-excel';
import {
  CRISIS_ROOM_REPORT,
  buildCrisisRoomFilters,
  buildCrisisRoomIncidentRows,
  buildCrisisRoomMessageRows,
  getCrisisRoomSlug
} from './crisis-room-report';

@Injectable({ providedIn: 'root' })
export class CrisisRoomExcelService {
  private readonly excel = inject(ReportExcelService);

  /**
   * Generates a multi-sheet Excel workbook with the crisis room chat transcript and incident details.
   */
  generateCrisisRoomExcel(
    incident: IncidentWithEntities,
    messages: CommunicationMessage[],
    roomType: ChatRoomType = 'GENERAL'
  ): Promise<void> {
    const filters = buildCrisisRoomFilters(incident, roomType);
    const placeholder = `${incident.trackingCode || incident.id}_${getCrisisRoomSlug(roomType)}`;

    const messageRows = buildCrisisRoomMessageRows(messages).map((row, index) => [
      messages.length ? index + 1 : '—',
      ...row
    ]);

    return this.excel.downloadWorkbook(
      CRISIS_ROOM_REPORT.TITLE,
      filters,
      [
        {
          name: CRISIS_ROOM_REPORT.SHEET_MESSAGES,
          columns: ['N.°', ...CRISIS_ROOM_REPORT.MESSAGE_COLUMNS.map((c) => c.title)],
          rows: messageRows,
          widths: [10, 20, 24, 30, 18, 90],
          statuses: [4] // Columna 'Tipo' con estilo semántico
        },
        {
          name: 'Incidente',
          columns: CRISIS_ROOM_REPORT.INCIDENT_COLUMNS.map((c) => c.title),
          rows: buildCrisisRoomIncidentRows(incident, roomType),
          widths: [30, 60]
        }
      ],
      CRISIS_ROOM_REPORT.DOCUMENT,
      placeholder,
      messages.length
    );
  }
}
