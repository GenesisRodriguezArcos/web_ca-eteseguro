import {
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  signal,
  viewChild,
  ChangeDetectionStrategy
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive } from '@angular/router';
import { filter, map } from 'rxjs/operators';

import { DatePipe } from '@angular/common';
import { AuthService, ROLES } from '../../../core/auth/auth.service';
import { NotificationDto } from '../../../core/services/notification';
import { MunicipalityService } from '../../../core/services/municipality';
import { TenantContextService } from '../../../core/services/tenant-context.service';
import { NotificationStoreService } from '../../../core/services/notification-store.service';
import { CivicToastHostComponent } from '../../../shared/components/civic-toast-host/civic-toast-host';
import { CivicToastService } from '../../../shared/services/civic-toast.service';
import { ChangePasswordComponent } from '../../auth/change-password/change-password';

type NavGroupKey = 'response' | 'management' | 'municipality' | 'admin';

interface MenuItem {
  label: string;
  /** Título en la barra superior. Si falta, se usa `label`. */
  pageTitle?: string;
  route: string;
  icon: string;
  isExact: boolean;
  group: NavGroupKey;
  /** Roles autorizados. `undefined` = visible para cualquier sesión. */
  roles?: readonly string[];
}

interface NavGroup {
  key: NavGroupKey;
  label: string;
  items: MenuItem[];
}

const NAV_GROUP_LABELS: Record<NavGroupKey, string> = {
  response: 'Respuesta',
  management: 'Gestión',
  municipality: 'Organización',
  admin: 'Administración'
};

const LIMA_TIME = new Intl.DateTimeFormat('es-PE', {
  timeZone: 'America/Lima',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false
});

const ROLE_LABELS: Record<string, string> = {
  [ROLES.SUPER_ADMIN]: 'Super administrador',
  [ROLES.MUNICIPALIDAD_ADMIN]: 'Administrador municipal',
  [ROLES.ENTIDAD_ADMIN]: 'Administrador de entidad',
  [ROLES.OPERADOR_ENTIDAD]: 'Operador',
  [ROLES.ANALISTA]: 'Analista',
  [ROLES.CIUDADANO]: 'Ciudadano'
};

/** Mismas líneas y colores que el panel del login. */
const LINES = [
  { number: '105', name: 'Policía', color: 'oklch(0.42 0.1 262)' },
  { number: '116', name: 'Bomberos', color: 'oklch(0.48 0.18 30)' },
  { number: '106', name: 'SAMU', color: 'oklch(0.44 0.11 175)' }
] as const;

const NAV_GROUP_ORDER: readonly NavGroupKey[] = ['response', 'management', 'municipality', 'admin'];

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-main-layout-shell',
  imports: [
    DatePipe,
    RouterLink,
    RouterLinkActive,
    CivicToastHostComponent,
    ChangePasswordComponent
  ],
  templateUrl: './main-layout-shell.html',
  styleUrl: './main-layout-shell.scss',
  host: {
    '(document:keydown.escape)': 'onEscape()',
    '(document:click)': 'onDocumentClick($event)'
  }
})
export class MainLayoutShellComponent {
  private readonly authService = inject(AuthService);
  private readonly router = inject(Router);
  private readonly tenantContext = inject(TenantContextService);
  protected readonly civicToast = inject(CivicToastService);
  private readonly municipalityService = inject(MunicipalityService);
  readonly notificationStore = inject(NotificationStoreService);

  /** Institución de la sesión; null para los usuarios de la plataforma, que ven la marca general. */
  readonly institution = computed(() => {
    const tenant = this.tenantContext.currentTenant();
    return tenant?.municipalityId && 'logoUrl' in tenant ? tenant : null;
  });

  readonly isSidebarOpen = signal(false);
  readonly isNotificationsDropdownOpen = signal(false);
  readonly isChangePasswordOpen = signal(false);
  readonly isAccountMenuOpen = signal(false);
  private readonly accountArea = viewChild.required<ElementRef<HTMLElement>>('accountArea');
  private readonly accountButton =
    viewChild.required<ElementRef<HTMLButtonElement>>('accountButton');
  /** Solo la cuenta titular (RUC) de la municipalidad; vg-ms-auth aplica la misma regla. */
  readonly canChangePassword = computed(
    () => this.authService.isMunicipalityAdmin() && this.authService.isOwner()
  );
  readonly session = this.authService.session;
  readonly limaTime = signal<string | null>(null);
  readonly lines = LINES;

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      // El perfil solo se pide al iniciar sesión; si falló o la sesión es anterior, se recupera aquí.
      if (!this.authService.session()?.profile) {
        this.authService.refreshProfile().pipe(takeUntilDestroyed(destroyRef)).subscribe();
      }
      this.loadBranding(destroyRef);
      this.notificationStore.start();
      const tick = () => this.limaTime.set(LIMA_TIME.format(new Date()));
      tick();
      const intervalId = setInterval(tick, 30_000);
      destroyRef.onDestroy(() => {
        clearInterval(intervalId);
        this.notificationStore.stop();
      });
    });
  }

  /** Cada institución ve su nombre y su logo sobre el mismo despliegue (STD-083). */
  private loadBranding(destroyRef: DestroyRef): void {
    const municipalityId = this.authService.getMunicipalityId();
    if (!municipalityId) return;
    this.municipalityService
      .getPublic(municipalityId)
      .pipe(takeUntilDestroyed(destroyRef))
      .subscribe({
        next: ({ businessName, logoUrl }) =>
          this.tenantContext.setBranding(municipalityId, {
            name: businessName,
            logoUrl: logoUrl ?? undefined
          }),
        error: () => undefined // sin datos de la institución se queda la marca de la plataforma
      });
  }

  private readonly currentUrl = toSignal(
    this.router.events.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd),
      map((event) => event.urlAfterRedirects)
    ),
    { initialValue: this.router.url }
  );

  /** Sin nombre en el perfil, AuthService devuelve el código del rol (p. ej. "CIUDADANO"). */
  readonly hasName = computed(() => !(this.authService.getDisplayName() in ROLE_LABELS));
  readonly displayName = computed(() => {
    const name = this.authService.getDisplayName();
    return ROLE_LABELS[name] ?? name;
  });
  readonly initials = computed(() => this.authService.getInitials());
  /** La cabecera ya muestra la institución: la cuenta titular no repite su nombre ni su tipo. */
  readonly isOwner = computed(() => this.authService.isOwner());
  readonly accountName = computed(() =>
    this.isOwner() ? 'Cuenta institucional' : this.displayName()
  );
  private readonly documentLabel = computed(() => {
    const session = this.authService.session();
    if (session?.profile?.dni) return `DNI ${session.profile.dni}`;
    return session?.entidad?.ruc ? `RUC ${session.entidad.ruc}` : '';
  });
  readonly accountDetail = computed(() => {
    const role = this.hasName() && !this.isOwner() ? this.roleLabel() : '';
    return role || this.documentLabel() || 'Sesión activa';
  });
  /** Datos que no entran en la fila de la cuenta: documento y correo. */
  readonly accountInfo = computed(() =>
    [this.documentLabel(), this.authService.session()?.profile?.email].filter(
      (value) => !!value && value !== this.accountDetail()
    )
  );
  readonly roleLabel = computed(() => {
    const session = this.authService.session();
    if (!session) return 'Invitado';
    const entityType = this.authService.getEntityType();
    if (entityType && entityType !== 'MUNICIPALIDAD') return entityType;
    const role = this.authService.getPrimaryRole();
    return role ? (ROLE_LABELS[role] ?? role) : 'Usuario';
  });

  readonly menuItems: readonly MenuItem[] = [
    {
      label: 'Dashboard',
      route: '/dashboard',
      icon: 'space_dashboard',
      isExact: true,
      group: 'response'
    },
    {
      label: 'Emergencias',
      route: '/emergencias',
      icon: 'e911_emergency',
      isExact: false,
      group: 'response'
    },
    {
      label: 'Recursos',
      route: '/recursos-operativos',
      icon: 'local_shipping',
      isExact: false,
      group: 'management'
    },
    {
      label: 'Patrullaje',
      route: '/asignacion-patrullaje',
      icon: 'route',
      isExact: false,
      group: 'management'
    },
    {
      label: 'Mantenimiento Flota',
      route: '/mantenimiento-flota',
      icon: 'build_circle',
      isExact: false,
      group: 'management',
      roles: [
        ROLES.SUPER_ADMIN,
        ROLES.MUNICIPALIDAD_ADMIN,
        ROLES.ENTIDAD_ADMIN,
        ROLES.OPERADOR_ENTIDAD
      ]
    },
    {
      label: 'Personal',
      pageTitle: 'Personal',
      route: '/personal',
      icon: 'group_add',
      isExact: false,
      group: 'management',
      roles: [ROLES.ENTIDAD_ADMIN, ROLES.MUNICIPALIDAD_ADMIN]
    },
    {
      label: 'Chat de Entidades',
      pageTitle: 'Chat de Coordinación',
      route: '/chat-entidades',
      icon: 'forum',
      isExact: false,
      group: 'management',
      roles: [ROLES.SUPER_ADMIN, ROLES.MUNICIPALIDAD_ADMIN, ROLES.ENTIDAD_ADMIN]
    },
    {
      label: 'Entidades',
      route: '/entidades',
      icon: 'apartment',
      isExact: false,
      group: 'municipality',
      roles: [ROLES.SUPER_ADMIN, ROLES.MUNICIPALIDAD_ADMIN]
    },
    {
      label: 'Municipalidades',
      route: '/municipalidades',
      icon: 'account_balance',
      isExact: false,
      group: 'municipality',
      roles: [ROLES.SUPER_ADMIN]
    },
    {
      label: 'Mi institución',
      route: '/municipalidades',
      icon: 'account_balance',
      isExact: false,
      group: 'municipality',
      roles: [ROLES.MUNICIPALIDAD_ADMIN]
    },
    {
      label: 'Usuarios',
      route: '/usuarios',
      icon: 'group',
      isExact: false,
      group: 'admin',
      roles: [ROLES.SUPER_ADMIN]
    },
    {
      label: 'Roles',
      route: '/roles',
      icon: 'admin_panel_settings',
      isExact: false,
      group: 'admin',
      roles: [ROLES.SUPER_ADMIN]
    },
    {
      label: 'Solicitudes',
      pageTitle: 'Solicitudes de registro',
      route: '/solicitudes-registro',
      icon: 'badge',
      isExact: false,
      group: 'admin',
      roles: [ROLES.SUPER_ADMIN]
    },
    {
      label: 'Castigos',
      route: '/castigos',
      icon: 'gavel',
      isExact: false,
      group: 'admin',
      roles: [
        ROLES.SUPER_ADMIN,
        ROLES.MUNICIPALIDAD_ADMIN,
        ROLES.ENTIDAD_ADMIN,
        ROLES.OPERADOR_ENTIDAD,
        ROLES.ANALISTA
      ]
    }
  ];

  readonly visibleMenu = computed<MenuItem[]>(() => {
    if (!this.authService.isAuthenticated()) return [];
    return this.menuItems.filter((item) => !item.roles || this.authService.hasRole(...item.roles));
  });

  readonly navGroups = computed<NavGroup[]>(() => {
    const items = this.visibleMenu();
    return NAV_GROUP_ORDER.map((key) => ({
      key,
      label: NAV_GROUP_LABELS[key],
      items: items.filter((item) => item.group === key)
    })).filter((group) => group.items.length > 0);
  });

  readonly activePage = computed(() => {
    const url = (this.currentUrl() ?? '').split('?')[0];
    // Primero el menú visible: una misma ruta cambia de nombre según el rol.
    const match = [...this.visibleMenu(), ...this.menuItems]
      .sort((a, b) => b.route.length - a.route.length)
      .find(
        (item) => url === item.route || (item.route !== '/dashboard' && url.startsWith(item.route))
      );
    return match ?? this.menuItems[0];
  });

  readonly scopeLabel = computed(() => {
    if (this.authService.isAdmin()) return 'Vista global · Todas las municipalidades';
    if (this.authService.isMunicipalScope()) return 'Vista municipal · Solo lectura de emergencias';
    const type = this.authService.getEntityType();
    if (type) return `Vista de entidad · ${type}`;
    if (this.authService.getEntityId()) return 'Vista de entidad';
    return '';
  });

  onToggleSidebar(): void {
    this.isSidebarOpen.update((isOpen) => !isOpen);
  }

  onCloseSidebar(): void {
    this.isSidebarOpen.set(false);
  }

  onToggleAccountMenu(): void {
    this.isAccountMenuOpen.update((isOpen) => !isOpen);
  }

  /** Devuelve el foco al botón antes de quitar el menú, para que el diálogo lo recupere al cerrarse. */
  onOpenChangePassword(): void {
    this.closeAccountMenu();
    this.isChangePasswordOpen.set(true);
  }

  onDocumentClick(event: Event): void {
    if (!this.accountArea().nativeElement.contains(event.target as Node)) {
      this.isAccountMenuOpen.set(false);
    }
  }

  /** Cierra el menú al salir con Tab; sin destino (clic en Safari) decide `onDocumentClick`. */
  onAccountFocusOut(event: FocusEvent): void {
    const next = event.relatedTarget as Node | null;
    if (next && !this.accountArea().nativeElement.contains(next)) {
      this.isAccountMenuOpen.set(false);
    }
  }

  private closeAccountMenu(): void {
    this.accountButton().nativeElement.focus();
    this.isAccountMenuOpen.set(false);
  }

  onToggleNotifications(): void {
    this.isNotificationsDropdownOpen.update((isOpen) => !isOpen);
  }

  onCloseNotifications(): void {
    this.isNotificationsDropdownOpen.set(false);
  }

  onOpenNotification(noti: NotificationDto): void {
    this.isNotificationsDropdownOpen.set(false);
    this.notificationStore.openNotification(noti);
  }

  onMarkAllNotificationsRead(): void {
    this.notificationStore.markAllAsRead();
  }

  onDismissToast(): void {
    this.notificationStore.dismissToast();
  }

  /** Esc cierra lo que esté abierto encima del contenido (teclado, STD-109). */
  onEscape(): void {
    if (this.isAccountMenuOpen()) {
      this.closeAccountMenu();
      return;
    }
    this.isNotificationsDropdownOpen.set(false);
    this.isSidebarOpen.set(false);
  }

  onLogout(): void {
    this.notificationStore.stop();
    this.authService.logout();
    this.router.navigate(['/login']);
  }

  onCloseChangePassword(): void {
    this.isChangePasswordOpen.set(false);
  }
}
