import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { HttpClient } from '@angular/common/http';
import { of } from 'rxjs';

import { AuthService } from '../../auth/auth.service';
import { MunicipalityService } from '../../services/municipality';
import { TenantContextService } from '../../services/tenant-context.service';
import { ReportBrandingService } from './report-branding';

describe('ReportBrandingService (STD-132)', () => {
  it('vuelve a pedir el membrete tras cambiar de tenant o cerrar sesión', async () => {
    const tenantId = signal('m-1');
    const currentTenant = computed(() =>
      tenantId() === 'default'
        ? null
        : { id: tenantId(), slug: tenantId(), name: tenantId(), municipalityId: tenantId() }
    );
    const municipalities = jasmine.createSpyObj<MunicipalityService>('m', ['getPublic']);
    municipalities.getPublic.and.returnValue(
      of({ id: 'm-1', businessName: 'Municipalidad de Cañete', logoUrl: null })
    );
    TestBed.configureTestingModule({
      providers: [
        { provide: HttpClient, useValue: {} },
        { provide: MunicipalityService, useValue: municipalities },
        { provide: TenantContextService, useValue: { tenantId, currentTenant } },
        {
          provide: AuthService,
          useValue: {
            getMunicipalityId: () => 'm-1',
            getDisplayName: () => 'Ana',
            hasRole: () => true
          }
        }
      ]
    });
    const branding = TestBed.inject(ReportBrandingService);
    TestBed.tick();

    await branding.getLetterhead();
    await branding.getLetterhead();
    expect(municipalities.getPublic).toHaveBeenCalledTimes(1);

    tenantId.set('m-2');
    TestBed.tick();
    await branding.getLetterhead();
    expect(municipalities.getPublic).toHaveBeenCalledTimes(2);

    tenantId.set('default'); // logout: clearTenantState deja el tenant en null y limpia caché
    TestBed.tick();
    tenantId.set('m-2'); // re-ingreso: la caché quedó limpia y vuelve a consultar
    TestBed.tick();
    await branding.getLetterhead();
    expect(municipalities.getPublic).toHaveBeenCalledTimes(3);
  });
});
