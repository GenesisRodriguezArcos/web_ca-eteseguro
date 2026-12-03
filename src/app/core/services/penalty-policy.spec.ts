import { TestBed } from '@angular/core/testing';

import { AuthService } from '../auth/auth.service';
import { PENALTY_LEVEL, PenaltyResponse } from '../models/user';
import { PenaltyPolicyService } from './penalty-policy';

describe('PenaltyPolicyService (STD-011)', () => {
  function policyFor(...roles: string[]): PenaltyPolicyService {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        {
          provide: AuthService,
          useValue: { hasRole: (...r: string[]) => r.some((x) => roles.includes(x)) }
        }
      ]
    });
    return TestBed.inject(PenaltyPolicyService);
  }
  const penalty = (p: Partial<PenaltyResponse>) => p as PenaltyResponse;

  it('solo SUPER_ADMIN castiga sin alerta y escala', () => {
    const admin = policyFor('SUPER_ADMIN');
    expect(admin.canApplyManually()).toBeTrue();
    expect(admin.mustPenalizeFromAlert()).toBeFalse();
    expect(admin.canEscalate(penalty({ nivelCastigo: 1, proximoNivel: 2 }))).toBeTrue();

    const operator = policyFor('OPERADOR_ENTIDAD');
    expect(operator.canApplyManually()).toBeFalse();
    expect(operator.mustPenalizeFromAlert()).toBeTrue();
    expect(operator.canEscalate(penalty({ nivelCastigo: 1, proximoNivel: 2 }))).toBeFalse();
  });

  it('no escala sin siguiente nivel ni durante un bloqueo temporal activo', () => {
    const admin = policyFor('SUPER_ADMIN');
    expect(admin.canEscalate(null)).toBeFalse();
    expect(admin.canEscalate(penalty({ nivelCastigo: 3, proximoNivel: null }))).toBeFalse();
    expect(
      admin.canEscalate(
        penalty({
          nivelCastigo: PENALTY_LEVEL.BLOQUEO_TEMPORAL,
          proximoNivel: 3,
          isBlockActive: true
        })
      )
    ).toBeFalse();
  });

  it('levanta SUPER_ADMIN o la municipalidad, solo si hay castigo', () => {
    expect(policyFor('MUNICIPALIDAD_ADMIN').canLift(1)).toBeTrue();
    expect(policyFor('MUNICIPALIDAD_ADMIN').canLift(0)).toBeFalse();
    expect(policyFor('ENTIDAD_ADMIN').canLift(2)).toBeFalse();
  });
});
