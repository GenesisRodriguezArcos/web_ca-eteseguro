/**
 * GeoPatrolMapComponent — mapa en tiempo real de patrulleros activos.
 *
 * Muestra todos los patrulleros activos con ubicación GPS registrada.
 * Soporta polling configurable para actualización en tiempo real.
 *
 * Inputs:
 *  subasignaciones   — lista de subasignaciones a mostrar
 *  getRecursoLabel   — función para resolver nombre de recurso por ID
 *  getEntidadLabel   — función para resolver nombre de entidad por ID
 *  height            — altura CSS del mapa (default '480px')
 *  radiusKm          — radio de búsqueda en km para el buscador de cercanos
 */
import { Component, ChangeDetectionStrategy, computed, input, output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  OsmMapComponent,
  MapMarker,
  GeoPoint
} from '../../../../shared/components/osm-map/osm-map';
import { Subassignment, NearbySubassignment } from '../../../../core/models/subassignment';

export interface PatrolMarker {
  sub: Subassignment;
  position: GeoPoint;
  color: string;
  label: string;
  entityLabel: string;
  distanceKm?: number;
}

const DEFAULT_CANETE_CENTER: GeoPoint = { lat: -13.0767, lng: -76.3896 };
const SHIFT_COLORS: Record<string, string> = {
  T_DIA: '#d97706',
  T_TARDE: '#ea580c',
  T_NOCHE: '#4f46e5'
};

@Component({
  selector: 'app-geo-patrol-map',
  imports: [CommonModule, FormsModule, OsmMapComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="geo-patrol-wrap" [style.height]="height()">
      <!-- Toolbar del mapa -->
      <div class="geo-patrol-toolbar">
        <div class="geo-patrol-toolbar__left">
          <span class="geo-patrol-toolbar__badge geo-patrol-toolbar__badge--activos">
            <span class="geo-patrol-pulse"></span>
            {{ markersWithLocation().length }} con GPS
          </span>
          <span class="geo-patrol-toolbar__badge geo-patrol-toolbar__badge--sin-gps">
            {{ markersWithoutLocation() }} sin GPS
          </span>
        </div>

        <!-- Buscador de cercanos -->
        <div class="geo-patrol-toolbar__right">
          <button
            type="button"
            class="geo-patrol-btn geo-patrol-btn--gps"
            [class.geo-patrol-btn--loading]="isSearchingNearby()"
            [disabled]="isSearchingNearby()"
            (click)="onSearchNearby()"
            title="Buscar patrulleros cercanos a tu posición"
          >
            @if (isSearchingNearby()) {
              <span class="geo-patrol-spinner"></span>
            } @else {
              <svg
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 24 24"
                fill="currentColor"
                class="w-4 h-4"
              >
                <path
                  fill-rule="evenodd"
                  d="m11.54 22.351.07.04.028.016a.76.76 0 0 0 .723 0l.028-.015.071-.041a16.975 16.975 0 0 0 1.144-.742 19.58 19.58 0 0 0 2.683-2.282c1.944-1.99 3.963-4.98 3.963-8.827a8.25 8.25 0 0 0-16.5 0c0 3.846 2.02 6.837 3.963 8.827a19.58 19.58 0 0 0 2.682 2.282 16.975 16.975 0 0 0 1.145.742ZM12 13.5a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z"
                  clip-rule="evenodd"
                />
              </svg>
            }
            Cercanos a mí
          </button>

          @if (hasNearbyResults()) {
            <button
              type="button"
              class="geo-patrol-btn geo-patrol-btn--clear"
              (click)="onClearNearby()"
              aria-label="Quitar filtro de cercanos"
            >
              ✕ Quitar filtro
            </button>
          }
        </div>
      </div>

      <!-- Mapa principal -->
      <div [style.height]="mapInnerHeight()">
        <app-osm-map
          height="100%"
          [center]="center()"
          [zoom]="mapZoom()"
          [markers]="markers()"
          [shouldFitBounds]="!myPosition()"
        />
      </div>

      <!-- Lista de cercanos -->
      @if (hasNearbyResults() && nearbyResults().length > 0) {
        <div class="geo-patrol-cercanos">
          <p class="geo-patrol-cercanos__title">Patrulleros cercanos (radio {{ radiusKm() }} km)</p>
          <div class="geo-patrol-cercanos__list">
            @for (c of nearbyResults(); track c.id) {
              <div class="geo-patrol-cercanos__item">
                <span class="geo-patrol-cercanos__icon">🚓</span>
                <div class="geo-patrol-cercanos__info">
                  <p class="geo-patrol-cercanos__nombre">{{ getResourceLabel()(c.resourceId) }}</p>
                  <p class="geo-patrol-cercanos__entidad">
                    {{ getEntityLabel()(c.targetEntityId) }}
                  </p>
                </div>
                <span class="geo-patrol-cercanos__dist"
                  >{{ c.distanceKm | number: '1.2-2' }} km</span
                >
              </div>
            }
          </div>
        </div>
      }

      @if (hasNearbyResults() && nearbyResults().length === 0 && !isSearchingNearby()) {
        <div class="geo-patrol-cercanos geo-patrol-cercanos--empty">
          <p>No hay patrulleros activos con GPS en un radio de {{ radiusKm() }} km.</p>
        </div>
      }
    </div>
  `,
  styles: [
    `
      :host {
        display: block;
      }

      .geo-patrol-wrap {
        position: relative;
        border-radius: 0.75rem;
        overflow: hidden;
        border: 1.5px solid #e2e8f0;
        background: #f8fafc;
        display: flex;
        flex-direction: column;
      }

      /* Toolbar */
      .geo-patrol-toolbar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.75rem;
        padding: 0.5rem 0.75rem;
        background: rgba(255, 255, 255, 0.97);
        border-bottom: 1px solid #e2e8f0;
        flex-shrink: 0;
        flex-wrap: wrap;
        z-index: 10;
      }
      .geo-patrol-toolbar__left,
      .geo-patrol-toolbar__right {
        display: flex;
        align-items: center;
        gap: 0.5rem;
        flex-wrap: wrap;
      }

      .geo-patrol-toolbar__badge {
        display: inline-flex;
        align-items: center;
        gap: 0.35rem;
        font-size: 0.72rem;
        font-weight: 600;
        padding: 0.2rem 0.6rem;
        border-radius: 999px;
      }
      .geo-patrol-toolbar__badge--activos {
        background: #dcfce7;
        color: #166534;
        border: 1px solid #bbf7d0;
      }
      .geo-patrol-toolbar__badge--sin-gps {
        background: #f1f5f9;
        color: #64748b;
        border: 1px solid #e2e8f0;
      }

      .geo-patrol-pulse {
        width: 0.5rem;
        height: 0.5rem;
        border-radius: 50%;
        background: #22c55e;
        box-shadow: 0 0 0 2px #bbf7d0;
        animation: pulse-gps 1.4s infinite;
        flex-shrink: 0;
      }
      @keyframes pulse-gps {
        0%,
        100% {
          box-shadow: 0 0 0 0 rgba(34, 197, 94, 0.6);
        }
        50% {
          box-shadow: 0 0 0 5px rgba(34, 197, 94, 0);
        }
      }

      .geo-patrol-btn {
        display: inline-flex;
        align-items: center;
        gap: 0.35rem;
        font-size: 0.75rem;
        font-weight: 600;
        padding: 0.3rem 0.75rem;
        border-radius: 0.4rem;
        border: 1.5px solid;
        cursor: pointer;
        transition:
          background 0.15s,
          color 0.15s;
      }
      .geo-patrol-btn--gps {
        background: #4f46e5;
        color: #fff;
        border-color: #4338ca;
      }
      .geo-patrol-btn--gps:hover:not(:disabled) {
        background: #4338ca;
      }
      .geo-patrol-btn--gps:disabled {
        opacity: 0.6;
        cursor: not-allowed;
      }
      .geo-patrol-btn--clear {
        background: #fee2e2;
        color: #b91c1c;
        border-color: #fecaca;
      }
      .geo-patrol-btn--clear:hover {
        background: #fecaca;
      }
      .geo-patrol-btn--loading {
        cursor: not-allowed;
      }

      .geo-patrol-spinner {
        width: 0.9rem;
        height: 0.9rem;
        border: 2px solid rgba(255, 255, 255, 0.3);
        border-top-color: #fff;
        border-radius: 50%;
        animation: spin 0.7s linear infinite;
      }
      @keyframes spin {
        to {
          transform: rotate(360deg);
        }
      }

      /* Info window */

      /* Lista cercanos */
      .geo-patrol-cercanos {
        background: rgba(255, 255, 255, 0.97);
        border-top: 1px solid #e2e8f0;
        padding: 0.6rem 0.75rem;
        flex-shrink: 0;
        max-height: 160px;
        overflow-y: auto;
      }
      .geo-patrol-cercanos--empty {
        font-size: 0.8rem;
        color: #475569;
        text-align: center;
        font-style: italic;
      }
      .geo-patrol-cercanos__title {
        font-size: 0.72rem;
        font-weight: 700;
        color: #4f46e5;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        margin: 0 0 0.4rem;
      }
      .geo-patrol-cercanos__list {
        display: flex;
        flex-direction: column;
        gap: 0.3rem;
      }
      .geo-patrol-cercanos__item {
        display: flex;
        align-items: center;
        gap: 0.5rem;
        background: #f8fafc;
        border: 1px solid #e2e8f0;
        border-radius: 0.4rem;
        padding: 0.35rem 0.5rem;
      }
      .geo-patrol-cercanos__icon {
        font-size: 0.9rem;
      }
      .geo-patrol-cercanos__info {
        flex: 1;
        min-width: 0;
      }
      .geo-patrol-cercanos__nombre {
        font-size: 0.78rem;
        font-weight: 600;
        color: #1e293b;
        margin: 0;
        overflow-wrap: anywhere;
      }
      .geo-patrol-cercanos__entidad {
        font-size: 0.68rem;
        color: #475569;
        margin: 0;
        overflow-wrap: anywhere;
      }
      .geo-patrol-cercanos__dist {
        font-size: 0.72rem;
        font-weight: 700;
        color: #0369a1;
        background: #e0f2fe;
        border-radius: 999px;
        padding: 0.1rem 0.45rem;
        white-space: nowrap;
      }
    `
  ]
})
export class GeoPatrolMapComponent {
  readonly subassignments = input<Subassignment[]>([]);
  readonly getResourceLabel = input<(id: string | null | undefined) => string>((id) => id ?? '-');
  readonly getEntityLabel = input<(id: string | null | undefined) => string>((id) => id ?? '-');
  readonly height = input<string>('480px');
  readonly radiusKm = input<number>(5);
  readonly myPosition = input<GeoPoint | null>(null);
  readonly isSearchingNearby = input<boolean>(false);
  readonly hasNearbyResults = input<boolean>(false);
  readonly nearbyResults = input<NearbySubassignment[]>([]);

  readonly searchNearbyRequested = output<void>();
  readonly clearNearbyRequested = output<void>();

  readonly markersWithoutLocation = computed(
    () =>
      (this.subassignments() ?? []).filter((s) => s.latitude == null || s.longitude == null).length
  );

  readonly markersWithLocation = computed<PatrolMarker[]>(() => {
    const subs = (this.subassignments() ?? []).filter(
      (s) => s.latitude != null && s.longitude != null
    );
    const nearby = this.nearbyResults();
    const resolveResource = this.getResourceLabel();
    const resolveEntity = this.getEntityLabel();
    return subs.map((s) => {
      const shift = s.shift ?? 'default';
      const match = nearby.find((cd) => cd.id === s.id);
      return {
        sub: s,
        position: { lat: s.latitude!, lng: s.longitude! },
        color: SHIFT_COLORS[shift] ?? '#64748b',
        label: resolveResource(s.resourceId),
        entityLabel: resolveEntity(s.targetEntityId),
        ...(match ? { distanceKm: match.distanceKm } : {})
      };
    });
  });

  readonly center = computed<GeoPoint>(() => {
    const userPos = this.myPosition();
    if (userPos) return userPos;
    const list = this.markersWithLocation();
    if (list.length === 0) return DEFAULT_CANETE_CENTER;
    const avgLat = list.reduce((acc, m) => acc + m.position.lat, 0) / list.length;
    const avgLng = list.reduce((acc, m) => acc + m.position.lng, 0) / list.length;
    return { lat: avgLat, lng: avgLng };
  });

  readonly mapZoom = computed<number>(() => (this.myPosition() ? 14 : 13));

  readonly mapInnerHeight = computed<string>(() =>
    this.hasNearbyResults() ? 'calc(100% - 44px - 160px)' : 'calc(100% - 44px)'
  );

  /** Pines por turno; el popup reemplaza al InfoWindow de Google (texto plano). */
  readonly markers = computed<MapMarker[]>(() => {
    const pins: MapMarker[] = this.markersWithLocation().map((m) => ({
      ...m.position,
      id: m.sub.id,
      color: m.color,
      label: '🚓',
      title: m.label,
      popup: [
        m.label,
        m.entityLabel,
        `Turno: ${this.formatText(m.sub.shift)}`,
        `Estado: ${m.sub.status}`,
        `Coords: ${m.position.lat.toFixed(5)}, ${m.position.lng.toFixed(5)}`,
        ...(m.distanceKm !== undefined ? [`Distancia: ${m.distanceKm.toFixed(2)} km`] : [])
      ].join('\n')
    }));
    const userPos = this.myPosition();
    return userPos
      ? [...pins, { ...userPos, isPoint: true, color: '#4f46e5', title: 'Tu posición' }]
      : pins;
  });

  onSearchNearby(): void {
    this.searchNearbyRequested.emit();
  }

  onClearNearby(): void {
    this.clearNearbyRequested.emit();
  }

  formatText(value: string | null | undefined): string {
    if (!value) return '-';
    return value
      .toLowerCase()
      .replaceAll('_', ' ')
      .replace(/\b\w/g, (l) => l.toUpperCase());
  }
}
