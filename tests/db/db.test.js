import { describe, it, expect, beforeEach } from 'vitest';
import { cargar } from '../helpers/cargar.js';

let Db;
beforeEach(() => { localStorage.clear(); ({ Db } = cargar('db')); });


describe('Db.acuerdos (repositorio confidencial)', () => {
  it('guarda y recupera un monto por contratación', async () => {
    await Db.acuerdos.guardar('c1', 1500);
    expect((await Db.acuerdos.porContratacion('c1')).monto).toBe(1500);
  });
  it('sobrescribe el monto si ya existía', async () => {
    await Db.acuerdos.guardar('c1', 1500);
    await Db.acuerdos.guardar('c1', 2000);
    expect((await Db.acuerdos.porContratacion('c1')).monto).toBe(2000);
  });
  it('devuelve null si no existe', async () => {
    expect(await Db.acuerdos.porContratacion('nope')).toBeNull();
  });
});

describe('Db.siguiente (contador)', () => {
  it('incrementa por nombre, de forma independiente', async () => {
    expect(await Db.siguiente('a')).toBe(1);
    expect(await Db.siguiente('b')).toBe(1);
    expect(await Db.siguiente('a')).toBe(2);
  });
});

describe('Db.actualizar (bloqueo optimista)', () => {
  it.skip('rechaza si la versión no coincide', async () => {
    const r = await Db.insertar('x', { nombre: 'A' });
    await Db.actualizar('x', r.id, { nombre: 'B' }, r.version);
    await expect(Db.actualizar('x', r.id, { nombre: 'C' }, r.version))
      .rejects.toThrowError(/Otro usuario/);
  });
  it('incrementa versión en cada actualización', async () => {
    const r = await Db.insertar('x', { nombre: 'A' });
    const u = await Db.actualizar('x', r.id, { nombre: 'B' });
    expect(u.version).toBe((r.version ?? 0) + 1);
  });
});

describe('Db colecciones append-only', () => {
  it('no permite actualizar bitacora', async () => {
    const r = await Db.insertar('bitacora', { accion: 'x' });
    await expect(Db.actualizar('bitacora', r.id, { accion: 'y' })).rejects.toThrowError(/append-only/);
  });
  it('no permite eliminar bitacora', async () => {
    const r = await Db.insertar('bitacora', { accion: 'x' });
    await expect(Db.eliminar('bitacora', r.id)).rejects.toThrowError(/append-only/);
  });
});
