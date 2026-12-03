import { TestBed } from '@angular/core/testing';

import { ReportBrandingService } from './report-branding';
import { getIsoDateTime, getTodayIso, getReportFileName } from './report-format';
import { ReportPdfService } from './report-pdf';
import { ReportExcelService } from './report-excel';
import { REPORT_CONSTANTS } from './report-constants';
import { convertRgbToArgb, getStatusTone } from './report-style';
import { convertHexToRgb } from '../../config/report-config';
import { buildResourcesReport } from '../resource/resource-report';

// PNG 1x1 transparente.
const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

describe('Nombres de archivo (§6.4)', () => {
  it('Nombre_Documento_{YYYY-MM-DD}.ext con la fecha local', () => {
    expect(getTodayIso(new Date(2026, 9, 5))).toBe('2026-10-05');
    expect(getReportFileName('Reporte_Recursos_Operativos', 'pdf', '2026-10-21')).toBe(
      'Reporte_Recursos_Operativos_2026-10-21.pdf'
    );
  });

  it('{Codigo}: limpia espacios y símbolos sin romper guiones', () => {
    expect(getReportFileName('Reporte_Incidente', 'xlsx', 'INC-2026-AB12C')).toBe(
      'Reporte_Incidente_INC-2026-AB12C.xlsx'
    );
    expect(getReportFileName('Reporte Catálogos SALUD', 'pdf', 'a/b c')).toBe(
      'Reporte_Catálogos_SALUD_a_b_c.pdf'
    );
  });

  it('fechaHoraIso: ISO sin segundos y — si no hay fecha', () => {
    expect(getIsoDateTime(new Date(2026, 0, 2, 3, 4))).toBe('2026-01-02 03:04');
    expect(getIsoDateTime(null)).toBe('—');
    expect(getIsoDateTime('no-fecha')).toBe('—');
  });
});

describe('ReportPdfService (estructura)', () => {
  let service: ReportPdfService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: ReportBrandingService,
          useValue: {
            getLetterhead: () =>
              Promise.resolve({
                institution: 'Municipalidad Provincial de Cañete',
                logoDataUrl: PNG,
                generatedBy: 'Analista'
              })
          }
        }
      ]
    });
    service = TestBed.inject(ReportPdfService);
  });

  it('membrete del tenant, filtros, tabla y paginación', async () => {
    const pdf = await service.open('Reporte de Prueba', [{ label: 'Estado', value: 'ACTIVO' }]);
    service.drawTable(pdf, {
      columns: [{ title: 'Código' }, { title: 'Estado' }],
      rows: Array.from({ length: 120 }, (_, i) => [`C-${i}`, null])
    });
    const content = pdf.doc.output();

    expect(content).toContain('Municipalidad Provincial de Ca');
    expect(content).toContain('Reporte de Prueba');
    expect(content).toContain('Estado: ACTIVO');
    expect(content).toMatch(/REP-\d{8}-\d{6}/);
    expect(content).toContain('C-119');
    expect(pdf.doc.getNumberOfPages()).toBeGreaterThan(1);
  });
});

describe('ReportExcelService (estructura)', () => {
  it('detalle con cabecera en negrita sobre el color institucional, autofiltro y Resumen con membrete', async () => {
    TestBed.configureTestingModule({});
    const service = TestBed.inject(ReportExcelService);
    const letterhead = {
      institution: 'Municipalidad Provincial de Cañete',
      logoDataUrl: PNG,
      generatedBy: 'Analista'
    };
    const wb = await service.build(
      'Reporte de Prueba',
      [{ label: 'Estado', value: 'ACTIVO' }],
      [
        {
          name: 'Detalle',
          columns: ['Código', 'Estado'],
          rows: [
            ['C-1', 'ACTIVO'],
            ['C-2', null]
          ]
        }
      ],
      letterhead,
      2
    );

    // Ida y vuelta por el binario: lo que se descarga es lo que se verifica.
    const ExcelJS = (await import('exceljs')).default;
    const wasRead = new ExcelJS.Workbook();
    await wasRead.xlsx.load(await wb.xlsx.writeBuffer());

    const detail = wasRead.getWorksheet('Detalle')!;
    expect(detail.rowCount).toBe(3);
    expect(detail.getCell('A1').value).toBe('Código');
    expect(detail.getCell('A1').font?.bold).toBeTrue();
    expect((detail.getCell('B1').fill as { fgColor?: { argb?: string } }).fgColor?.argb).toBe(
      'FF' + REPORT_CONSTANTS.HEADER_HEX.slice(1)
    );
    expect(detail.getCell('B3').value).toBe('');

    const summary = wasRead.getWorksheet('Resumen')!;
    expect(summary.getCell('A1').value).toBe('Municipalidad Provincial de Cañete');
    // Etiqueta (A) y valor (B; B:C combinadas).
    const rows = summary
      .getSheetValues()
      .map((f) => (Array.isArray(f) ? f.slice(1, 3).join('|') : ''));
    expect(rows).toContain('Total de registros|2');
    expect(rows).toContain('Estado|ACTIVO');
  });

  it('columnas de estado: celda con tono semántico y distribución en Resumen', async () => {
    TestBed.configureTestingModule({});
    const letterhead = { institution: 'Muni', logoDataUrl: PNG, generatedBy: 'Analista' };
    const wb = await TestBed.inject(ReportExcelService).build(
      'R',
      [],
      [
        {
          name: 'Detalle',
          columns: ['Código', 'Estado'],
          rows: [
            ['C-1', 'Inactivo'],
            ['C-2', 'Activo'],
            ['C-3', 'Activo']
          ],
          statuses: [1]
        }
      ],
      letterhead,
      3
    );
    expect(
      (wb.getWorksheet('Detalle')!.getCell('B2').fill as { fgColor?: { argb?: string } }).fgColor
        ?.argb
    ).toBe(convertRgbToArgb(getStatusTone('Inactivo').background));
    const rows = wb
      .getWorksheet('Resumen')!
      .getSheetValues()
      .map((f) => (Array.isArray(f) ? f.slice(1, 3).join('|') : ''));
    expect(rows).toContain('Activo|2');
    expect(rows).toContain('Inactivo|1');
  });
});

describe('tonoEstado', () => {
  it('palabra clave sin tildes; desbloqueo e inactivo antes que bloqueo y activo', () => {
    expect(getStatusTone('Desbloqueado')).toEqual(getStatusTone('Disponible'));
    expect(getStatusTone('INACTIVO')).toEqual(getStatusTone('Bloqueado'));
    expect(getStatusTone('En atención')).toEqual(getStatusTone('Pendiente'));
    expect(getStatusTone('Activo')).not.toEqual(getStatusTone('Inactivo'));
    expect(getStatusTone(null)).toEqual(getStatusTone('xyz'));
  });
});

describe('Contrato de datos', () => {
  it('reporteRecursos: mismas filas y filtros que la pantalla, columnas fijas', () => {
    const r = buildResourcesReport(
      [
        {
          identifier: 'R-1',
          manager: 'Ana',
          resource: 'Moto',
          category: 'SEGURIDAD',
          type: 'VEHICULO',
          entity: 'Serenazgo',
          zone: null,
          district: 'San Vicente',
          status: 'Disponible',
          substatus: 'En base'
        }
      ],
      { status: 'Disponible', search: 'moto' }
    );
    expect(r.rows.length).toBe(1);
    expect(r.rows[0].length).toBe(r.columns.length);
    expect(r.filters).toEqual([
      { label: 'Estado', value: 'Disponible' },
      { label: 'Búsqueda', value: 'moto' }
    ]);
  });

  it('REPORT_HEADER_COLOR: hex a RGB, inválido = azul de marca', () => {
    expect(convertHexToRgb('#2980B9')).toEqual([41, 128, 185]);
    expect(convertHexToRgb('rojo')).toEqual([30, 91, 161]);
  });
});
