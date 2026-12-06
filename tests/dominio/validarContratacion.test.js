import { describe, it, expect } from 'vitest';
import { cargar } from '../helpers/cargar.js';
const { Dominio: D } = cargar('dominio');

function contratacion(over = {}) {
  return {
    empleadoId: 'u1',
    proyecto: 'Proyecto X',
    inicio: '2026-01-01',
    fin: '2026-03-01',
    justificacion: 'Necesario',
    ...over
  };
}

describe('Dominio.validarContratacion', () => {
  it('acepta una contratación válida', () => {
    expect(() => D.validarContratacion(contratacion())).not.toThrow();
  });

  it.each([
    ['empleado', { empleadoId: '' }],
    ['proyecto', { proyecto: '  ' }],
    ['inicio', { inicio: '' }],
    ['fin', { fin: '2025-12-01' }],
    ['justificacion', { justificacion: '' }]
  ])('rechaza por campo "%s"', (campo, override) => {
    let error;
    try { D.validarContratacion(contratacion(override)); } catch (e) { error = e; }
    expect(error).toBeInstanceOf(D.ErrorCampo);
    expect(error.campo).toBe(campo);
  });

  it('detecta traslape de fechas del mismo empleado', () => {
    const existentes = [{ inicio: '2026-02-01', fin: '2026-04-01' }];
    expect(() => D.validarContratacion(contratacion(), existentes))
      .toThrowError(/traslape|Ya existe/);
  });

  it('permite contrataciones contiguas sin traslape', () => {
    const existentes = [{ inicio: '2026-04-01', fin: '2026-06-01' }];
    expect(() => D.validarContratacion(contratacion(), existentes)).not.toThrow();
  });
});
