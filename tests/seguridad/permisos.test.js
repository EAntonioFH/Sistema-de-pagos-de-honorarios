import { describe, it, expect, beforeEach } from 'vitest';
import { cargar } from '../helpers/cargar.js';

// Fuerza una sesión y reimporta el módulo para que la lea.
async function conSesion(rol, area = 'Sistemas', id = 'u1') {
  sessionStorage.setItem('hon_sesion', JSON.stringify({ id, nombre: 'X', rol, area }));
  return cargar(['dominio', 'db', 'seguridad']).Seguridad;
}

describe('Seguridad.puede / exigir (RBAC)', () => {
  beforeEach(() => sessionStorage.clear());

  it.each([
    ['empleado', 'tramite.crear', true],
    ['empleado', 'tramite.ver', true],
    ['empleado', 'flujo.nivel1', false],
    ['jefe', 'contratacion.crear', true],
    ['jefe', 'monto.ver', true],
    ['jefe', 'flujo.nivel2', false],
    ['rh', 'contratacion.monto', true],
    ['finanzas', 'pagos.registrar', true],
    ['finanzas', 'flujo.nivel2', true],
    ['directivos', 'reportes.todo', true],
    ['directivos', 'pagos.registrar', false]
  ])('rol %s: %s → %s', async (rol, permiso, esperado) => {
    const Seg = await conSesion(rol);
    expect(Seg.puede(permiso)).toBe(esperado);
  });

  it('exigir lanza 403 si no tiene permiso', async () => {
    const Seg = await conSesion('empleado');
    expect(() => Seg.exigir('flujo.nivel1')).toThrowError(/403/);
  });

  it('puede() es false sin sesión', async () => {
    const { Seguridad } = cargar(['dominio', 'db', 'seguridad']);
    expect(Seguridad.puede('tramite.ver')).toBe(false);
  });
});

describe('Seguridad.pertenece', () => {
  beforeEach(() => sessionStorage.clear());

  it('empleado solo ve lo suyo', async () => {
    const Seg = await conSesion('empleado', 'Sistemas', 'u1');
    expect(Seg.pertenece({ empleadoId: 'u1' })).toBe(true);
    expect(Seg.pertenece({ empleadoId: 'u2' })).toBe(false);
  });

  it('jefe ve su área', async () => {
    const Seg = await conSesion('jefe', 'Sistemas', 'u2');
    expect(Seg.pertenece({ area: 'Sistemas' })).toBe(true);
    expect(Seg.pertenece({ area: 'Finanzas' })).toBe(false);
  });

  it('finanzas ve todo', async () => {
    const Seg = await conSesion('finanzas', 'Finanzas', 'u3');
    expect(Seg.pertenece({ area: 'Sistemas', empleadoId: 'x' })).toBe(true);
  });
});
