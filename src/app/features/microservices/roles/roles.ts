import {
  Component,
  OnInit,
  computed,
  inject,
  signal,
  ChangeDetectionStrategy
} from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Observable, firstValueFrom, forkJoin } from 'rxjs';

import { RoleImportResult, SystemRole, UserAdminService } from '../../../core/services/user-admin';
import { readRolesFile } from './roles-import';
import { CivicToastService } from '../../../shared/services/civic-toast.service';
import { DialogDirective } from '../../../shared/directives/dialog-directive';

/** Roles que el sistema reconoce, en orden de alcance: nombre legible, alcance y descripción sugerida. */
const SYSTEM: Record<string, { name: string; sigla: string; scope: string; descripcion: string }> =
  {
    SUPER_ADMIN: {
      name: 'Super administrador',
      sigla: 'SA',
      scope: 'Plataforma',
      descripcion: 'Administración total de la plataforma'
    },
    MUNICIPALIDAD_ADMIN: {
      name: 'Administrador municipal',
      sigla: 'AM',
      scope: 'Municipalidad',
      descripcion: 'Gestiona su municipalidad: entidades y personal municipal'
    },
    ENTIDAD_ADMIN: {
      name: 'Administrador de entidad',
      sigla: 'AE',
      scope: 'Entidad',
      descripcion: 'Gestiona su entidad y su personal'
    },
    OPERADOR_ENTIDAD: {
      name: 'Operador',
      sigla: 'OP',
      scope: 'Entidad',
      descripcion: 'Atiende emergencias de su entidad'
    },
    ANALISTA: {
      name: 'Analista',
      sigla: 'AN',
      scope: 'Entidad o municipalidad',
      descripcion: 'Solo lectura de métricas de su entidad o municipalidad'
    },
    CIUDADANO: {
      name: 'Ciudadano',
      sigla: 'CI',
      scope: 'App de alertas',
      descripcion: 'Usuario de la app de alertas'
    }
  };
const ORDER = Object.keys(SYSTEM);

/** Fila del catálogo: rol creado, o pendiente si el sistema lo reconoce pero aún no existe. */
interface RoleRow {
  code: string;
  role?: SystemRole;
}

interface RoleForm {
  roleName: string;
  description: string;
  status: string;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-roles',
  imports: [DialogDirective, FormsModule, DatePipe],
  templateUrl: './roles.html',
  styleUrl: './roles.scss'
})
export class RolesPageComponent implements OnInit {
  private readonly api = inject(UserAdminService);
  private readonly toast = inject(CivicToastService);

  readonly roles = signal<SystemRole[]>([]);
  readonly available = signal<string[]>([]);
  readonly isLoading = signal(true);
  readonly isSaving = signal(false);
  /** null = modal cerrado; con id = edición. */
  readonly modal = signal<{ id?: string } | null>(null);
  readonly importResult = signal<RoleImportResult[] | null>(null);
  form: RoleForm = { roleName: '', description: '', status: 'ACTIVO' };
  readonly statuses = [
    { value: 'ACTIVO', name: 'Activo', efecto: 'Se puede asignar a usuarios' },
    { value: 'INACTIVO', name: 'Inactivo', efecto: 'No se asigna a usuarios nuevos' }
  ];

  /** Catálogo completo: creados y pendientes en orden de alcance; roles desconocidos al final. */
  readonly rows = computed<RoleRow[]>(() => {
    const created = new Map(this.roles().map((r) => [r.roleName, r]));
    const codes = [...new Set([...ORDER, ...created.keys()])].filter(
      (c) => created.has(c) || this.available().includes(c)
    );
    return codes.map((code) => ({ code: code, role: created.get(code) }));
  });

  info = (code: string) =>
    SYSTEM[code] ?? { name: code, sigla: code.slice(0, 2), scope: 'Sin definir', descripcion: '' };
  description = (role: SystemRole) => role.description || this.info(role.roleName).descripcion;

  ngOnInit(): void {
    this.onLoad();
  }

  async onLoad(): Promise<void> {
    this.isLoading.set(true);
    try {
      const { roles, disponibles: available } = await firstValueFrom(
        forkJoin({ roles: this.api.listRoles(), disponibles: this.api.getAvailableRoles() })
      );
      this.roles.set(roles);
      this.available.set(available);
    } catch (err) {
      this.toast.showError(getMessage(err, 'No se pudieron cargar los roles.'));
    } finally {
      this.isLoading.set(false);
    }
  }

  onOpenCreate(name = this.available()[0] ?? ''): void {
    this.form = { roleName: name, description: this.info(name).descripcion, status: 'ACTIVO' };
    this.modal.set({});
  }

  onOpenEdit(role: SystemRole): void {
    this.form = {
      roleName: role.roleName,
      description: this.description(role),
      status: role.status ?? 'ACTIVO'
    };
    this.modal.set({ id: role.id });
  }

  onChangeName(name: string): void {
    this.form.roleName = name;
    this.form.description = this.info(name).descripcion;
  }

  async onSave(): Promise<void> {
    const id = this.modal()?.id;
    const op = id
      ? this.api.updateRole(id, { description: this.form.description, status: this.form.status })
      : this.api.createRole(this.form.roleName, this.form.description);
    if (
      await this.run(
        op,
        id ? `Rol ${this.form.roleName} actualizado.` : `Rol ${this.form.roleName} creado.`
      )
    ) {
      this.modal.set(null);
    }
  }

  async onImportFile(input: HTMLInputElement): Promise<void> {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    let rows;
    try {
      rows = await readRolesFile(file);
    } catch (err) {
      this.toast.showError(
        err instanceof Error
          ? `No se pudo leer el archivo: ${err.message}`
          : 'No se pudo leer el archivo.'
      );
      return;
    }
    if (!rows.length) {
      this.toast.showError('El archivo no contiene roles.');
      return;
    }
    this.isSaving.set(true);
    try {
      const result = await firstValueFrom(this.api.importRoles(rows));
      this.importResult.set(result);
      const created = result.filter((r) => r.result === 'CREADO').length;
      this.toast.showSuccess(
        `Importación: ${created} creado(s), ${result.length - created} omitido(s).`
      );
      await this.onLoad();
    } catch (err) {
      this.toast.showError(getMessage(err, 'No se pudo importar el archivo.'));
    } finally {
      this.isSaving.set(false);
    }
  }

  async onRemove(role: SystemRole): Promise<void> {
    if (
      !confirm(
        `¿Eliminar el rol ${role.roleName}? Solo es posible si ningún usuario lo tiene asignado.`
      )
    )
      return;
    await this.run(this.api.deleteRole(role.id), `Rol ${role.roleName} eliminado.`);
  }

  private async run(op: Observable<unknown>, ok: string): Promise<boolean> {
    this.isSaving.set(true);
    try {
      await firstValueFrom(op, { defaultValue: undefined });
      this.toast.showSuccess(ok);
      await this.onLoad();
      return true;
    } catch (err) {
      this.toast.showError(getMessage(err, 'No se pudo completar la operación.'));
      return false;
    } finally {
      this.isSaving.set(false);
    }
  }

  onPickRolesFile(input: HTMLInputElement): void {
    input.click();
  }

  onDismissImportResult(): void {
    this.importResult.set(null);
  }

  onCloseRoleModal(): void {
    this.modal.set(null);
  }
}

function getMessage(err: unknown, defaultValue: string): string {
  const e = (err as { error?: { error?: string } })?.error?.error;
  return typeof e === 'string' && e ? e : defaultValue;
}
