import { describe, it, expect } from 'vitest';

// ui.js usa funciones globales (no es módulo ES), así que estos tests están
// omitidos hasta que muevas etiqueta/progreso a un ui-utils.js con `export`.
// Cuando lo hagas: cambia describe.skip por describe e importa las funciones.
describe.skip('ui utilidades puras (pendiente de extraer a ui-utils.js)', () => {
  it('etiqueta() devuelve un span con clase según estado', () => {
    expect(true).toBe(true);
  });
  it('progreso() marca pasos completados', () => {
    expect(true).toBe(true);
  });
});
