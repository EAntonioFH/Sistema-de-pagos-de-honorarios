import { describe, it, expect } from 'vitest';
import { cargar } from '../helpers/cargar.js';
const { Seguridad: S } = cargar(['dominio', 'db', 'seguridad']);

describe('Seguridad.hash', () => {
  it('produce 64 caracteres hexadecimales (SHA-256)', async () => {
    expect(await S.hash('Demo1234')).toMatch(/^[0-9a-f]{64}$/);
  });
  it('es determinista', async () => {
    expect(await S.hash('abc')).toBe(await S.hash('abc'));
  });
  it('distingue mayúsculas', async () => {
    expect(await S.hash('abc')).not.toBe(await S.hash('ABC'));
  });
});

describe('Seguridad.cifrar/descifrar', () => {
  it('round-trip', () => {
    const texto = 'XAXX010101000';
    expect(S.descifrar(S.cifrar(texto))).toBe(texto);
  });
});

describe('Seguridad.enmascarar', () => {
  it('muestra solo los últimos 4 caracteres', () => {
    expect(S.enmascarar('012345678901234567')).toBe('**************4567');
    expect(S.enmascarar('')).toBe('');
  });
});
