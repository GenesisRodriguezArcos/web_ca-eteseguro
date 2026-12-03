/** Teléfono de contacto: celular peruano 9XX XXX XXX (opcional prefijo +51). */
export function sanitizePhoneInput(value: string): string {
  return (value ?? '').replace(/[^\d+\s()-]/g, '').slice(0, 20);
}

export function extractPhoneDigits(value: string): string {
  return (value ?? '').replace(/\D/g, '');
}

/** Formatea celular 9XX XXX XXX mientras se escribe. */
export function formatTypedPhone(value: string): string {
  const digits = extractPhoneDigits(value);
  if (!digits) return '';

  let local = digits;
  if (local.startsWith('51') && local.length > 9) {
    local = local.slice(2);
  }

  if (!local.startsWith('9')) {
    return local.slice(0, 9);
  }

  if (local.length <= 3) return local;
  if (local.length <= 6) return `${local.slice(0, 3)} ${local.slice(3)}`;
  return `${local.slice(0, 3)} ${local.slice(3, 6)} ${local.slice(6, 9)}`;
}

export function validatePhonePeru(value: string): string {
  const clean = (value ?? '').trim();
  if (!clean) return '';

  const digits = extractPhoneDigits(clean);
  if (!digits) {
    return 'Ingrese solo números. Ejemplo: 987 654 321';
  }

  // Celular peruano: exactamente 9 dígitos y empieza con 9 (se acepta el prefijo +51).
  const local = digits.length === 11 && digits.startsWith('51') ? digits.slice(2) : digits;
  if (/\D/.test(clean.replace(/[\s+]/g, ''))) return 'Ingrese solo números. Ejemplo: 987 654 321';
  if (!local.startsWith('9')) return 'El celular debe empezar con 9 (ej. 987 654 321).';
  if (local.length !== 9) return 'El celular debe tener exactamente 9 dígitos.';
  return '';
}
