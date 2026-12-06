import { describe, it, expect } from 'vitest';
import { cargar } from '../helpers/cargar.js';
const { Dominio: D } = cargar('dominio');

const HOY = '2026-12-05';

function expediente(over = {}) {
  return {
    periodo: '2026-12',
    rfc: 'XAXX010101000',
    metodo: 'Cheque',
    clabe: '',
    fechaDomicilio: '2026-11-01',
    ...over
  };
}

describe('Dominio.validarExpediente', () => {
  it('acepta un expediente válido', () => {
    expect(() => D.validarExpediente(expediente(), HOY)).not.toThrow();
  });

  it('rechaza periodo futuro', () => {
    expect(() => D.validarExpediente(expediente({ periodo: '2027-01' }), HOY)).toThrowError(/futuro/);
  });

  it('rechaza RFC con formato inválido', () => {
    expect(() => D.validarExpediente(expediente({ rfc: '123' }), HOY)).toThrowError(/RFC/);
  });

  it('rechaza CLABE inválida con SPEI', () => {
    expect(() => D.validarExpediente(expediente({ metodo: 'SPEI', clabe: '123' }), HOY)).toThrowError(/CLABE/);
  });

  it('acepta CLABE de 18 dígitos con SPEI', () => {
    expect(() => D.validarExpediente(
      expediente({ metodo: 'SPEI', clabe: '012345678901234567' }), HOY
    )).not.toThrow();
  });

  it('rechaza comprobante de domicilio con más de 3 meses', () => {
    expect(() => D.validarExpediente(expediente({ fechaDomicilio: '2026-08-01' }), HOY)).toThrowError(/3 meses/);
  });

  it('rechaza comprobante con fecha futura', () => {
    expect(() => D.validarExpediente(expediente({ fechaDomicilio: '2026-12-31' }), HOY)).toThrowError(/futura/);
  });

  it('lanza ErrorCampo con el campo correcto', () => {
    let error;
    try { D.validarExpediente(expediente({ rfc: '' }), HOY); } catch (e) { error = e; }
    expect(error).toBeInstanceOf(D.ErrorCampo);
    expect(error.campo).toBe('rfc');
  });
});
