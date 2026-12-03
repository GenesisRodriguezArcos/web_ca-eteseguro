/**
 * OperatorTrackingPageComponent — página pública de compartición GPS.
 *
 * El operario abre esta URL en su celular (sin login).
 * Pide permiso GPS al browser, y cada 10 segundos envía la posición
 * al backend via POST /api/tracking/{id}/ubicacion.
 *
 * Diseño mobile-first, fondo oscuro tipo noche.
 */
import {
  Component,
  DestroyRef,
  OnInit,
  OnDestroy,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  NgZone,
  inject
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule, DOCUMENT } from '@angular/common';
import { ActivatedRoute } from '@angular/router';
import { OsmMapComponent, GeoPoint, MapMarker } from '../../../shared/components/osm-map/osm-map';
import { Subscription } from 'rxjs';

import { TrackingService } from '../../../core/services/tracking.service';

type StatusGps = 'waiting' | 'sharing' | 'offline' | 'denied';

@Component({
  selector: 'app-operator-tracking',
  imports: [CommonModule, OsmMapComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './operator-tracking.html',
  styleUrl: './operator-tracking.scss'
})
export class OperatorTrackingPageComponent implements OnInit, OnDestroy {
  private readonly destroyRef = inject(DestroyRef);
  subassignmentId = '';
  status: StatusGps = 'waiting';

  currentPosition: GeoPoint | null = null;
  accuracy: number | null = null;
  lastSentTime: Date | null = null;
  sendAttempts = 0;
  consecutiveErrors = 0;

  // Centro por defecto: Cañete, Lima, Perú
  readonly defaultCenter: GeoPoint = { lat: -13.0767, lng: -76.3896 };
  mapZoom = 16;

  get mapCenter(): GeoPoint {
    return this.currentPosition ?? this.defaultCenter;
  }

  get markers(): MapMarker[] {
    return this.currentPosition
      ? [{ ...this.currentPosition, isPoint: true, color: '#22d3ee', title: 'Mi posición' }]
      : [];
  }

  get statusLabel(): string {
    switch (this.status) {
      case 'waiting':
        return 'Esperando GPS…';
      case 'sharing':
        return 'Compartiendo ubicación…';
      case 'offline':
        return 'Sin conexión';
      case 'denied':
        return 'GPS denegado';
    }
  }

  get lastSentText(): string {
    if (!this.lastSentTime) return '—';
    return this.lastSentTime.toLocaleTimeString('es-PE', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
  }

  private watchId: number | null = null;
  private sendTimer: ReturnType<typeof setInterval> | null = null;
  private hasPendingSend = false;
  private lastSentAt = 0;
  private readonly THROTTLE_MS = 10_000;

  private readonly route = inject(ActivatedRoute);
  private readonly tracking = inject(TrackingService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly ngZone = inject(NgZone);
  private readonly doc = inject(DOCUMENT);

  private sub?: Subscription;

  ngOnInit(): void {
    this.subassignmentId = this.route.snapshot.paramMap.get('id') ?? '';
    this.startGps();
  }

  ngOnDestroy(): void {
    this.stopGps();
    this.sub?.unsubscribe();
  }

  private startGps(): void {
    if (!navigator.geolocation) {
      this.ngZone.run(() => {
        this.status = 'denied';
        this.cdr.markForCheck();
      });
      return;
    }

    this.watchId = navigator.geolocation.watchPosition(
      (pos) => this.ngZone.run(() => this.onPosition(pos)),
      (err) => this.ngZone.run(() => this.onError(err)),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 5_000 }
    );

    // Timer independiente que dispara envíos cada 10s
    this.sendTimer = setInterval(() => {
      if (this.currentPosition && this.hasPendingSend) {
        this.sendPosition(this.currentPosition.lat, this.currentPosition.lng, this.accuracy);
      }
    }, this.THROTTLE_MS);
  }

  private onPosition(pos: GeolocationPosition): void {
    const lat = pos.coords.latitude;
    const lng = pos.coords.longitude;
    const acc = pos.coords.accuracy ?? null;

    this.currentPosition = { lat, lng };
    this.accuracy = acc;
    this.status = 'sharing';
    this.consecutiveErrors = 0;

    const now = Date.now();
    if (now - this.lastSentAt >= this.THROTTLE_MS) {
      this.sendPosition(lat, lng, acc);
    } else {
      // Marcar para enviar en el próximo tick del timer
      this.hasPendingSend = true;
    }

    this.cdr.markForCheck();
  }

  private onError(err: GeolocationPositionError): void {
    if (err.code === GeolocationPositionError.PERMISSION_DENIED) {
      this.status = 'denied';
      this.stopGps();
    } else {
      this.consecutiveErrors++;
      if (this.consecutiveErrors >= 3) {
        this.status = 'offline';
      }
    }
    this.cdr.markForCheck();
  }

  private sendPosition(lat: number, lng: number, accuracy: number | null): void {
    if (!this.subassignmentId) return;
    this.hasPendingSend = false;
    this.lastSentAt = Date.now();
    this.sendAttempts++;

    this.sub = this.tracking
      .reportLocation(this.subassignmentId, lat, lng, accuracy)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.ngZone.run(() => {
            this.lastSentTime = new Date();
            this.consecutiveErrors = 0;
            this.status = 'sharing';
            this.cdr.markForCheck();
          });
        },
        error: () => {
          this.ngZone.run(() => {
            this.consecutiveErrors++;
            if (this.consecutiveErrors >= 3) {
              this.status = 'offline';
            }
            this.cdr.markForCheck();
          });
        }
      });
  }

  private stopGps(): void {
    if (this.watchId !== null) {
      navigator.geolocation.clearWatch(this.watchId);
      this.watchId = null;
    }
    if (this.sendTimer !== null) {
      clearInterval(this.sendTimer);
      this.sendTimer = null;
    }
  }

  onRetry(): void {
    this.status = 'waiting';
    this.consecutiveErrors = 0;
    this.stopGps();
    this.startGps();
    this.cdr.markForCheck();
  }
}
