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

function prepararSolicitud(estado, extra = {}) {
  DbFake._store.set('reglas', [{ id: 'vigente', isr: 10, iva: 16, ivaRetenido: 10.6667 }]);
  DbFake._store.set('solicitudes', [{
    id: 's1', empleadoId: 'emp1', empleado: 'Ana', area: 'Sistemas',
    contratacionId: 'c1', periodo: '2026-12', estado, version: 1, ...extra
  }]);
  DbFake._store.set('acuerdos', [{ id: 'a1', contratacionId: 'c1', monto: 1000 }]);
}

describe('Servicios.decidir (nivel 1 — Jefe)', () => {
  it('aprueba y calcula el desglose fiscal', async () => {
    prepararSolicitud(D.E.ENVIADA);
    await Servicios.decidir('s1', 1);
    const [s] = await DbFake.listar('solicitudes');
    expect(s.estado).toBe(D.E.JEFE);
    expect(s.calculo.neto).toBe(953.33);
    expect(s.aprobadorJefe).toBe('jefe1');
  });

  it('falla si RR.HH. no registró monto', async () => {
    prepararSolicitud(D.E.ENVIADA);
    DbFake._store.set('acuerdos', []);
    await expect(Servicios.decidir('s1', 1)).rejects.toThrowError(/monto/);
  });

  it('rechaza con motivo', async () => {
    prepararSolicitud(D.E.ENVIADA);
    await Servicios.decidir('s1', 1, 'no procede');
    const [s] = await DbFake.listar('solicitudes');
    expect(s.estado).toBe(D.E.RECHAZADA);
    expect(s.motivo).toBe('no procede');
    expect(s.rechazadoPor).toBe('Jorge');
  });
});

describe('Servicios.decidir (nivel 2 — Finanzas)', () => {
  it('genera folio y hash al aprobar', async () => {
    cargarServicios(crearSeguridadFake({ id: 'fin1', rol: 'finanzas', area: 'Finanzas', nombre: 'Fer' }));
    prepararSolicitud(D.E.JEFE, { aprobadorJefe: 'jefe1', calculo: { neto: 953.33 } });
    await Servicios.decidir('s1', 2);
    const [s] = await DbFake.listar('solicitudes');
    expect(s.estado).toBe(D.E.FIN);
    expect(s.folio).toMatch(/^HON-\d{5}$/);
    expect(s.hash).toBeTruthy();
    expect(s.aprobadorFin).toBe('fin1');
  });
});
