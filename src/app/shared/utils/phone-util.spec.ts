import { formatTypedPhone, validatePhonePeru } from './phone-util';
import { filterName } from './input-util';

describe('validarTelefonoPeru', () => {
  it('acepta celulares de 9 dígitos que empiezan con 9, con o sin +51', () => {
    expect(validatePhonePeru('987 654 321')).toBe('');
    expect(validatePhonePeru('987654321')).toBe('');
    expect(validatePhonePeru('+51 987 654 321')).toBe('');
    expect(validatePhonePeru('')).toBe('');
  });

  it('rechaza fijos, longitudes distintas a 9 y letras', () => {
    expect(validatePhonePeru('5812345')).toContain('empezar con 9');
    expect(validatePhonePeru('98765432')).toContain('9 dígitos');
    expect(validatePhonePeru('9876543210')).toContain('9 dígitos');
    expect(validatePhonePeru('98765a321')).toContain('solo números');
  });
});

describe('formatearTelefonoAlEscribir', () => {
  it('descarta letras y agrupa el celular', () => {
    expect(formatTypedPhone('98a7654321')).toBe('987 654 321');
  });
});

describe('filtrarNombre', () => {
  it('quita dígitos y símbolos, conserva tildes, apóstrofes y guiones', () => {
    expect(filterName("José2 O'Neil-Peña#")).toBe("José O'Neil-Peña");
  });
});
