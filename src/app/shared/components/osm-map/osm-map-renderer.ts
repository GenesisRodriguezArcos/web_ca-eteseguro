import { Injectable, NgZone, PLATFORM_ID, inject } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import type * as Leaflet from 'leaflet';

import type { GeoPoint, MapLine, MapMarker } from './osm-map';

export interface OsmMapOptions {
  center: GeoPoint;
  zoom: number;
  isInteractive: boolean;
  isDark: boolean;
}

export interface OsmMapView {
  markers: MapMarker[];
  lines: MapLine[];
  shouldFitBounds: boolean;
  center: GeoPoint | null;
  zoom: number;
}

export interface OsmMapHandlers {
  onMarkerClick: (marker: MapMarker) => void;
  onMarkerMoved: (marker: MapMarker, point: GeoPoint) => void;
}

/**
 * Leaflet instance of one `app-osm-map` (provided per component). Leaflet runs outside the Angular
 * zone so panning does not trigger change detection; only the emitted events re-enter it.
 */
@Injectable()
export class OsmMapRenderer {
  private readonly zone = inject(NgZone);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private L?: typeof Leaflet;
  private map?: Leaflet.Map;
  private layer?: Leaflet.LayerGroup;
  private resize?: ResizeObserver;

  async init(
    container: HTMLElement,
    options: OsmMapOptions,
    onMapClick: (point: GeoPoint) => void
  ): Promise<void> {
    if (!this.isBrowser) return;
    // Leaflet is CommonJS: in the production bundle its API lives under `default`.
    const mod = await import('leaflet');
    this.L = ((mod as unknown as { default?: typeof mod }).default ?? mod) as typeof mod;
    const leaflet = this.L;
    this.zone.runOutsideAngular(() => {
      this.map = leaflet.map(container, {
        center: options.center,
        zoom: options.zoom,
        zoomControl: options.isInteractive,
        dragging: options.isInteractive,
        scrollWheelZoom: false,
        doubleClickZoom: options.isInteractive,
        touchZoom: options.isInteractive,
        boxZoom: options.isInteractive,
        keyboard: options.isInteractive
      });
      leaflet
        .tileLayer(
          options.isDark
            ? 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png'
            : 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
          {
            maxZoom: 19,
            attribution: options.isDark
              ? '&copy; OpenStreetMap &copy; CARTO'
              : '&copy; OpenStreetMap'
          }
        )
        .addTo(this.map);
      this.layer = leaflet.layerGroup().addTo(this.map);
      this.map.on('click', (e: { latlng: { lat: number; lng: number } }) =>
        this.zone.run(() => onMapClick({ lat: e.latlng.lat, lng: e.latlng.lng }))
      );
      // En modales y paneles el tamaño cambia después de crear el mapa: sin esto quedan teselas grises.
      this.resize = new ResizeObserver(() => this.map?.invalidateSize());
      this.resize.observe(container);
    });
  }

  draw(view: OsmMapView, isInitial: boolean, handlers: OsmMapHandlers): void {
    const { L, map, layer } = this;
    if (!L || !map || !layer) return;
    this.zone.runOutsideAngular(() => {
      layer.clearLayers();
      for (const m of view.markers) {
        const icon = L.divIcon({
          className: 'osm-pin',
          html: m.isPoint
            ? `<div class="osm-punto" style="--pin:${getColor(m.color)}"></div>`
            : `<div class="osm-pin__cuerpo" style="--pin:${getColor(m.color)}"><span class="osm-pin__txt"></span></div>`,
          iconSize: m.isPoint ? [16, 16] : [30, 30],
          iconAnchor: m.isPoint ? [8, 8] : [15, 30],
          popupAnchor: [0, m.isPoint ? -8 : -28]
        });
        const marker = L.marker([m.lat, m.lng], {
          icon: icon,
          draggable: !!m.isDraggable,
          title: m.title ?? ''
        });
        if (m.popup) {
          const div = document.createElement('div');
          div.textContent = m.popup;
          marker.bindPopup(div);
        }
        marker.on('click', () => this.zone.run(() => handlers.onMarkerClick(m)));
        marker.on('dragend', () => {
          const p = marker.getLatLng();
          this.zone.run(() => handlers.onMarkerMoved(m, { lat: p.lat, lng: p.lng }));
        });
        marker.addTo(layer);
        // La etiqueta va como texto: nunca HTML del usuario dentro del icono.
        const txt = marker.getElement()?.querySelector('.osm-pin__txt');
        if (txt) txt.textContent = m.label ?? '';
      }
      for (const l of view.lines) {
        if (l.points.length < 2) continue;
        L.polyline(
          l.points.map((p) => [p.lat, p.lng] as [number, number]),
          {
            color: l.color ?? '#2563eb',
            weight: l.thickness ?? 4,
            opacity: 0.85,
            dashArray: l.isDashed ? '6 8' : undefined
          }
        ).addTo(layer);
      }
      const points = [...view.markers, ...view.lines.flatMap((l) => l.points)];
      if (view.shouldFitBounds && points.length > 1) {
        map.fitBounds(L.latLngBounds(points.map((p) => [p.lat, p.lng] as [number, number])), {
          padding: [32, 32],
          maxZoom: 16
        });
      } else if (view.center) {
        map.setView(view.center, view.zoom, { animate: !isInitial });
      }
    });
  }

  destroy(): void {
    this.resize?.disconnect();
    this.map?.remove();
  }
}

/** Solo colores CSS simples: el valor termina dentro de un atributo style. */
function getColor(c: string | undefined): string {
  return c && /^(#[0-9a-f]{3,8}|[a-z]+|(rgb|hsl|oklch)a?\([\d\s.,%/-]+\))$/i.test(c)
    ? c
    : '#1d4ed8';
}
