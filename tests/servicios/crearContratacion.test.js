import { describe, it, expect, beforeEach } from 'vitest';
import { cargar } from '../helpers/cargar.js';
import { crearDbFake, crearSeguridadFake } from '../helpers/fakes.js';

let DbFake, Servicios, D;

beforeEach(() => {
  DbFake = crearDbFake();
  D = cargar('dominio').Dominio;
  cargarServicios(crearSeguridadFake({ id: 'jefe1', rol: 'jefe', area: 'Sistemas', nombre: 'Jorge' }));
});

function cargarServicios(seguridadFake) {
  Servicios = cargar('servicios', { Db: DbFake, Seguridad: seguridadFake, Dominio: D }).Servicios;
}

function sembrarUsuarios() {
  DbFake._store.set('usuarios', [
    { id: 'emp1', nombre: 'Ana', rol: 'empleado', area: 'Sistemas' },
    { id: 'emp2', nombre: 'Luis', rol: 'empleado', area: 'Finanzas' }
  ]);
}

describe('Servicios.crearContratacion', () => {
  it('rechaza empleado de otra área', async () => {
    sembrarUsuarios();
    await expect(Servicios.crearContratacion({
      empleadoId: 'emp2', proyecto: 'X', inicio: '2026-01-01',
      fin: '2026-02-01', justificacion: 'Y'
    })).rejects.toThrowError(/no pertenece/);
  });

  it('crea contratación PENDIENTE y audita', async () => {
    sembrarUsuarios();
    await Servicios.crearContratacion({
      empleadoId: 'emp1', empleado: 'Ana', proyecto: 'X',
      inicio: '2026-01-01', fin: '2026-02-01', justificacion: 'Y'
    });
    const contrats = await DbFake.listar('contrataciones');
    expect(contrats).toHaveLength(1);
    expect(contrats[0].estado).toBe(D.EC.PENDIENTE);
    expect(contrats[0].area).toBe('Sistemas');

    const bitacora = await DbFake.listar('bitacora');
    expect(bitacora[0].accion).toMatch(/contratación/i);
  });

  it('rechaza traslape con contratación activa', async () => {
    sembrarUsuarios();
    DbFake._store.set('contrataciones', [{
      id: 'c1', empleadoId: 'emp1', area: 'Sistemas',
      inicio: '2026-01-15', fin: '2026-03-01', estado: D.EC.VALIDADA
    }]);
    await expect(Servicios.crearContratacion({
      empleadoId: 'emp1', proyecto: 'X', inicio: '2026-02-01',
      fin: '2026-04-01', justificacion: 'Y'
    })).rejects.toThrowError(/fechas/);
  });
});
