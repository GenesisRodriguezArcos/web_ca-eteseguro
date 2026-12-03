/** Respuesta directa o envuelta en `{ data }` (recursos, e incidentes desde la 2.94). */
export type Envelope<T> = T | { data: T };

export function unwrapData<T>(response: Envelope<T>): T {
  return response && typeof response === 'object' && 'data' in response
    ? response.data
    : (response as T);
}
