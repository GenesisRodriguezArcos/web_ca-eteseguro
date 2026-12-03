import { TestBed } from '@angular/core/testing';

import { AdminUser } from '../../../core/models/user';
import { PenaltiesExcelService } from '../../../core/reports/penalties/penalties-excel';
import { PenaltiesPdfService } from '../../../core/reports/penalties/penalties-pdf';
import { ReportBrandingService } from '../../../core/reports/template/report-branding';
import { CivicToastService } from '../../../shared/services/civic-toast.service';
import { PenaltyReportsPanelComponent } from './penalties-reports';

describe('CastigosReportes.exportar', () => {
  it('si la generación falla avisa al usuario y libera el botón', async () => {
    const pdf = jasmine.createSpyObj<PenaltiesPdfService>('pdf', [
      'generatePenalized',
      'generateAudit'
    ]);
    pdf.generatePenalized.and.rejectWith(new Error('jsPDF no cargó'));
    const toast = jasmine.createSpyObj<CivicToastService>('toast', [
      'showError',
      'showSuccess',
      'showInfo'
    ]);
    TestBed.configureTestingModule({
      providers: [
        { provide: PenaltiesPdfService, useValue: pdf },
        { provide: PenaltiesExcelService, useValue: {} },
        { provide: ReportBrandingService, useValue: { canExport: () => true } },
        { provide: CivicToastService, useValue: toast }
      ]
    });
    const fixture = TestBed.createComponent(PenaltyReportsPanelComponent);
    fixture.componentRef.setInput('activePenalties', [
      { id: 'u-1', dni: '44444444', nombres: 'Ana', apellidos: 'Pérez' } as AdminUser
    ]);
    const reports = fixture.componentInstance;

    await reports.onExportReport('pdf');

    expect(pdf.generatePenalized).toHaveBeenCalled();
    expect(toast.showError).toHaveBeenCalledWith('No se pudo generar el reporte.');
    expect(reports.isGenerating).toBeFalse();
  });

  it('el padre abre el panel por referencia y el modal se pinta (OnPush)', () => {
    TestBed.configureTestingModule({
      providers: [
        { provide: PenaltiesPdfService, useValue: {} },
        { provide: PenaltiesExcelService, useValue: {} },
        { provide: ReportBrandingService, useValue: { canExport: () => true } },
        { provide: CivicToastService, useValue: {} }
      ]
    });
    const fixture = TestBed.createComponent(PenaltyReportsPanelComponent);
    fixture.detectChanges();

    fixture.componentInstance.onTogglePanel();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.report-modal')).not.toBeNull();
    expect(document.body.classList).toContain('civic-modal-open');

    fixture.componentInstance.onTogglePanel();
    expect(document.body.classList).not.toContain('civic-modal-open');
  });
});
