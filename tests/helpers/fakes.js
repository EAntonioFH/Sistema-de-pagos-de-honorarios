export function crearDbFake(inicial = {}) {
  const store = new Map(Object.entries(inicial));
  const leer = c => JSON.parse(JSON.stringify(store.get(c) || []));
  const escribir = (c, d) => store.set(c, d);
  let contador = 0;
  return {
    _store: store,
    async listar(c, f = () => true) { return leer(c).filter(f); },
    async obtener(c, id) { return leer(c).find(r => r.id === id) || null; },
    async insertar(c, o) {
      const d = leer(c);
      const r = { ...o, id: o.id || `id-${++contador}` };
      d.push(r); escribir(c, d); return r;
    },
    async actualizar(c, id, cambios, vEsp) {
      const d = leer(c); const i = d.findIndex(r => r.id === id);
      if (i < 0) throw new Error('No existe');
      if (vEsp !== undefined && d[i].version !== vEsp) throw new Error('Versión');
      d[i] = { ...d[i], ...cambios, version: (d[i].version || 0) + 1 };
      escribir(c, d); return d[i];
    },
    async eliminar(c, id) { escribir(c, leer(c).filter(r => r.id !== id)); },
    acuerdos: {
      async porContratacion(cid) { return leer('acuerdos').find(a => a.contratacionId === cid) || null; },
      async guardar(cid, monto) {
        const d = leer('acuerdos').filter(a => a.contratacionId !== cid);
        d.push({ id: `a-${++contador}`, contratacionId: cid, monto });
        escribir('acuerdos', d);
      }
    },
    async siguiente(n) {
      const k = `_ctr_${n}`;
      const v = (store.get(k) || 0) + 1;
      store.set(k, v); return v;
    }
  };
}

export function crearSeguridadFake(usuario) {
  return {
    usuario: () => usuario,
    exigir: () => {},
    puede: () => true,
    pertenece: () => true,
    hash: async (t) => `h:${t}`,
    cifrar: (t) => `enc:${t}`,
    descifrar: (t) => t.replace(/^enc:/, ''),
    enmascarar: (t) => '*'.repeat(Math.max(0, t.length - 4)) + t.slice(-4)
  };
}
