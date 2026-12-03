/* =====================================================================
 * CAPA DE DATOS (puerto de persistencia)
 *
 * Hoy usa localStorage para poder probar el sistema. Para conectar la
 * base de datos real, reemplaza SOLO el cuerpo de estas funciones por
 * llamadas fetch('/api/...'). El resto del sistema no sabe dónde se
 * guardan los datos.
 * ===================================================================== */
const Db = (() => {

	const PREFIJO = 'hon_';
	const SOLO_INSERTAR = ['bitacora'];   // colección append-only (no se edita ni se borra)

	// ----- Helpers privados -----
	function leer(coleccion) {
		try {
			return JSON.parse(localStorage.getItem(PREFIJO + coleccion) || '[]');
		} catch (error) {
			throw new Error('Los datos guardados en el navegador están dañados (' + coleccion + ')');
		}
	}

	function guardar(coleccion, datos) {
		try {
			localStorage.setItem(PREFIJO + coleccion, JSON.stringify(datos));
		} catch (error) {
			throw new Error('No se pudo guardar: el almacenamiento está lleno o no disponible');
		}
	}

	// ----- API pública -----
	return {

		// Devuelve los registros de una colección (con filtro opcional)
		async listar(coleccion, filtro = () => true) {
			return leer(coleccion).filter(filtro);
		},

		// Devuelve un registro por id (o null)
		async obtener(coleccion, id) {
			return leer(coleccion).find(registro => registro.id === id) || null;
		},

		// Inserta un registro nuevo y le asigna un id si no trae uno
		async insertar(coleccion, objeto) {
			const datos = leer(coleccion);
			const registro = { ...objeto, id: objeto.id || crypto.randomUUID() };   // copia: no modifica el original

			datos.push(registro);
			guardar(coleccion, datos);

			return registro;
		},

		// Actualiza un registro. Si se pasa "versionEsperada" aplica
		// bloqueo optimista (evita que dos usuarios se pisen).
		async actualizar(coleccion, id, cambios, versionEsperada) {
			if (SOLO_INSERTAR.includes(coleccion)) {
				throw new Error('Colección append-only');
			}

			const datos = leer(coleccion);
			const indice = datos.findIndex(registro => registro.id === id);

			if (indice < 0) {
				throw new Error('No existe el registro');
			}

			if (versionEsperada !== undefined && datos[indice].version !== versionEsperada) {
				throw new Error('Otro usuario modificó este registro. Se actualizó la pantalla; revisa e intenta de nuevo.');
			}

			datos[indice] = {
				...datos[indice],
				...cambios,
				version: (datos[indice].version || 0) + 1
			};

			guardar(coleccion, datos);
			return datos[indice];
		},

		// Elimina un registro por id
		async eliminar(coleccion, id) {
			if (SOLO_INSERTAR.includes(coleccion)) {
				throw new Error('Colección append-only');
			}

			guardar(coleccion, leer(coleccion).filter(registro => registro.id !== id));
		},

		// Repositorio aislado de montos confidenciales:
		// es el ÚNICO punto del sistema que lee o escribe montos.
		acuerdos: {

			async porContratacion(contratacionId) {
				return leer('acuerdos').find(a => a.contratacionId === contratacionId) || null;
			},

			async guardar(contratacionId, monto) {
				const datos = leer('acuerdos').filter(a => a.contratacionId !== contratacionId);

				datos.push({
					id: crypto.randomUUID(),
					contratacionId: contratacionId,
					monto: monto
				});

				guardar('acuerdos', datos);
			}
		},

		// Contador independiente (p. ej. folios): nunca repite números aunque se borren registros
		async siguiente(nombre) {
			const clave = PREFIJO + 'contador_' + nombre;
			const numero = Number(localStorage.getItem(clave) || 0) + 1;

			localStorage.setItem(clave, String(numero));
			return numero;
		},

		// true si aún no se han sembrado datos de demostración
		vacia() {
			return localStorage.getItem(PREFIJO + 'usuarios') === null;
		}
	};
})();