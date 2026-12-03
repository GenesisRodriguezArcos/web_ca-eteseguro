import { Injectable, inject } from '@angular/core';

import { AuthService, ROLES } from '../auth/auth.service';
import { PENALTY_LEVEL, PenaltyResponse } from '../models/user';

/**
 * Who may apply, escalate or lift a penalty (STD-011). The backend validates each action again;
 * this only decides what the screens offer.
 */
@Injectable({ providedIn: 'root' })
export class PenaltyPolicyService {
  private readonly auth = inject(AuthService);

  /** Manual penalty (without an alert): SUPER_ADMIN only. */
  canApplyManually(): boolean {
    return this.auth.hasRole(ROLES.SUPER_ADMIN);
  }

  /** SUPER_ADMIN, or the municipality over penalties that started in it. */
  canLiftPenalties(): boolean {
    return this.auth.hasRole(ROLES.SUPER_ADMIN, ROLES.MUNICIPALIDAD_ADMIN);
  }

  /** Staff always penalize through a specific alert of their own scope. */
  mustPenalizeFromAlert(): boolean {
    return (
      !this.canApplyManually() &&
      this.auth.hasRole(ROLES.MUNICIPALIDAD_ADMIN, ROLES.ENTIDAD_ADMIN, ROLES.OPERADOR_ENTIDAD)
    );
  }

  /** A next level exists and an active temporary block is not cut short. */
  canEscalate(penalty: PenaltyResponse | null | undefined): boolean {
    if (!this.canApplyManually() || !penalty?.proximoNivel) return false;
    return !(penalty.nivelCastigo === PENALTY_LEVEL.BLOQUEO_TEMPORAL && penalty.isBlockActive);
  }

  canLift(level: number | null | undefined): boolean {
    return this.canLiftPenalties() && (level ?? 0) > 0;
  }
}
