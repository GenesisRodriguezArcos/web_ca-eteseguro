import { parseCsvRows, fromTable, readRolesFile } from './roles-import';

describe('roles-import', () => {
  it('lee CSV con ; comillas y encabezados en español', () => {
    const rows = parseCsvRows(
      '﻿rol;descripcion\r\nANALISTA;"Métricas; solo lectura"\r\n\r\nCIUDADANO;\n'
    );
    expect(fromTable(rows)).toEqual([
      { roleName: 'ANALISTA', description: 'Métricas; solo lectura' },
      { roleName: 'CIUDADANO' }
    ]);
  });

  it('sin encabezado usa columna 1 como rol', () => {
    expect(fromTable(parseCsvRows('OPERADOR_ENTIDAD,Atiende emergencias'))).toEqual([
      { roleName: 'OPERADOR_ENTIDAD', description: 'Atiende emergencias' }
    ]);
  });

  it('lee JSON como arreglo, { roles } o nombres sueltos', async () => {
    const json = (t: string) => readRolesFile(new File([t], 'r.json'));
    expect(await json('[{"roleName":"ANALISTA","description":"x"}]')).toEqual([
      { roleName: 'ANALISTA', description: 'x' }
    ]);
    expect(await json('{"roles":[{"nombre_rol":"CIUDADANO"},"ENTIDAD_ADMIN"]}')).toEqual([
      { roleName: 'CIUDADANO' },
      { roleName: 'ENTIDAD_ADMIN' }
    ]);
  });

  it('rechaza formatos no soportados', async () => {
    await expectAsync(readRolesFile(new File(['x'], 'r.pdf'))).toBeRejectedWithError(
      /Formato no soportado/
    );
  });
});
