import { Routes } from '@angular/router';

import { authGuard, loginGuard, roleGuard } from './core/guards/auth-guard';
import { tenantGuard } from './core/guards/tenant-guard';
import { ROLES } from './core/auth/auth.service';
import { MainLayoutComponent } from './layout/main-layout/main-layout';

export const routes: Routes = [
  {
    path: 'login',
    loadComponent: () => import('./features/login/login').then((m) => m.LoginPageComponent),
    canActivate: [loginGuard]
  },
  {
    path: '',
    component: MainLayoutComponent,
    canActivate: [authGuard],
    children: [
      {
        path: '',
        redirectTo: 'dashboard',
        pathMatch: 'full'
      },
      {
        path: 'dashboard',
        loadComponent: () =>
          import('./features/dashboard/dashboard').then((m) => m.DashboardComponent),
        canActivate: [tenantGuard]
      },
      {
        path: 'emergencias',
        loadComponent: () =>
          import('./features/microservices/incidents/incidents').then((m) => m.IncidentsComponent),
        canActivate: [
          roleGuard([
            ROLES.SUPER_ADMIN,
            ROLES.MUNICIPALIDAD_ADMIN,
            ROLES.ENTIDAD_ADMIN,
            ROLES.OPERADOR_ENTIDAD,
            ROLES.ANALISTA
          ]),
          tenantGuard
        ]
      },
      {
        path: 'incidents',
        redirectTo: 'emergencias',
        pathMatch: 'full'
      },
      {
        path: 'usuarios',
        loadComponent: () =>
          import('./features/microservices/users/users').then((m) => m.UsersPageComponent),
        canActivate: [roleGuard([ROLES.SUPER_ADMIN])]
      },
      {
        path: 'roles',
        loadComponent: () =>
          import('./features/microservices/roles/roles').then((m) => m.RolesPageComponent),
        canActivate: [roleGuard([ROLES.SUPER_ADMIN])]
      },
      {
        path: 'personal',
        loadComponent: () =>
          import('./features/microservices/entity-staff/entity-staff').then(
            (m) => m.EntityStaffPageComponent
          ),
        canActivate: [roleGuard([ROLES.ENTIDAD_ADMIN, ROLES.MUNICIPALIDAD_ADMIN]), tenantGuard]
      },
      {
        path: 'solicitudes-registro',
        loadComponent: () =>
          import('./features/microservices/registration-requests/registration-requests').then(
            (m) => m.RegistrationRequestsPageComponent
          ),
        canActivate: [roleGuard([ROLES.SUPER_ADMIN])]
      },
      {
        path: 'castigos',
        loadComponent: () =>
          import('./features/microservices/penalties/penalties').then(
            (m) => m.PenaltiesPageComponent
          ),
        canActivate: [
          roleGuard([
            ROLES.SUPER_ADMIN,
            ROLES.MUNICIPALIDAD_ADMIN,
            ROLES.ENTIDAD_ADMIN,
            ROLES.OPERADOR_ENTIDAD,
            ROLES.ANALISTA
          ]),
          tenantGuard
        ]
      },
      {
        path: 'usuarios-castigos',
        redirectTo: 'usuarios',
        pathMatch: 'full'
      },
      {
        path: 'entidades',
        loadComponent: () =>
          import('./features/microservices/entities/entities').then((m) => m.EntitiesPageComponent),
        canActivate: [roleGuard([ROLES.SUPER_ADMIN, ROLES.MUNICIPALIDAD_ADMIN]), tenantGuard]
      },
      {
        path: 'municipalidades',
        loadComponent: () =>
          import('./features/microservices/municipalities/municipalities').then(
            (m) => m.MunicipalitiesPageComponent
          ),
        canActivate: [roleGuard([ROLES.SUPER_ADMIN, ROLES.MUNICIPALIDAD_ADMIN]), tenantGuard]
      },
      {
        path: 'recursos-operativos',
        loadComponent: () =>
          import('./features/microservices/operational-resources/operational-resources').then(
            (m) => m.OperationalResourcesPageComponent
          ),
        canActivate: [
          roleGuard([
            ROLES.SUPER_ADMIN,
            ROLES.MUNICIPALIDAD_ADMIN,
            ROLES.ENTIDAD_ADMIN,
            ROLES.OPERADOR_ENTIDAD
          ]),
          tenantGuard
        ]
      },
      {
        path: 'asignacion-patrullaje',
        loadComponent: () =>
          import('./features/microservices/patrol-assignment/patrol-assignment').then(
            (m) => m.PatrolAssignmentPageComponent
          ),
        canActivate: [
          roleGuard([
            ROLES.SUPER_ADMIN,
            ROLES.MUNICIPALIDAD_ADMIN,
            ROLES.ENTIDAD_ADMIN,
            ROLES.OPERADOR_ENTIDAD
          ]),
          tenantGuard
        ]
      },
      {
        path: 'mantenimiento-flota',
        loadComponent: () =>
          import('./features/microservices/fleet-maintenance/fleet-maintenance').then(
            (m) => m.FleetMaintenanceComponent
          ),
        canActivate: [
          roleGuard([
            ROLES.SUPER_ADMIN,
            ROLES.MUNICIPALIDAD_ADMIN,
            ROLES.ENTIDAD_ADMIN,
            ROLES.OPERADOR_ENTIDAD
          ]),
          tenantGuard
        ]
      },
      {
        path: 'chat-entidades',
        loadComponent: () =>
          import('./features/microservices/entity-chat/entity-chat').then(
            (m) => m.EntityChatPageComponent
          ),
        canActivate: [
          roleGuard([ROLES.SUPER_ADMIN, ROLES.MUNICIPALIDAD_ADMIN, ROLES.ENTIDAD_ADMIN]),
          tenantGuard
        ]
      }
    ]
  },
  {
    path: 'tracking/:id',
    loadComponent: () =>
      import('./features/microservices/operator-tracking/operator-tracking').then(
        (m) => m.OperatorTrackingPageComponent
      )
    // Sin authGuard ni MainLayoutComponent — página pública para el operario en campo
  },
  {
    path: '**',
    redirectTo: 'dashboard'
  }
];
