# Tests de Hermes (Vitest)

Copia package.json, vitest.config.js y tests/ a la raíz del proyecto.
`npm install` y `npm test`.

Los tests NO necesitan que modifiques js/: tests/helpers/cargar.js evalúa
los scripts clásicos (dominio.js, seguridad.js, db.js, servicios.js) y
devuelve sus objetos (Dominio, Seguridad, Db, Servicios).
