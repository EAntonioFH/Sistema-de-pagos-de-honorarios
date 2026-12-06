import { describe, it, expect } from 'vitest';
import { cargar } from '../helpers/cargar.js';
const { Dominio: D } = cargar('dominio');

const { E, T } = D;

describe('Máquina de estados (T)', () => {
  describe('aprobarPorJefe', () => {
    it('solo desde ENVIADA', () => {
      expect(T.aprobarPorJefe({ estado: E.ENVIADA })).toEqual({ estado: E.JEFE });
      expect(() => T.aprobarPorJefe({ estado: E.JEFE })).toThrowError(/Transición/);
      expect(() => T.aprobarPorJefe({ estado: E.PAGADA })).toThrowError(/Transición/);
    });
  });

  describe('aprobarPorFinanzas', () => {
    it('solo desde JEFE', () => {
      expect(() => T.aprobarPorFinanzas({ estado: E.ENVIADA, aprobadorJefe: 'x' }, 'y'))
        .toThrowError(/Transición/);
    });
    it('aplica segregación de funciones', () => {
      expect(() => T.aprobarPorFinanzas({ estado: E.JEFE, aprobadorJefe: 'u1' }, 'u1'))
        .toThrowError(/Segregación/);
    });
    it('permite aprobación con distinto usuario', () => {
      expect(T.aprobarPorFinanzas({ estado: E.JEFE, aprobadorJefe: 'u1' }, 'u2'))
        .toEqual({ estado: E.FIN });
    });
  });

  describe('rechazar', () => {
    it('exige motivo no vacío', () => {
      expect(() => T.rechazar({ estado: E.ENVIADA }, '   ')).toThrowError(/motivo/);
    });
    it('rechaza solo desde ENVIADA o JEFE', () => {
      expect(() => T.rechazar({ estado: E.FIN }, 'motivo')).toThrowError(/estado/);
      expect(T.rechazar({ estado: E.ENVIADA }, 'razón'))
        .toEqual({ estado: E.RECHAZADA, motivo: 'razón' });
    });
  });

  describe('registrarPago', () => {
    it('solo desde FIN', () => {
      expect(T.registrarPago({ estado: E.FIN })).toEqual({ estado: E.PAGADA });
      expect(() => T.registrarPago({ estado: E.JEFE })).toThrowError(/Transición/);
    });
  });
});

describe('Dominio formato', () => {
  it('fecha() convierte ISO a dd/mm/aaaa', () => {
    expect(D.fecha('2026-03-01')).toBe('01/03/2026');
    expect(D.fecha('')).toBe('-');
    expect(D.fecha(null)).toBe('-');
  });
  it('periodo() devuelve "Marzo 2026"', () => {
    expect(D.periodo('2026-03')).toBe('Marzo de 2026');
    expect(D.periodo('')).toBe('-');
  });
});
