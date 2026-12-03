/**
 * Escribe el valor ya filtrado en el input. Si el filtro deja el modelo igual (p. ej. se tecleó una letra
 * en el DNI), Angular no repinta y la letra quedaría visible: por eso se corrige el elemento a mano.
 */
export function syncInput(el: HTMLInputElement | null | undefined, value: string): void {
  if (el && el.value !== value) el.value = value;
}

/** Nombres y apellidos: sin dígitos ni símbolos (letras, espacios, apóstrofe, punto y guion). */
export function filterName(value: string): string {
  return (value ?? '').replace(/[^\p{L}\s'.-]/gu, '');
}
