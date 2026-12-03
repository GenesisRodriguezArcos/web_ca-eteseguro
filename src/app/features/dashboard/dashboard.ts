import { CommonModule } from '@angular/common';
import {
  ChangeDetectorRef,
  Component,
  NgZone,
  OnInit,
  inject,
  ChangeDetectionStrategy,
  DestroyRef
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import { AuthService } from '../../core/auth/auth.service';
import {
  DashboardCount,
  DashboardService,
  getRoundedPercentage
} from '../../core/services/dashboard';
import { GeneralPdfService } from '../../core/reports/general/general-pdf';
import { GeneralExcelService } from '../../core/reports/general/general-excel';
import { CivicToastService } from '../../shared/services/civic-toast.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-dashboard',
  imports: [CommonModule, RouterLink],
  templateUrl: './dashboard.html',
  styleUrl: './dashboard.scss'
})
export class DashboardComponent implements OnInit {
  private readonly destroyRef = inject(DestroyRef);
  totalEntities = 0;
  totalResources = 0;

  totalActiveEntities = 0;
  totalInactiveEntities = 0;

  availableResources = 0;
  busyResources = 0;
  maintenanceResources = 0;
  outOfServiceResources = 0;

  totalEntityTypes = 0;
  totalResourcesCategories = 0;

  availableResourcesPercentage = 0;
  activeEntitiesPercentage = 0;

  /** Conteos de `/api/incidents/estadisticas`: el backend ya los acota a la entidad o municipalidad. */
  totalIncidents = 0;
  incidentsByStatus: DashboardCount[] = [];
  incidentsByType: DashboardCount[] = [];
  incidentsBySeverity: DashboardCount[] = [];

  isLoading = true;
  hasLoadError = false;
  isGeneratingReport = false;

  currentDate = new Date().toLocaleDateString('es-PE', {
    weekday: 'long',
    day: '2-digit',
    month: 'long',
    year: 'numeric'
  });

  private readonly authService = inject(AuthService);
  private readonly dashboardService = inject(DashboardService);
  private readonly generalPdf = inject(GeneralPdfService);
  private readonly generalExcel = inject(GeneralExcelService);
  private readonly toast = inject(CivicToastService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly ngZone = inject(NgZone);

  /** Reporte general: SUPER_ADMIN (todo PRS) o MUNICIPALIDAD_ADMIN (solo su municipalidad). */
  readonly canExportGeneral = this.authService.isAdmin() || this.authService.isMunicipalityAdmin();
  /** Personal municipal: ve todas las entidades de su municipalidad, sin atender. */
  readonly isMunicipal = this.authService.isMunicipalScope();

  /** True solo si la sesión actual es ADMIN del sistema. */
  readonly isAdmin = this.authService.isAdmin();
  /** ID de la entidad del usuario (null para ADMIN). */
  readonly currentEntityId = this.authService.getEntityId();
  /** True si la vista debe mostrar solo datos de la entidad del usuario. */
  readonly isEntityScoped = !this.isAdmin && !!this.currentEntityId;

  ngOnInit(): void {
    this.loadSummary();
  }

  /** Fuerza CD aunque el callback resuelva fuera de zona. */
  private refreshView(): void {
    try {
      this.cdr.detectChanges();
    } catch {
      // Componente posiblemente destruido; ignoramos.
    }
  }

  onLoadSummary(): void {
    this.loadSummary();
  }

  loadSummary(): void {
    this.isLoading = true;
    this.hasLoadError = false;
    this.refreshView();

    this.dashboardService
      .loadSummary()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (summary) => {
          this.ngZone.run(() => {
            Object.assign(this, summary);
            this.isLoading = false;
            this.refreshView();
          });
        },
        error: (error) => {
          this.ngZone.run(() => {
            console.error('Error cargando dashboard:', error);
            this.hasLoadError = true;
            this.isLoading = false;
            this.refreshView();
          });
        }
      });
  }

  /** Reporte general: consulta cada módulo al exportar; la municipalidad recibe solo lo de su alcance (lo acota el backend). */
  async onExportGeneral(format: 'pdf' | 'xlsx'): Promise<void> {
    if (this.isGeneratingReport) return;
    this.isGeneratingReport = true;
    this.refreshView();
    try {
      const report = await firstValueFrom(this.dashboardService.loadGeneralReport());
      await (format === 'pdf'
        ? this.generalPdf.generatePdf(report)
        : this.generalExcel.generateExcel(report));
      this.toast.showSuccess(`Reporte ${format === 'pdf' ? 'PDF' : 'Excel'} generado.`);
    } catch (err) {
      console.error('Dashboard: reporte general', err);
      this.toast.showError('No se pudo generar el reporte general.');
    } finally {
      this.isGeneratingReport = false;
      this.refreshView();
    }
  }

  protected readonly calculatePercentage = getRoundedPercentage;

  get mainMetrics() {
    const base: {
      title: string;
      value: number;
      description: string;
      icon: 'building' | 'truck';
      tone: 'primary' | 'teal' | 'accent';
      route: string | null;
    }[] = [
      {
        title: this.isEntityScoped ? 'Mi entidad' : 'Entidades',
        value: this.totalEntities,
        description: this.isEntityScoped
          ? this.totalActiveEntities === 1
            ? 'Estado: ACTIVA'
            : 'Estado: INACTIVA'
          : `${this.totalActiveEntities} activas`,
        icon: 'building',
        tone: 'teal',
        route: this.isAdmin ? '/entidades' : null
      },
      {
        title: 'Recursos operativos',
        value: this.totalResources,
        description: `${this.availableResources} disponibles`,
        icon: 'truck',
        tone: 'accent',
        route: '/recursos-operativos'
      }
    ];

    return base;
  }

  get resourcesStatuses() {
    return [
      {
        name: 'Disponibles',
        value: this.availableResources,
        tone: 'success'
      },
      {
        name: 'En operación',
        value: this.busyResources,
        tone: 'accent'
      },
      {
        name: 'Mantenimiento',
        value: this.maintenanceResources,
        tone: 'danger'
      },
      {
        name: 'Fuera de servicio',
        value: this.outOfServiceResources,
        tone: 'muted'
      }
    ];
  }

  get quickActions() {
    const actions: {
      title: string;
      description: string;
      route: string;
      icon: 'building' | 'truck' | 'map' | 'alert';
      tone: 'primary' | 'teal' | 'accent' | 'danger';
    }[] = [];

    if (this.isAdmin) {
      actions.push({
        title: 'Gestionar entidades',
        description: 'Instituciones aliadas del distrito',
        route: '/entidades',
        icon: 'building',
        tone: 'teal'
      });
    }

    actions.push(
      {
        title: 'Gestionar recursos',
        description: 'Unidades y equipos operativos',
        route: '/recursos-operativos',
        icon: 'truck',
        tone: 'accent'
      },
      {
        title: 'Gestionar patrullajes',
        description: 'Áreas de patrullaje asignadas',
        route: '/asignacion-patrullaje',
        icon: 'map',
        tone: 'primary'
      },
      {
        title: 'Centro de emergencias',
        description: this.isEntityScoped
          ? 'Incidentes asignados a tu entidad'
          : 'Monitoreo global de alertas',
        route: '/emergencias',
        icon: 'alert',
        tone: 'danger'
      }
    );

    return actions;
  }

  /** Mayor primero, con la clave legible (ACCIDENTE_TRANSITO -> Accidente transito). */
}
