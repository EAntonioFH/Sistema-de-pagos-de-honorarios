import { describe, it, expect } from 'vitest';
import { cargar } from '../helpers/cargar.js';
const { Seguridad: S } = cargar(['dominio', 'db', 'seguridad']);

describe('Seguridad.sanitizar (anti-XSS)', () => {
  it.each([
    ['<script>', '&lt;script&gt;'],
    ['a & b', 'a &amp; b'],
    ['"hola"', '&quot;hola&quot;'],
    ["'x'", '&#39;x&#39;'],
    [null, ''],
    [undefined, '']
  ])('escapa %p → %p', (entrada, esperado) => {
    expect(S.sanitizar(entrada)).toBe(esperado);
  });
});

describe('Seguridad.validarArchivo', () => {
  const archivo = (name, type, size) => ({ name, type, size });

  it('acepta PDF válido', () => {
    expect(() => S.validarArchivo(archivo('doc.pdf', 'application/pdf', 1024))).not.toThrow();
  });
  it('rechaza archivo nulo', () => {
    expect(() => S.validarArchivo(null)).toThrowError(/Adjunta/);
  });
  it('rechaza tamaño > 5 MB', () => {
    expect(() => S.validarArchivo(archivo('doc.pdf', 'application/pdf', 6 * 1024 * 1024))).toThrowError(/5 MB/);
  });
  it('rechaza extensión no permitida', () => {
    expect(() => S.validarArchivo(archivo('doc.exe', 'application/pdf', 100))).toThrowError(/Tipo/);
  });
  it('rechaza MIME no permitido', () => {
    expect(() => S.validarArchivo(archivo('doc.pdf', 'text/plain', 100))).toThrowError(/Tipo/);
  });
});
