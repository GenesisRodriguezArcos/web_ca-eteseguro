/**
 * GeoMapPickerComponent — componente reutilizable de mapa (presentacional, sin reglas de dominio).
 *
 * Modos:
 *  - picker  → el usuario puede hacer click para fijar un pin (emit locationChange)
 *  - viewer  → solo lectura, muestra el marcador en la posición dada
 *
 * Controlled: the parent owns the point and passes it back through lat / lng.
 *
 * Inputs:
 *  lat / lng       — coordenadas actuales (opcionales)
 *  mode            — 'picker' (default) | 'viewer'
 *  height          — altura CSS del contenedor (default '320px')
 *  zoom            — nivel de zoom inicial (default 14)
 *  markerTitle     — texto del tooltip del marcador
 *  isLocating        — el contenedor está leyendo el GPS
 *
 * Outputs:
 *  locationChange  — emite { lat, lng } cada vez que el usuario mueve el pin
 *  gpsRequest      — el usuario pidió usar su ubicación actual
 */
import { Component, input, output, computed, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { OsmMapComponent, MapMarker } from '../osm-map/osm-map';

export interface GeoPoint {
  lat: number;
  lng: number;
}

@Component({
  selector: 'app-geo-map-picker',
  imports: [CommonModule, OsmMapComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="geo-map-wrap" [style.height]="height()">
      <!-- Barra de coordenadas (solo en modo picker) -->
      @if (mode() === 'picker') {
        <div class="geo-map-coords-bar">
          @if (current(); as current) {
            <span class="geo-map-coords-bar__pin">📍</span>
            <span class="geo-map-coords-bar__text">
              {{ current.lat | number: '1.6-6' }}, {{ current.lng | number: '1.6-6' }}
            </span>
            <button
              type="button"
              class="geo-map-coords-bar__clear"
              (click)="onClear()"
              title="Quitar ubicación"
              aria-label="Quitar ubicación"
            >
              ✕
            </button>
          } @else {
            <span class="geo-map-coords-bar__hint">{{ hint() }}</span>
          }
        </div>
      }

      <!-- Botón "Usar mi ubicación" (solo picker) -->
      @if (mode() === 'picker') {
        <button
          aria-label="Centrar en mi ubicación actual"
          type="button"
          class="geo-map-gps-btn"
          [class.geo-map-gps-btn--loading]="isLocating()"
          [disabled]="isLocating()"
          (click)="onUseGps()"
          title="Centrar en mi ubicación actual"
        >
          @if (isLocating()) {
            <span class="geo-map-spinner"></span>
          } @else {
            <svg
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 24 24"
              fill="currentColor"
              class="w-5 h-5"
            >
              <path
                fill-rule="evenodd"
                d="M12 2.25a.75.75 0 0 1 .75.75v.756a49.106 49.106 0 0 1 9.152 1 .75.75 0 0 1-.152 1.485h-1.918l2.474 10.124a.75.75 0 0 1-.375.84A6.723 6.723 0 0 1 18.75 18a6.723 6.723 0 0 1-3.131-.745.75.75 0 0 1-.375-.84l2.474-10.124H12.75v13.28c1.293.076 2.534.343 3.697.776a.75.75 0 0 1-.262 1.453h-8.37a.75.75 0 0 1-.262-1.453c1.162-.433 2.404-.7 3.697-.776V6.291H7.182l2.474 10.124a.75.75 0 0 1-.375.84A6.723 6.723 0 0 1 5.25 18a6.723 6.723 0 0 1-3.131-.745.75.75 0 0 1-.375-.84L4.218 6.291H2.3a.75.75 0 0 1-.152-1.485 49.105 49.105 0 0 1 9.152-1V3a.75.75 0 0 1 .75-.75Z"
                clip-rule="evenodd"
              />
            </svg>
          }
        </button>
      }

      <!-- Mapa -->
      <app-osm-map
        height="100%"
        [center]="center()"
        [zoom]="mapZoom()"
        [markers]="markers()"
        (mapClick)="onPinLocation($event)"
        (markerMoved)="onPinLocation($event.point)"
      />
    </div>
  `,
  styles: [
    `
      :host {
        display: block;
        height: 100%;
      }

      .geo-map-wrap {
        position: relative;
        border-radius: 0.75rem;
        overflow: hidden;
        border: 1.5px solid #e2e8f0;
        background: #f8fafc;
      }

      .geo-map-coords-bar {
        position: absolute;
        top: 0.5rem;
        left: 50%;
        transform: translateX(-50%);
        z-index: 500;
        display: flex;
        align-items: center;
        gap: 0.4rem;
        background: rgba(255, 255, 255, 0.96);
        backdrop-filter: blur(8px);
        border: 1px solid #e2e8f0;
        border-radius: 999px;
        padding: 0.3rem 0.85rem;
        font-size: 0.78rem;
        font-weight: 500;
        color: #334155;
        box-shadow: 0 2px 8px rgba(0, 0, 0, 0.12);
        white-space: nowrap;
        max-width: calc(100% - 2rem);
      }
      .geo-map-coords-bar__pin {
        font-size: 1rem;
      }
      .geo-map-coords-bar__text {
        font-variant-numeric: tabular-nums;
        color: #4f46e5;
      }
      .geo-map-coords-bar__hint {
        color: #475569;
        font-style: italic;
      }
      .geo-map-coords-bar__clear {
        background: none;
        border: none;
        cursor: pointer;
        color: #475569;
        font-size: 0.85rem;
        padding: 0 0.1rem;
        line-height: 1;
        border-radius: 0.25rem;
        transition: color 0.15s;
      }
      .geo-map-coords-bar__clear:hover {
        color: #b91c1c;
      }
      .geo-map-coords-bar__clear:focus-visible {
        outline: 2px solid #1e3a8a;
        outline-offset: 2px;
      }

      .geo-map-gps-btn {
        position: absolute;
        bottom: 5.5rem;
        right: 0.6rem;
        z-index: 500;
        display: flex;
        align-items: center;
        justify-content: center;
        width: 2.4rem;
        height: 2.4rem;
        border-radius: 0.5rem;
        background: #fff;
        border: 1px solid #e2e8f0;
        box-shadow: 0 2px 6px rgba(0, 0, 0, 0.14);
        cursor: pointer;
        color: #4f46e5;
        transition:
          background 0.15s,
          color 0.15s;
      }
      .geo-map-gps-btn:hover:not(:disabled) {
        background: #4f46e5;
        color: #fff;
      }
      .geo-map-gps-btn--loading {
        cursor: not-allowed;
        opacity: 0.6;
      }
      .geo-map-gps-btn:disabled {
        cursor: not-allowed;
      }

      .geo-map-spinner {
        width: 1rem;
        height: 1rem;
        border: 2px solid #c7d2fe;
        border-top-color: #4f46e5;
        border-radius: 50%;
        animation: spin 0.7s linear infinite;
      }
      @keyframes spin {
        to {
          transform: rotate(360deg);
        }
      }

      .geo-info-window {
        font-family: inherit;
        font-size: 0.82rem;
        line-height: 1.5;
      }
    `
  ]
})
export class GeoMapPickerComponent {
  readonly lat = input<number | null | undefined>(null);
  readonly lng = input<number | null | undefined>(null);
  readonly mode = input<'picker' | 'viewer'>('picker');
  readonly height = input('320px');
  readonly zoom = input(14);
  readonly markerTitle = input('Ubicación');
  readonly hint = input('Haz clic en el mapa para fijar la ubicación');
  readonly isLocating = input(false);

  readonly locationChange = output<GeoPoint | null>();
  readonly gpsRequest = output<void>();

  // Cañete, Lima, Perú
  private readonly DEFAULT_CENTER: GeoPoint = { lat: -13.0767, lng: -76.3896 };

  readonly current = computed<GeoPoint | null>(() => {
    const lat = this.lat();
    const lng = this.lng();
    return lat != null && lng != null ? { lat, lng } : null;
  });
  readonly center = computed(() => this.current() ?? this.DEFAULT_CENTER);
  readonly mapZoom = computed(() => (this.current() ? this.zoom() : 13));

  readonly markers = computed<MapMarker[]>(() => {
    const current = this.current();
    return current
      ? [
          {
            ...current,
            title: this.markerTitle(),
            isDraggable: this.mode() === 'picker',
            popup: `${this.markerTitle()}
${current.lat.toFixed(6)}, ${current.lng.toFixed(6)}`
          }
        ]
      : [];
  });

  onPinLocation(p: GeoPoint): void {
    if (this.mode() !== 'picker') return;
    this.locationChange.emit({ lat: p.lat, lng: p.lng });
  }

  onClear(): void {
    this.locationChange.emit(null);
  }

  onUseGps(): void {
    this.gpsRequest.emit();
  }
}
