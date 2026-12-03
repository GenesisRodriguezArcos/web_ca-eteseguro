import { getReportFileName } from '../template/report-format';
import {
  buildEntitiesSheet,
  buildMunicipalityRecordReport,
  buildMunicipalityRegistryReport
} from './municipalities-report';

const MUNICIPALITY = {
  name: 'Municipalidad Provincial de Cañete',
  ruc: '20145676112',
  type: 'Provincial',
  jurisdiction: 'Lima / Cañete / San Vicente de Cañete',
  phone: '(01) 581-2015',
  email: null,
  address: 'Jr. Bolognesi 250',
  entities: 1,
  status: 'Activa'
};
const ENT = {
  municipality: MUNICIPALITY.name,
  name: 'Serenazgo',
  ruc: '20111111111',
  type: 'Serenazgo',
  district: 'Imperial',
  status: 'Activa'
};

describe('municipalities-report', () => {
  it('padrón y ficha: título, columnas y nombre de archivo con el patrón común (REP6-20)', () => {
    const registry = buildMunicipalityRegistryReport([MUNICIPALITY], {
      status: 'Todas',
      search: ''
    });
    expect(registry.title).toBe('Padrón de Municipalidades');
    expect(registry.columns.map((c) => c.title)).toEqual([
      'Municipalidad',
      'RUC',
      'Tipo',
      'Jurisdicción',
      'Teléfono',
      'Correo',
      'Entidades',
      'Estado'
    ]);
    expect(getReportFileName(registry.documentName, 'pdf', '2026-10-21')).toBe(
      'Reporte_Municipalidades_2026-10-21.pdf'
    );

    const record = buildMunicipalityRecordReport(MUNICIPALITY, [ENT]);
    expect(record.title).toBe(`Ficha de Municipalidad — ${MUNICIPALITY.name}`);
    expect(record.columns.map((c) => c.title)).toEqual([
      'Entidad',
      'RUC',
      'Tipo',
      'Distrito',
      'Estado'
    ]);
    expect(getReportFileName(record.documentName, 'xlsx', record.placeholder)).toBe(
      'Ficha_Municipalidad_20145676112.xlsx'
    );
  });

  it('padrón: una fila por municipalidad, columna de estado marcada', () => {
    const r = buildMunicipalityRegistryReport([MUNICIPALITY], { status: 'Todas', search: '' });
    expect(r.rows).toEqual([
      [
        MUNICIPALITY.name,
        MUNICIPALITY.ruc,
        'Provincial',
        MUNICIPALITY.jurisdiction,
        MUNICIPALITY.phone,
        null,
        1,
        'Activa'
      ]
    ]);
    expect(r.columns.filter((c) => c.isStatus).map((c) => c.title)).toEqual(['Estado']);
  });

  it('ficha: datos de registro en la cabecera y entidades en el detalle', () => {
    const r = buildMunicipalityRecordReport(MUNICIPALITY, [ENT]);
    expect(r.filters?.find((f) => f.label === 'RUC')?.value).toBe(MUNICIPALITY.ruc);
    expect(r.placeholder).toBe(MUNICIPALITY.ruc);
    expect(r.rows).toEqual([['Serenazgo', '20111111111', 'Serenazgo', 'Imperial', 'Activa']]);
  });

  it('hoja de entidades del Excel incluye la municipalidad y marca el estado', () => {
    const h = buildEntitiesSheet([ENT]);
    expect(h.rows[0][0]).toBe(MUNICIPALITY.name);
    expect(h.columns[h.statuses![0]]).toBe('Estado');
  });
});
