/**
 * Modelo de Recurso Operativo - Actualizado según API vg-ms-recursos
 * Estructura HÍBRIDA: catálogo (maestros) + operativos (transaccionales)
 * Alineado con backend Java Spring Boot
 */

export interface Location {
  zone?: string | null;
  code?: string | null;
  district?: string | null;
  nombre?: string | null;
  codigo?: string | null;
  distrito?: string | null;
  nombreZona?: string | null;
  nombreDistrito?: string | null;
  region?: string | null;
  nombreRegion?: string | null;
  districtName?: string | null;
  zoneName?: string | null;
}

export interface OperationalResource {
  // Identificadores principales
  id?: string;
  entityId?: string;
  entidadActualId?: string;
  municipalityId?: string;

  // Campos maestros (catálogo)
  key?: string;
  name?: string;
  type?: string;
  category?: string;
  icon?: string | null;

  // Campos transaccionales (operativos)
  internalCode?: string;
  responsible?: string | null;
  location?: Location | null;
  availability?: string | null;
  statusDetail?: string | null;

  // Estado y auditoría
  isActive?: boolean | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  createdBy?: string | null;
  updatedBy?: string | null;

  // ══════════════════════════════════════════════════════════════════════
  // COMPATIBILIDAD CON MODELO ANTERIOR (campos legacy del frontend)
  // ══════════════════════════════════════════════════════════════════════

  // Mapeo para compatibilidad con componentes existentes
  entidadId?: string; // → entityId
  catalogoId?: string; // → resuelto desde key con catálogo
  identificador?: string; // → internalCode
  encargadoNombre?: string | null; // → responsible
  zonaOperativa?: Location | null; // → location
  estadoDisponibilidad?: string | null; // → availability
  subestadoOperativo?: string | null; // → statusDetail
  estado?: string | null; // → derivado de active (ACTIVO/INACTIVO)
  creadoEn?: string | null; // → createdAt
  actualizadoEn?: string | null; // → updatedAt
  categoria?: string | null;
  nombre?: string | null;
  tipo?: string | null;

  // Campos legacy que ya no se usan pero se mantienen por compatibilidad
  entidad_id?: string | null;
  catalogo_id?: string | null;
  zona_operativa?: Location | null;
  encargado_nombre?: string | null;
  estado_disponibilidad?: string | null;
  subestado_operativo?: string | null;
  creado_en?: string | null;
  actualizado_en?: string | null;
  entidadPropietariaId?: string;
  entidadPertenecienteId?: string;
  prestamoActivoId?: string | null;
  ubicacionActual?: GpsLocation | null;
  ultimaActualizacionGps?: string | null;
}

/**
 * DTO simplificado para listados
 */
export interface OperationalResourceDto {
  id: string;
  identificador: string;
  estadoDisponibilidad: string;
  entidadActualId: string;
  zonaOperativaId?: string;
  ubicacionActual?: GpsLocation;
}

/**
 * Ubicación GPS (para tracking en tiempo real)
 * Diferente de Location que es zona operativa asignada
 */
export interface GpsLocation {
  lat?: number | null;
  lng?: number | null;
  direccion?: string | null;
  referencia?: string | null;
  [key: string]: unknown;
}
