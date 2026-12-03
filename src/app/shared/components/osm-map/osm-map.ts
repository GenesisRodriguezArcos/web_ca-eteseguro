/**
 * Mapa OpenStreetMap (Leaflet): sin API key ni facturación, a diferencia de Google Maps.
 * Declarativo: el padre pasa marcadores/líneas y escucha clics; Leaflet se importa solo en el navegador (SSR).
 */
import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  OnChanges,
  OnDestroy,
  ViewChild,
  inject,
  input,
  output
} from '@angular/core';
import { OsmMapRenderer } from './osm-map-renderer';

export interface GeoPoint {
  lat: number;
  lng: number;
}

export interface MapMarker extends GeoPoint {
  id?: string | number;
  /** Tooltip al pasar el mouse. */
  title?: string;
  /** Texto del popup al hacer clic; cada línea con `\n`. Se inserta como texto, nunca como HTML. */
  popup?: string;
  /** Color del pin (CSS). */
  color?: string;
  /** Emoji o 1-2 caracteres dentro del pin. */
  label?: string;
  /** Punto simple en vez de pin (p. ej. "mi posición"). */
  isPoint?: boolean;
  isDraggable?: boolean;
}

export interface MapLine {
  points: GeoPoint[];
  color?: string;
  thickness?: number;
  isDashed?: boolean;
}

const CENTER_CANETE: GeoPoint = { lat: -13.0767, lng: -76.3896 };

@Component({
  selector: 'app-osm-map',
  providers: [OsmMapRenderer],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div #contenedor class="osm-map" [style.height]="height()"></div>`,
  styles: [
    `
      :host {
        display: block;
        height: 100%;
      }
      .osm-map {
        width: 100%;
        z-index: 0;
      }
      :host ::ng-deep .osm-pin {
        background: none;
        border: 0;
      }
      :host ::ng-deep .osm-pin__cuerpo {
        position: relative;
        display: grid;
        place-items: center;
        width: 30px;
        height: 30px;
        border-radius: 50% 50% 50% 0;
        transform: rotate(-45deg);
        background: var(--pin, #1d4ed8);
        box-shadow:
          0 0 0 2px #fff,
          0 3px 8px rgb(0 0 0 / 0.35);
      }
      :host ::ng-deep .osm-pin__txt {
        transform: rotate(45deg);
        font:
          600 13px/1 system-ui,
          sans-serif;
        color: #fff;
      }
      :host ::ng-deep .osm-punto {
        width: 16px;
        height: 16px;
        border-radius: 50%;
        background: var(--pin, #2563eb);
        box-shadow:
          0 0 0 3px #fff,
          0 0 0 7px color-mix(in srgb, var(--pin, #2563eb) 30%, transparent);
      }
      :host ::ng-deep .leaflet-popup-content {
        margin: 10px 14px;
        font:
          13px/1.45 system-ui,
          sans-serif;
        white-space: pre-line;
      }
    `
  ]
})
export class OsmMapComponent implements AfterViewInit, OnChanges, OnDestroy {
  readonly center = input<GeoPoint | null>(null);
  readonly zoom = input<number>(14);
  readonly height = input<string>('320px');
  readonly markers = input<MapMarker[]>([]);
  readonly lines = input<MapLine[]>([]);
  /** Ajusta la vista para que se vean todos los marcadores y líneas (ignora `centro`/`zoom` si hay más de un punto). */
  readonly shouldFitBounds = input<boolean>(false);
  /** false = mapa fijo (sin arrastre ni zoom), para vistas de solo lectura. */
  readonly isInteractive = input<boolean>(true);
  /** Teselas oscuras (CARTO) para pantallas de uso nocturno, como el tracking del operario. */
  readonly isDark = input<boolean>(false);

  readonly mapClick = output<GeoPoint>();
  readonly markerClick = output<MapMarker>();
  readonly markerMoved = output<{ marker: MapMarker; point: GeoPoint }>();

  @ViewChild('contenedor', { static: true }) container!: ElementRef<HTMLDivElement>;

  private readonly renderer = inject(OsmMapRenderer);

  async ngAfterViewInit(): Promise<void> {
    await this.renderer.init(
      this.container.nativeElement,
      {
        center: this.center() ?? CENTER_CANETE,
        zoom: this.zoom(),
        isInteractive: this.isInteractive(),
        isDark: this.isDark()
      },
      (point) => this.mapClick.emit(point)
    );
    this.draw(true);
  }

  ngOnChanges(): void {
    this.draw(false);
  }

  ngOnDestroy(): void {
    this.renderer.destroy();
  }

  private draw(isInitial: boolean): void {
    this.renderer.draw(
      {
        markers: this.markers(),
        lines: this.lines(),
        shouldFitBounds: this.shouldFitBounds(),
        center: this.center(),
        zoom: this.zoom()
      },
      isInitial,
      {
        onMarkerClick: (marker) => this.markerClick.emit(marker),
        onMarkerMoved: (marker, point) => this.markerMoved.emit({ marker, point })
      }
    );
  }
}
