import { describe, it, expect } from 'vitest';
import { cargar } from '../helpers/cargar.js';
const { Dominio: D } = cargar('dominio');

describe('Dominio.calcular', () => {
  const tasas = { isr: 10, iva: 16, ivaRetenido: 10.6667 };

  it('calcula el neto con las tasas por defecto', () => {
    const r = D.calcular(1000, tasas);
    expect(r.bruto).toBe(1000);
    expect(r.iva).toBe(160);
    expect(r.isr).toBe(100);
    expect(r.ivaRet).toBe(106.67);
    expect(r.neto).toBe(953.33);
  });

  it('redondea a 2 decimales', () => {
    const r = D.calcular(333.33, tasas);
    expect(r.neto).toBeCloseTo(317.77, 2);
  });

  it('devuelve una copia de las tasas usadas', () => {
    const r = D.calcular(1000, tasas);
    expect(r.tasasUsadas).toEqual(tasas);
    expect(r.tasasUsadas).not.toBe(tasas);
  });

  it.each([
    [0, 0, 0, 0],
    [100, 10, 16, 10.67],
    [2000, 200, 320, 213.33]
  ])('bruto %d → isr %d, iva %d, ivaRet %d', (bruto, isr, iva, ivaRet) => {
    const r = D.calcular(bruto, tasas);
    expect(r.isr).toBe(isr);
    expect(r.iva).toBe(iva);
    expect(r.ivaRet).toBe(ivaRet);
  });
});

describe('Dominio.dinero', () => {
  it('redondea a 2 decimales con epsilon', () => {
    expect(D.dinero(0.1 + 0.2)).toBe(0.3);
    expect(D.dinero(1.005)).toBe(1.01);
    expect(D.dinero(2.675)).toBe(2.68);
  });
});
