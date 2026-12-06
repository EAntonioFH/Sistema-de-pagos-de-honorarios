import { describe, it, expect, beforeEach } from 'vitest';
import { cargar } from '../helpers/cargar.js';

let usuariosFake = [];
const DbFake = {
  listar: async (col, filtro = () => true) => usuariosFake.filter(filtro),
  insertar: async (c, o) => o,
  actualizar: async () => ({})
};
const { Seguridad: S } = cargar(['dominio', 'seguridad'], { Db: DbFake });

async function crearUsuario(correo, password, rol = 'empleado') {
  const hash = await S.hash(password);
  return { id: 'u1', nombre: 'Test', correo, hash, rol, area: 'Sistemas' };
}

describe('Seguridad.login', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    usuariosFake = [];
  });

  it('login correcto devuelve sesión con token', async () => {
    usuariosFake = [await crearUsuario('a@x.mx', 'Demo1234')];
    const s = await S.login('a@x.mx', 'Demo1234');
    expect(s).toHaveProperty('token');
    expect(s.rol).toBe('empleado');
  });

  it('normaliza correo a minúsculas', async () => {
    usuariosFake = [await crearUsuario('a@x.mx', 'Demo1234')];
    await expect(S.login('A@X.MX', 'Demo1234')).resolves.toBeTruthy();
  });

  it('rechaza contraseña incorrecta y cuenta intentos', async () => {
    usuariosFake = [await crearUsuario('a@x.mx', 'Demo1234')];
    await expect(S.login('a@x.mx', 'mala')).rejects.toThrowError(/restantes: 2/);
  });

  it('bloquea tras 3 intentos fallidos', async () => {
    usuariosFake = [await crearUsuario('a@x.mx', 'Demo1234')];
    for (let i = 0; i < 2; i++) {
      await expect(S.login('a@x.mx', 'mala')).rejects.toThrow();
    }
    await expect(S.login('a@x.mx', 'mala')).rejects.toThrowError(/bloqueada/);
  });

  it('lanza error si el correo no existe', async () => {
    await expect(S.login('no@x.mx', 'x')).rejects.toThrowError(/no encontrado/);
  });
});
