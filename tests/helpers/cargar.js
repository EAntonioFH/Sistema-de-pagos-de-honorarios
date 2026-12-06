// Carga los scripts "clásicos" de js/ (los que usan const Dominio = ..., globales, etc.)
// sin modificarlos y sin necesitar `export`.
//   cargar('dominio')                          -> { Dominio }
//   cargar(['dominio','seguridad'], { Db })    -> { Dominio, Seguridad } (Db inyectado)
// Cada llamada evalúa los archivos desde cero (estado limpio).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const NOMBRES = ['Dominio', 'Seguridad', 'Db', 'Servicios', 'Seed'];

export function cargar(archivos, inyectados = {}) {
  const src = [].concat(archivos)
    .map(a => readFileSync(resolve(process.cwd(), 'js', `${a}.js`), 'utf8'))
    .join('\n;\n');
  const params = Object.keys(inyectados);
  const ret = NOMBRES.map(n => `${n}: typeof ${n} !== 'undefined' ? ${n} : undefined`).join(', ');
  const fn = new Function(...params, `${src}\n;return { ${ret} };`);
  return fn(...params.map(p => inyectados[p]));
}
