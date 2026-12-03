import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  OnInit,
  computed,
  inject,
  signal,
  DestroyRef
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { Title, Meta } from '@angular/platform-browser';
import { firstValueFrom } from 'rxjs';
import Swal from 'sweetalert2';

import { AuthService } from '../../../core/auth/auth.service';
import {
  AssignWorkshopRequest,
  CancelOrderRequest,
  CreateMaintenanceOrderRequest,
  MaintenanceOrder,
  MaintenanceOrderDetail,
  MaintenanceType,
  OrderPriority,
  OrderStatus,
  TechnicalDischargeRequest,
  UpdateMaintenanceOrderRequest
} from '../../../core/models/maintenance-order';
import { OperationalResource } from '../../../core/models/operational-resource';
import { FleetExcelService } from '../../../core/reports/fleet/fleet-excel';
import { FleetPdfService } from '../../../core/reports/fleet/fleet-pdf';
import { FleetReportRow, FleetReportFilters } from '../../../core/reports/fleet/fleet-report';
import { MaintenanceOrderService } from '../../../core/services/maintenance-order.service';

function getApiErrorPayload(error: unknown): Record<string, unknown> | null {
  if (!(error instanceof HttpErrorResponse)) return null;
  const payload = error.error;
  return typeof payload === 'object' && payload !== null
    ? (payload as Record<string, unknown>)
    : null;
}

function getApiErrorMessage(error: unknown, fallback: string): string {
  const message = getApiErrorPayload(error)?.['message'];
  return typeof message === 'string' ? message : fallback;
}
import { OperationalResourceService } from '../../../core/services/operational-resource';
import { CivicToastService } from '../../../shared/services/civic-toast.service';
import { DialogDirective } from '../../../shared/directives/dialog-directive';

@Component({
  selector: 'app-fleet-maintenance',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DialogDirective, CommonModule, FormsModule],
  templateUrl: './fleet-maintenance.html',
  styleUrl: './fleet-maintenance.css'
})
export class FleetMaintenanceComponent implements OnInit {
  private readonly destroyRef = inject(DestroyRef);
  private readonly maintenanceService = inject(MaintenanceOrderService);
  private readonly resourceService = inject(OperationalResourceService);
  private readonly toast = inject(CivicToastService);
  private readonly fleetPdf = inject(FleetPdfService);
  private readonly fleetExcel = inject(FleetExcelService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly title = inject(Title);
  private readonly meta = inject(Meta);
  readonly authService = inject(AuthService);

  // Estados reactivos con Signals
  readonly orders = signal<MaintenanceOrder[]>([]);
  readonly resources = signal<OperationalResource[]>([]);
  readonly isLoading = signal<boolean>(false);
  readonly isSubmitting = signal<boolean>(false);

  // Filtros y búsqueda
  readonly searchQuery = signal<string>('');
  readonly statusFilter = signal<string>('TODOS');
  readonly priorityFilter = signal<string>('TODAS');

  // Modales
  readonly isCreateModalOpen = signal<boolean>(false);
  readonly isEditModalOpen = signal<boolean>(false);
  readonly isAssignModalOpen = signal<boolean>(false);
  readonly isDischargeModalOpen = signal<boolean>(false);
  readonly isCancelModalOpen = signal<boolean>(false);
  readonly isDetailModalOpen = signal<boolean>(false);

  // Banderas de intento de envío para validación visual de formularios
  readonly hasCreateFormSubmitted = signal<boolean>(false);
  readonly hasAssignFormSubmitted = signal<boolean>(false);
  readonly hasDischargeFormSubmitted = signal<boolean>(false);
  readonly hasCancelFormSubmitted = signal<boolean>(false);
  readonly hasEditFormSubmitted = signal<boolean>(false);

  // Ficha de detalle activa
  readonly selectedOrderDetail = signal<MaintenanceOrderDetail | null>(null);
  readonly isLoadingDetail = signal<boolean>(false);

  // Formulario: Crear Orden
  createForm: CreateMaintenanceOrderRequest = this.createEmptyOrderForm();

  // Formulario: Editar Orden
  editForm: UpdateMaintenanceOrderRequest = this.createEmptyEditForm();
  currentOrderIdForEdit = signal<string>('');
  currentOrderCodeForEdit = signal<string>('');
  currentOrderPlateForEdit = signal<string>('');
  currentOrderStatusForEdit = signal<string>('');
  hasWorkshopAssigned = signal<boolean>(false);
  readonly isRegisteredStage = signal<boolean>(true);

  // Reportes y Permisos
  readonly isGeneratingReport = signal<boolean>(false);
  readonly canExport = computed(() => {
    return (
      this.authService.isAdmin() ||
      this.authService.isMunicipalityAdmin() ||
      this.authService.isEntityAdmin() ||
      this.authService.hasRole('ANALISTA')
    );
  });

  // Solo personal operativo de entidad o administradores globales pueden crear órdenes (MUNICIPALIDAD_ADMIN solo audita)
  readonly canCreateOrder = computed(() => {
    return (
      this.authService.isAdmin() ||
      this.authService.isEntityAdmin() ||
      this.authService.hasRole('OPERADOR_ENTIDAD')
    );
  });

  // Formulario: Asignar Taller
  assignForm: AssignWorkshopRequest = this.createEmptyAssignForm();
  currentOrderIdForAssign = signal<string>('');
  currentOrderCodeForAssign = signal<string>('');

  // Formulario: Alta Técnica
  dischargeForm: TechnicalDischargeRequest = this.createEmptyDischargeForm();
  currentOrderIdForDischarge = signal<string>('');
  currentOrderCodeForDischarge = signal<string>('');

  // Formulario: Cancelar Orden
  cancelForm: CancelOrderRequest = { reason: '' };
  currentOrderIdForCancel = signal<string>('');
  currentOrderCodeForCancel = signal<string>('');

  // KPIs computados
  readonly kpis = computed(() => {
    const list = this.orders();
    return {
      total: list.length,
      inDiagnosis: list.filter(
        (o) => o.orderStatus === 'EN_DIAGNOSTICO' || o.orderStatus === 'IN_DIAGNOSIS'
      ).length,
      inWorkshop: list.filter(
        (o) => o.orderStatus === 'EN_TALLER' || o.orderStatus === 'IN_WORKSHOP'
      ).length,
      qualityControl: list.filter(
        (o) => o.orderStatus === 'EN_CONTROL_CALIDAD' || o.orderStatus === 'QUALITY_CONTROL'
      ).length,
      completed: list.filter((o) => o.orderStatus === 'FINALIZADA' || o.orderStatus === 'COMPLETED')
        .length,
      activeIssues: list.filter(
        (o) =>
          o.orderStatus !== 'FINALIZADA' &&
          o.orderStatus !== 'COMPLETED' &&
          o.orderStatus !== 'CANCELADA' &&
          o.orderStatus !== 'CANCELLED'
      ).length
    };
  });

  // Lista filtrada computada en tiempo real
  readonly filteredOrders = computed(() => {
    const query = this.searchQuery().trim().toLowerCase();
    const status = this.statusFilter();
    const priority = this.priorityFilter();

    return this.orders().filter((order) => {
      const isSearchMatch =
        !query ||
        order.orderCode?.toLowerCase().includes(query) ||
        order.resourcePlate?.toLowerCase().includes(query) ||
        order.failureReason?.toLowerCase().includes(query) ||
        order.reportedByDni?.toLowerCase().includes(query);

      const isStatusMatch =
        status === 'TODOS' ||
        order.orderStatus === status ||
        (status === 'REGISTRADA' && order.orderStatus === 'REGISTERED') ||
        (status === 'EN_DIAGNOSTICO' && order.orderStatus === 'IN_DIAGNOSIS') ||
        (status === 'EN_TALLER' && order.orderStatus === 'IN_WORKSHOP') ||
        (status === 'EN_CONTROL_CALIDAD' && order.orderStatus === 'QUALITY_CONTROL') ||
        (status === 'FINALIZADA' && order.orderStatus === 'COMPLETED') ||
        (status === 'CANCELADA' && order.orderStatus === 'CANCELLED');

      const isPriorityMatch = priority === 'TODAS' || order.priority === priority;

      return isSearchMatch && isStatusMatch && isPriorityMatch;
    });
  });

  // Recursos disponibles para abrir orden de mantenimiento (excluye los que ya tienen orden activa y filtra por entidad si no es admin global)
  readonly availableResourcesForMaintenance = computed(() => {
    const userEntityId = this.authService.getEntityId();
    const isGlobal = this.authService.isAdmin() || this.authService.isMunicipalityAdmin();

    const activeResourceIds = new Set(
      this.orders()
        .filter(
          (o) =>
            o.orderStatus !== 'FINALIZADA' &&
            o.orderStatus !== 'COMPLETED' &&
            o.orderStatus !== 'CANCELADA' &&
            o.orderStatus !== 'CANCELLED'
        )
        .map((o) => o.resourceId)
    );

    return this.resources().filter((r) => {
      // 1. Excluir recursos con orden activa en curso
      if (activeResourceIds.has(r.id ?? '')) {
        return false;
      }
      // 2. Si el usuario pertenece a una entidad (no es super admin ni municipalidad), solo ve vehículos de su propia entidad
      if (!isGlobal && userEntityId) {
        const resourceEid = r.entityId || r.entidadId || r.entidad_id || r.entidadActualId;
        return resourceEid === userEntityId;
      }
      return true;
    });
  });

  ngOnInit(): void {
    this.title.setTitle('Gestión de Mantenimiento de Flota | PRS Cañete Seguro');
    this.meta.updateTag({
      name: 'description',
      content:
        'Panel de control, seguimiento y auditoría técnica de órdenes de mantenimiento de flota vehicular.'
    });
    this.loadOrders();
    this.loadResources();
  }

  loadOrders(): void {
    this.isLoading.set(true);
    this.maintenanceService
      .getAll()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (data) => {
          this.orders.set(data ?? []);
          this.isLoading.set(false);
        },
        error: (err: unknown) => {
          this.isLoading.set(false);
          this.toast.showError('No se pudieron cargar las órdenes de mantenimiento.');
          console.error('Error loading maintenance orders:', err);
        }
      });
  }

  loadResources(): void {
    this.resourceService
      .listResources()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (data) => {
          this.resources.set(data ?? []);
        },
        error: (err: unknown) => {
          console.warn('Could not preload operational resources:', err);
          this.toast.showError('No se pudieron precargar los recursos vehiculares.');
        }
      });
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // MODAL CREAR ORDEN
  // ═══════════════════════════════════════════════════════════════════════════

  onOpenCreateModal(): void {
    this.hasCreateFormSubmitted.set(false);
    this.createForm = this.createEmptyOrderForm();
    this.isCreateModalOpen.set(true);
  }

  onCloseCreateModal(): void {
    this.isCreateModalOpen.set(false);
  }

  onResourceChange(resourceId: string): void {
    const found = this.resources().find((r) => r.id === resourceId);
    if (found) {
      this.createForm.resourcePlate = found.internalCode || found.identificador;
      const eid = found.entityId || found.entidadId || found.entidad_id || found.entidadActualId;
      if (eid) {
        this.createForm.entityId = String(eid);
      }
    }
  }

  onSubmitCreate(): void {
    this.hasCreateFormSubmitted.set(true);

    if (!this.createForm.resourceId) {
      this.toast.showError('Debe seleccionar un recurso vehicular institucional.');
      return;
    }
    if (this.isFailureReasonInvalid(this.createForm.failureReason)) {
      this.toast.showError('El motivo de avería debe tener entre 5 y 500 caracteres.');
      return;
    }
    if (this.isMileageInvalid(this.createForm.reportedMileage)) {
      this.toast.showError('El kilometraje odómetro no puede ser un valor negativo.');
      return;
    }

    this.isSubmitting.set(true);
    this.maintenanceService
      .create(this.createForm)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (created) => {
          this.isSubmitting.set(false);
          this.onCloseCreateModal();
          this.toast.showSuccess(`Orden ${created.orderCode} registrada exitosamente.`);
          this.loadOrders();
          this.loadResources();
        },
        error: (err: unknown) => {
          this.isSubmitting.set(false);
          const errorMsg = getApiErrorMessage(err, 'Error al registrar orden de mantenimiento.');
          this.toast.showError(errorMsg);
          Swal.fire({
            icon: 'error',
            title: 'Error de Dominio',
            text: errorMsg,
            confirmButtonColor: '#c2410c'
          });
        }
      });
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // MODAL EDITAR DETALLES DE ORDEN ACTIVA
  // ═══════════════════════════════════════════════════════════════════════════

  onOpenEditModal(order: MaintenanceOrder): void {
    if (
      order.orderStatus === 'FINALIZADA' ||
      order.orderStatus === 'COMPLETED' ||
      order.orderStatus === 'CANCELADA' ||
      order.orderStatus === 'CANCELLED'
    ) {
      this.toast.showInfo('No se pueden editar los datos de una orden completada o cancelada.');
      return;
    }

    this.currentOrderIdForEdit.set(order.id);
    this.currentOrderCodeForEdit.set(order.orderCode);
    this.currentOrderPlateForEdit.set(order.resourcePlate || '');
    this.currentOrderStatusForEdit.set(this.getStatusLabel(order.orderStatus));

    const isRegistered = order.orderStatus === 'REGISTRADA' || order.orderStatus === 'REGISTERED';
    this.isRegisteredStage.set(isRegistered);
    this.hasWorkshopAssigned.set(!isRegistered);

    // Precarga síncrona inmediata con los datos que ya vienen en el listado para no tener retrasos en la vista
    const existingWorkshop = order.workshopDetail;
    this.editForm = {
      failureReason: order.failureReason || '',
      reportedMileage: order.reportedMileage ?? 0,
      priority: (order.priority as OrderPriority) || 'MEDIA',
      incidentId: order.incidentId || '',
      remarks: order.remarks || '',
      workshopDetail: existingWorkshop
        ? {
            workshopName: existingWorkshop.workshopName || '',
            workshopRuc: existingWorkshop.workshopRuc || '',
            mechanicInCharge: existingWorkshop.mechanicInCharge || '',
            contactPhone: existingWorkshop.contactPhone || '',
            workshopAddress: existingWorkshop.workshopAddress || '',
            estimatedCost: existingWorkshop.estimatedCost || 0,
            estimatedDeliveryDate: existingWorkshop.estimatedDeliveryDate || '',
            initialDiagnosis: existingWorkshop.initialDiagnosis || ''
          }
        : this.createEmptyAssignForm()
    };

    this.hasEditFormSubmitted.set(false);
    this.isEditModalOpen.set(true);

    // Cargar detalles completos del backend por si hay datos adicionales en BD
    this.maintenanceService
      .getById(order.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (detail) => {
          if (this.currentOrderIdForEdit() === order.id && detail) {
            if (detail.remarks) this.editForm.remarks = detail.remarks;
            if (detail.incidentId) this.editForm.incidentId = detail.incidentId;
            if (detail.failureReason) this.editForm.failureReason = detail.failureReason;
            if (detail.reportedMileage !== undefined && detail.reportedMileage !== null) {
              this.editForm.reportedMileage = detail.reportedMileage;
            }
            if (detail.priority) {
              this.editForm.priority = detail.priority as OrderPriority;
            }
            if (detail.workshopDetail) {
              this.hasWorkshopAssigned.set(true);
              this.editForm.workshopDetail = {
                workshopName: detail.workshopDetail.workshopName || '',
                workshopRuc: detail.workshopDetail.workshopRuc || '',
                mechanicInCharge: detail.workshopDetail.mechanicInCharge || '',
                contactPhone: detail.workshopDetail.contactPhone || '',
                workshopAddress: detail.workshopDetail.workshopAddress || '',
                estimatedCost: detail.workshopDetail.estimatedCost || 0,
                estimatedDeliveryDate: detail.workshopDetail.estimatedDeliveryDate || '',
                initialDiagnosis: detail.workshopDetail.initialDiagnosis || ''
              };
            }
            this.cdr.markForCheck();
          }
        },
        error: (err: unknown) => {
          console.warn('Could not load detailed order info for edit:', err);
          this.toast.showError('No se pudo sincronizar el detalle completo de la orden.');
        }
      });
  }

  onCloseEditModal(): void {
    this.isEditModalOpen.set(false);
  }

  onSubmitEdit(): void {
    this.hasEditFormSubmitted.set(true);
    const id = this.currentOrderIdForEdit();
    const isRegistered = this.isRegisteredStage();

    const payload: UpdateMaintenanceOrderRequest = {
      remarks: this.editForm.remarks
    };

    if (isRegistered) {
      if (this.isFailureReasonInvalid(this.editForm.failureReason)) {
        this.toast.showError(
          'La descripción o motivo de avería debe tener entre 5 y 500 caracteres.'
        );
        return;
      }
      if (this.isMileageInvalid(this.editForm.reportedMileage)) {
        this.toast.showError('El kilometraje al reporte no puede ser un valor negativo.');
        return;
      }
      payload.failureReason = this.editForm.failureReason;
      payload.reportedMileage = this.editForm.reportedMileage;
      payload.priority = this.editForm.priority;
      payload.incidentId = this.editForm.incidentId;
    } else {
      // En etapas de taller o diagnóstico, los datos iniciales de avería quedan congelados
      // Validamos y actualizamos exclusivamente la información del taller y diagnóstico
      if (this.isWorkshopNameInvalid(this.editForm.workshopDetail?.workshopName)) {
        this.toast.showError('El nombre del taller mecánico es obligatorio (mínimo 3 caracteres).');
        return;
      }
      if (
        this.editForm.workshopDetail?.workshopRuc &&
        this.isRucInvalid(this.editForm.workshopDetail.workshopRuc)
      ) {
        this.toast.showError('El RUC del taller debe tener exactamente 11 dígitos numéricos.');
        return;
      }
      if (
        this.editForm.workshopDetail?.contactPhone &&
        this.isPhoneInvalid(this.editForm.workshopDetail.contactPhone)
      ) {
        this.toast.showError('El teléfono de contacto debe tener 9 dígitos numéricos.');
        return;
      }
      if (this.isCostInvalid(this.editForm.workshopDetail?.estimatedCost)) {
        this.toast.showError('El presupuesto estimado no puede ser un valor negativo.');
        return;
      }
      payload.failureReason =
        this.editForm.failureReason?.trim() || 'Requerimiento de mantenimiento operativo';
      payload.reportedMileage = this.editForm.reportedMileage;
      payload.priority = this.editForm.priority;
      payload.incidentId = this.editForm.incidentId;

      const ws = this.editForm.workshopDetail;
      payload.workshopDetail = {
        workshopName: ws?.workshopName?.trim() || '',
        workshopRuc: ws?.workshopRuc?.trim() || '',
        mechanicInCharge: ws?.mechanicInCharge?.trim() || '',
        contactPhone: ws?.contactPhone?.trim() || '',
        workshopAddress: ws?.workshopAddress?.trim() || '',
        estimatedCost: ws?.estimatedCost ?? 0,
        estimatedDeliveryDate: ws?.estimatedDeliveryDate || '',
        initialDiagnosis: ws?.initialDiagnosis?.trim() || ''
      };
    }

    this.isSubmitting.set(true);
    this.maintenanceService
      .update(id, payload)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          this.isSubmitting.set(false);
          this.onCloseEditModal();
          this.toast.showSuccess(`Orden ${res.orderCode} actualizada correctamente.`);
          this.loadOrders();
        },
        error: (err: unknown) => {
          this.isSubmitting.set(false);
          let errorMsg = getApiErrorMessage(err, 'Error al actualizar los datos de la orden.');
          const validationErrors = getApiErrorPayload(err)?.['errors'];
          if (typeof validationErrors === 'object' && validationErrors !== null) {
            const detailList = Object.values(validationErrors).join(', ');
            if (detailList) errorMsg += `: ${detailList}`;
          }
          this.toast.showError(errorMsg);
          Swal.fire({
            icon: 'error',
            title: 'Error al Modificar',
            text: errorMsg,
            confirmButtonColor: '#c2410c'
          });
        }
      });
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // REPORTES OFICIALES (PDF / EXCEL - ESTÁNDAR AS241S6)
  // ═══════════════════════════════════════════════════════════════════════════

  async onDownloadPdf(): Promise<void> {
    await this.exportReport(
      () => this.fleetPdf.generatePdf(this.buildReportRows(), this.buildReportFilters()),
      'PDF'
    );
  }

  async onDownloadExcel(): Promise<void> {
    await this.exportReport(
      () => this.fleetExcel.generateExcel(this.buildReportRows(), this.buildReportFilters()),
      'Excel'
    );
  }

  async onDownloadOrderPdf(order: MaintenanceOrder | MaintenanceOrderDetail): Promise<void> {
    await this.exportSingleOrder(order, (detail) => this.fleetPdf.generateDetailPdf(detail), 'PDF');
  }

  async onDownloadOrderExcel(order: MaintenanceOrder | MaintenanceOrderDetail): Promise<void> {
    await this.exportSingleOrder(
      order,
      (detail) => this.fleetExcel.generateDetailExcel(detail),
      'Excel'
    );
  }

  private async exportSingleOrder(
    order: MaintenanceOrder | MaintenanceOrderDetail,
    generator: (detail: MaintenanceOrderDetail) => Promise<void>,
    format: string
  ): Promise<void> {
    if (this.isGeneratingReport()) return;
    this.isGeneratingReport.set(true);
    try {
      const detail = await this.resolveOrderDetail(order);
      await generator(detail);
      this.toast.showSuccess(
        `Reporte ${format} de la orden ${detail.orderCode} generado exitosamente.`
      );
    } catch (err) {
      console.error(`Error generating single order ${format} report:`, err);
      this.toast.showError(`No se pudo generar el reporte ${format} de la orden.`);
    } finally {
      this.isGeneratingReport.set(false);
    }
  }

  private async resolveOrderDetail(
    order: MaintenanceOrder | MaintenanceOrderDetail
  ): Promise<MaintenanceOrderDetail> {
    const currentDetail = this.selectedOrderDetail();
    if (currentDetail && currentDetail.id === order.id) {
      return currentDetail;
    }
    try {
      return await firstValueFrom(this.maintenanceService.getById(order.id));
    } catch {
      return order as MaintenanceOrderDetail;
    }
  }

  private async exportReport(generator: () => Promise<void>, format: string): Promise<void> {
    if (this.isGeneratingReport() || !this.filteredOrders().length) {
      this.toast.showInfo('No hay registros de órdenes para exportar con los filtros actuales.');
      return;
    }
    this.isGeneratingReport.set(true);
    try {
      await generator();
      this.toast.showSuccess(`Reporte ${format} generado exitosamente.`);
    } catch (err) {
      console.error(`Error generating ${format} report:`, err);
      this.toast.showError(`No se pudo generar el reporte ${format}.`);
    } finally {
      this.isGeneratingReport.set(false);
    }
  }

  private buildReportRows(): FleetReportRow[] {
    return this.filteredOrders().map((o) => ({
      orderCode: o.orderCode || '—',
      resourcePlate: o.resourcePlate || '—',
      maintenanceType: this.getMaintenanceTypeLabel(o.maintenanceType),
      priority: this.getPriorityLabel(o.priority),
      orderStatus: this.getStatusLabel(o.orderStatus),
      failureReason: o.failureReason || '—',
      reportedMileage:
        o.reportedMileage !== null && o.reportedMileage !== undefined ? o.reportedMileage : '—',
      workshopName: o.workshopDetail?.workshopName || '—',
      mechanicInCharge: o.workshopDetail?.mechanicInCharge || '—',
      estimatedCost: o.workshopDetail?.estimatedCost || 0,
      finalCost: o.workshopDetail?.finalCost || 0,
      createdAt: this.formatDate(o.createdAt)
    }));
  }

  private buildReportFilters(): FleetReportFilters {
    return {
      status: this.statusFilter() === 'TODOS' ? 'Todos' : this.getStatusLabel(this.statusFilter()),
      priority:
        this.priorityFilter() === 'TODAS' ? 'Todas' : this.getPriorityLabel(this.priorityFilter()),
      search: this.searchQuery().trim()
    };
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // MODAL ASIGNAR TALLER (REGISTERED -> IN_DIAGNOSIS)
  // ═══════════════════════════════════════════════════════════════════════════

  onOpenAssignModal(order: MaintenanceOrder): void {
    this.hasAssignFormSubmitted.set(false);
    this.currentOrderIdForAssign.set(order.id);
    this.currentOrderCodeForAssign.set(order.orderCode);
    this.assignForm = this.createEmptyAssignForm();
    this.isAssignModalOpen.set(true);
  }

  onCloseAssignModal(): void {
    this.isAssignModalOpen.set(false);
  }

  onSubmitAssignWorkshop(): void {
    this.hasAssignFormSubmitted.set(true);
    const id = this.currentOrderIdForAssign();
    if (this.isWorkshopNameInvalid(this.assignForm.workshopName)) {
      this.toast.showError('El nombre del taller es obligatorio (mínimo 3 caracteres).');
      return;
    }
    if (this.assignForm.workshopRuc && this.isRucInvalid(this.assignForm.workshopRuc)) {
      this.toast.showError('El RUC del taller debe tener exactamente 11 dígitos numéricos.');
      return;
    }
    if (this.assignForm.contactPhone && this.isPhoneInvalid(this.assignForm.contactPhone)) {
      this.toast.showError('El teléfono de contacto debe tener 9 dígitos numéricos.');
      return;
    }
    if (this.isCostInvalid(this.assignForm.estimatedCost)) {
      this.toast.showError('El presupuesto estimado no puede ser un valor negativo.');
      return;
    }

    this.isSubmitting.set(true);
    this.maintenanceService
      .assignWorkshop(id, this.assignForm)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          this.isSubmitting.set(false);
          this.onCloseAssignModal();
          this.toast.showSuccess(
            `Taller asignado a la orden ${res.orderCode}. Estado: En Diagnóstico.`
          );
          this.loadOrders();
        },
        error: (err: unknown) => {
          this.isSubmitting.set(false);
          const errorMsg = getApiErrorMessage(err, 'Error al asignar taller mecánico.');
          this.toast.showError(errorMsg);
          Swal.fire({
            icon: 'error',
            title: 'Error de Transición',
            text: errorMsg,
            confirmButtonColor: '#c2410c'
          });
        }
      });
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // TRANSICIONES RÁPIDAS: INICIAR REPARACIÓN Y CONTROL DE CALIDAD
  // ═══════════════════════════════════════════════════════════════════════════

  onStartRepair(order: MaintenanceOrder): void {
    Swal.fire({
      title: '¿Iniciar Reparación?',
      html: `¿Confirmas el inicio de los trabajos en taller para la orden <b>${order.orderCode}</b> (Vehículo: <b>${order.resourcePlate}</b>)?`,
      icon: 'question',
      showCancelButton: true,
      confirmButtonColor: '#2563eb',
      cancelButtonColor: '#475569',
      confirmButtonText: 'Sí, iniciar trabajos',
      cancelButtonText: 'Cancelar'
    }).then((result) => {
      if (result.isConfirmed) {
        this.maintenanceService
          .startRepair(order.id)
          .pipe(takeUntilDestroyed(this.destroyRef))
          .subscribe({
            next: (res) => {
              this.toast.showSuccess(`Orden ${res.orderCode} en reparación (IN_WORKSHOP).`);
              this.loadOrders();
            },
            error: (err: unknown) => {
              const errorMsg = getApiErrorMessage(err, 'No se pudo iniciar la reparación.');
              this.toast.showError(errorMsg);
              Swal.fire({ icon: 'error', title: 'Error', text: errorMsg });
            }
          });
      }
    });
  }

  onPassToQualityControl(order: MaintenanceOrder): void {
    Swal.fire({
      title: '¿Enviar a Control de Calidad?',
      html: `¿Los trabajos mecánicos concluyeron y el vehículo <b>${order.resourcePlate}</b> pasará a pruebas y control de calidad?`,
      icon: 'question',
      showCancelButton: true,
      confirmButtonColor: '#7c3aed',
      cancelButtonColor: '#475569',
      confirmButtonText: 'Sí, pasar a control',
      cancelButtonText: 'Cancelar'
    }).then((result) => {
      if (result.isConfirmed) {
        this.maintenanceService
          .passToQualityControl(order.id)
          .pipe(takeUntilDestroyed(this.destroyRef))
          .subscribe({
            next: (res) => {
              this.toast.showSuccess(`Orden ${res.orderCode} en Control de Calidad.`);
              this.loadOrders();
            },
            error: (err: unknown) => {
              const errorMsg = getApiErrorMessage(err, 'No se pudo pasar a control de calidad.');
              this.toast.showError(errorMsg);
              Swal.fire({ icon: 'error', title: 'Error', text: errorMsg });
            }
          });
      }
    });
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // MODAL ALTA TÉCNICA (QUALITY_CONTROL -> COMPLETED)
  // ═══════════════════════════════════════════════════════════════════════════

  onOpenDischargeModal(order: MaintenanceOrder): void {
    this.hasDischargeFormSubmitted.set(false);
    this.currentOrderIdForDischarge.set(order.id);
    this.currentOrderCodeForDischarge.set(order.orderCode);
    this.dischargeForm = {
      technicalVerdict: '',
      testsPerformed: '',
      exitMileage: order.reportedMileage ? order.reportedMileage + 10 : 0,
      finalCost: 0,
      remarks: '',
      mediaUrl: ''
    };
    this.isDischargeModalOpen.set(true);
  }

  onCloseDischargeModal(): void {
    this.isDischargeModalOpen.set(false);
  }

  onSubmitTechnicalDischarge(): void {
    this.hasDischargeFormSubmitted.set(true);
    const id = this.currentOrderIdForDischarge();
    if (this.isTechnicalVerdictInvalid(this.dischargeForm.technicalVerdict)) {
      this.toast.showError(
        'El dictamen técnico de conformidad es obligatorio (mínimo 5 caracteres).'
      );
      return;
    }
    if (
      this.dischargeForm.exitMileage === null ||
      this.dischargeForm.exitMileage === undefined ||
      this.dischargeForm.exitMileage < 0
    ) {
      this.toast.showError('El kilometraje de salida debe ser un número válido mayor o igual a 0.');
      return;
    }
    if (this.isCostInvalid(this.dischargeForm.finalCost)) {
      this.toast.showError('El costo final facturado no puede ser un valor negativo.');
      return;
    }
    if (this.isUrlInvalid(this.dischargeForm.mediaUrl)) {
      this.toast.showError(
        'La URL del acta de entrega o factura debe ser válida (debe iniciar con http:// o https://).'
      );
      return;
    }

    this.isSubmitting.set(true);
    this.maintenanceService
      .issueTechnicalDischarge(id, this.dischargeForm)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          this.isSubmitting.set(false);
          this.onCloseDischargeModal();
          this.toast.showSuccess(
            `Alta técnica emitida para orden ${res.orderCode}. Vehículo ${res.resourcePlate} disponible.`
          );
          Swal.fire({
            icon: 'success',
            title: '¡Alta Técnica Emitida!',
            html: `La orden <b>${res.orderCode}</b> ha sido completada exitosamente.<br>El vehículo <b>${res.resourcePlate}</b> vuelve a estar <b>DISPONIBLE</b> para el servicio.`,
            confirmButtonColor: '#15803d'
          });
          this.loadOrders();
          this.loadResources();
        },
        error: (err: unknown) => {
          this.isSubmitting.set(false);
          const errorMsg = getApiErrorMessage(err, 'Error al emitir el alta técnica.');
          this.toast.showError(errorMsg);
          Swal.fire({
            icon: 'error',
            title: 'Error',
            text: errorMsg,
            confirmButtonColor: '#c2410c'
          });
        }
      });
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // MODAL CANCELAR ORDEN
  // ═══════════════════════════════════════════════════════════════════════════

  onOpenCancelModal(order: MaintenanceOrder): void {
    this.hasCancelFormSubmitted.set(false);
    this.currentOrderIdForCancel.set(order.id);
    this.currentOrderCodeForCancel.set(order.orderCode);
    this.cancelForm = { reason: '' };
    this.isCancelModalOpen.set(true);
  }

  onCloseCancelModal(): void {
    this.isCancelModalOpen.set(false);
  }

  onSubmitCancel(): void {
    this.hasCancelFormSubmitted.set(true);
    const id = this.currentOrderIdForCancel();
    if (this.isCancelReasonInvalid(this.cancelForm.reason)) {
      this.toast.showError('El motivo de cancelación debe tener al menos 5 caracteres.');
      return;
    }

    this.isSubmitting.set(true);
    this.maintenanceService
      .cancel(id, this.cancelForm)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          this.isSubmitting.set(false);
          this.onCloseCancelModal();
          this.toast.showInfo(
            `Orden ${res.orderCode} cancelada. El vehículo fue devuelto a DISPONIBLE.`
          );
          this.loadOrders();
          this.loadResources();
        },
        error: (err: unknown) => {
          this.isSubmitting.set(false);
          const errorMsg = getApiErrorMessage(err, 'Error al cancelar la orden.');
          this.toast.showError(errorMsg);
          Swal.fire({ icon: 'error', title: 'Error', text: errorMsg });
        }
      });
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // MODAL DETALLE / TIMELINE COMPLETO
  // ═══════════════════════════════════════════════════════════════════════════

  onViewDetail(order: MaintenanceOrder): void {
    this.isLoadingDetail.set(true);
    this.selectedOrderDetail.set(null);
    this.isDetailModalOpen.set(true);

    this.maintenanceService
      .getById(order.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (detail) => {
          this.selectedOrderDetail.set(detail);
          this.isLoadingDetail.set(false);
        },
        error: () => {
          this.isLoadingDetail.set(false);
          this.onCloseDetailModal();
          this.toast.showError('No se pudo cargar el detalle de la orden.');
        }
      });
  }

  onCloseDetailModal(): void {
    this.isDetailModalOpen.set(false);
    this.selectedOrderDetail.set(null);
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // HELPERS VISUALES Y ETIQUETAS
  // ═══════════════════════════════════════════════════════════════════════════

  getStatusLabel(status: OrderStatus | string): string {
    switch (status) {
      case 'REGISTRADA':
      case 'REGISTERED':
        return 'Registrada';
      case 'EN_DIAGNOSTICO':
      case 'IN_DIAGNOSIS':
        return 'En Diagnóstico';
      case 'EN_TALLER':
      case 'IN_WORKSHOP':
        return 'En Taller';
      case 'EN_CONTROL_CALIDAD':
      case 'QUALITY_CONTROL':
        return 'Control Calidad';
      case 'FINALIZADA':
      case 'COMPLETED':
        return 'Completada / Alta';
      case 'CANCELADA':
      case 'CANCELLED':
        return 'Cancelada';
      default:
        return status || 'Desconocido';
    }
  }

  getStatusBadgeClass(status: OrderStatus | string): string {
    switch (status) {
      case 'REGISTRADA':
      case 'REGISTERED':
        return 'bg-amber-100 text-amber-800 border-amber-200';
      case 'EN_DIAGNOSTICO':
      case 'IN_DIAGNOSIS':
        return 'bg-cyan-100 text-cyan-800 border-cyan-200';
      case 'EN_TALLER':
      case 'IN_WORKSHOP':
        return 'bg-blue-100 text-blue-800 border-blue-200';
      case 'EN_CONTROL_CALIDAD':
      case 'QUALITY_CONTROL':
        return 'bg-purple-100 text-purple-800 border-purple-200';
      case 'FINALIZADA':
      case 'COMPLETED':
        return 'bg-emerald-100 text-emerald-800 border-emerald-200';
      case 'CANCELADA':
      case 'CANCELLED':
        return 'bg-rose-100 text-rose-800 border-rose-200';
      default:
        return 'bg-slate-100 text-slate-800 border-slate-200';
    }
  }

  getPriorityLabel(priority?: OrderPriority | string | null): string {
    switch (priority) {
      case 'BAJA':
      case 'LOW':
        return 'Baja';
      case 'MEDIA':
      case 'MEDIUM':
        return 'Media';
      case 'ALTA':
      case 'HIGH':
        return 'Alta';
      case 'CRITICA':
      case 'CRITICAL':
        return 'Crítica';
      default:
        return priority || 'Normal';
    }
  }

  getPriorityBadgeClass(priority?: OrderPriority | string | null): string {
    switch (priority) {
      case 'CRITICA':
      case 'CRITICAL':
        return 'bg-red-500 text-white animate-pulse font-bold';
      case 'ALTA':
      case 'HIGH':
        return 'bg-orange-700 text-white font-semibold';
      case 'MEDIA':
      case 'MEDIUM':
        return 'bg-sky-500 text-white';
      case 'BAJA':
      case 'LOW':
        return 'bg-slate-400 text-white';
      default:
        return 'bg-slate-200 text-slate-700';
    }
  }

  getMaintenanceTypeLabel(type: MaintenanceType | string): string {
    switch (type) {
      case 'PREVENTIVO':
      case 'PREVENTIVE':
        return 'Preventivo';
      case 'CORRECTIVO':
      case 'CORRECTIVE':
        return 'Correctivo';
      case 'CORRECTIVO_ACCIDENTE':
      case 'CORRECTIVE_ACCIDENT':
        return 'Por Siniestro / Accidente';
      case 'INSPECCION_REGLAMENTARIA':
      case 'REGULATORY_INSPECTION':
        return 'Revisión Técnica';
      default:
        return type || 'Mantenimiento';
    }
  }

  formatDate(dateStr?: string | null): string {
    if (!dateStr) return '—';
    try {
      const d = new Date(dateStr);
      return d.toLocaleDateString('es-PE', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch {
      return dateStr;
    }
  }

  isRucInvalid(ruc?: string | null): boolean {
    if (!ruc || !ruc.trim()) return false;
    return !/^[0-9]{11}$/.test(ruc.trim());
  }

  isPhoneInvalid(phone?: string | null): boolean {
    if (!phone || !phone.trim()) return false;
    return !/^[0-9]{9}$/.test(phone.trim());
  }

  isFailureReasonInvalid(reason?: string | null): boolean {
    if (!reason) return true;
    const trimmed = reason.trim();
    return trimmed.length < 5 || trimmed.length > 500;
  }

  isMileageInvalid(mileage?: number | null): boolean {
    if (mileage === null || mileage === undefined) return false;
    return Number(mileage) < 0;
  }

  isCostInvalid(cost?: number | null): boolean {
    if (cost === null || cost === undefined) return false;
    return Number(cost) < 0;
  }

  isWorkshopNameInvalid(name?: string | null): boolean {
    if (!name) return true;
    return name.trim().length < 3;
  }

  isTechnicalVerdictInvalid(verdict?: string | null): boolean {
    if (!verdict) return true;
    return verdict.trim().length < 5;
  }

  isCancelReasonInvalid(reason?: string | null): boolean {
    if (!reason) return true;
    return reason.trim().length < 5;
  }

  isUrlInvalid(url?: string | null): boolean {
    if (!url || !url.trim()) return false;
    try {
      const parsed = new URL(url.trim());
      return parsed.protocol !== 'http:' && parsed.protocol !== 'https:';
    } catch {
      return true;
    }
  }

  private createEmptyOrderForm(): CreateMaintenanceOrderRequest {
    return {
      resourceId: '',
      resourcePlate: '',
      maintenanceType: 'CORRECTIVO',
      priority: 'MEDIA',
      failureReason: '',
      reportedMileage: 0,
      incidentId: '',
      remarks: ''
    };
  }

  private createEmptyAssignForm(): AssignWorkshopRequest {
    return {
      workshopName: '',
      workshopRuc: '',
      mechanicInCharge: '',
      contactPhone: '',
      workshopAddress: '',
      estimatedCost: 0,
      estimatedDeliveryDate: '',
      initialDiagnosis: ''
    };
  }

  private createEmptyDischargeForm(): TechnicalDischargeRequest {
    return {
      technicalVerdict: '',
      testsPerformed: '',
      exitMileage: 0,
      finalCost: 0,
      remarks: '',
      mediaUrl: ''
    };
  }

  private createEmptyEditForm(): UpdateMaintenanceOrderRequest {
    return {
      failureReason: '',
      reportedMileage: 0,
      priority: 'MEDIA',
      incidentId: '',
      remarks: '',
      workshopDetail: this.createEmptyAssignForm()
    };
  }

  onSearchQueryChange(query: string): void {
    this.searchQuery.set(query);
  }

  onSelectStatusFilter(status: string): void {
    this.statusFilter.set(status);
  }

  onCreateResourceChange(resourceId: string): void {
    this.createForm.resourceId = resourceId;
    this.onResourceChange(resourceId);
  }
}
