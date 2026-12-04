/* =====================================================================
 * MÓDULO DE SEGURIDAD (transversal)
 *
 * Versión escolar: funciona, pero está pensada para endurecerse más
 * adelante. Los puntos pendientes están marcados con TODO.
 * ===================================================================== */
const Seguridad = (() => {

	// RBAC: permisos por rol. Lo que no esté listado se NIEGA.
	const PERMISOS = {
		empleado:   ['tramite.crear', 'tramite.ver'],
		jefe:       ['contratacion.crear', 'contratacion.ver', 'monto.ver', 'flujo.nivel1'],
		rh:         ['contratacion.ver', 'contratacion.monto', 'monto.ver'],
		finanzas:   ['flujo.nivel2', 'fiscal.editar', 'pagos.registrar', 'reportes.todo'],
		directivos: ['reportes.todo']
	};

	const MAX_INTENTOS = 3;
	const BLOQUEO_MS = 60000;   // 1 minuto

	let sesion = JSON.parse(sessionStorage.getItem('hon_sesion') || 'null');


	// ----- Criptografía -----

	// TODO: sustituir por Argon2id / bcrypt en el servidor
	async function hash(texto) {
		const buffer = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto));

		return [...new Uint8Array(buffer)]
			.map(byte => byte.toString(16).padStart(2, '0'))
			.join('');
	}

	// TODO: cifrado real (AES-GCM) con la clave guardada fuera de la BD
	function cifrar(texto) {
		return btoa(texto);
	}

	function descifrar(texto) {
		return atob(texto);
	}

	// Muestra solo los últimos 4 caracteres (para pantallas)
	function enmascarar(texto) {
		if (!texto) {
			return '';
		}

		return '*'.repeat(Math.max(0, texto.length - 4)) + texto.slice(-4);
	}


	// ----- Sesión -----

	async function login(correo, password) {
		const correoNormal = correo.trim().toLowerCase();   // "A@x.mx" y "a@x.mx" son la misma cuenta
		const claveBloqueo = 'hon_bloq_' + correoNormal;
		const bloqueo = JSON.parse(localStorage.getItem(claveBloqueo) || '{"n":0,"hasta":0}');

		if (Date.now() < bloqueo.hasta) {
			throw new Error('Cuenta bloqueada temporalmente. Intenta en un minuto.');
		}

		const [usuario] = await Db.listar('usuarios', u => u.correo === correoNormal);
		const credencialesValidas = usuario && usuario.hash === await hash(password);

		if (!credencialesValidas) {

			if(!usuario)
				throw new Error('Correo no encontrado');

			bloqueo.n++;
			const restantes = MAX_INTENTOS - bloqueo.n;

			if (restantes <= 0) {
				bloqueo.hasta = Date.now() + BLOQUEO_MS;
				bloqueo.n = 0;
			}

			localStorage.setItem(claveBloqueo, JSON.stringify(bloqueo));
			throw new Error(restantes <= 0
				? 'Demasiados intentos. Cuenta bloqueada por 1 minuto.'
				: `Contraseña incorrecta. Intentos restantes: ${restantes}`);
		}

		localStorage.removeItem(claveBloqueo);

		sesion = {
			id: usuario.id,
			nombre: usuario.nombre,
			rol: usuario.rol,
			area: usuario.area,
			token: crypto.randomUUID()
		};

		// TODO: sustituir por cookie HttpOnly + token CSRF emitidos por el servidor
		sessionStorage.setItem('hon_sesion', JSON.stringify(sesion));

		return sesion;
	}

	function logout() {
		sesion = null;
		sessionStorage.removeItem('hon_sesion');
	}

	function usuario() {
		return sesion;
	}


	// ----- Autorización -----

	// ¿El usuario actual tiene este permiso?
	function puede(permiso) {
		return !!sesion && (PERMISOS[sesion.rol] || []).includes(permiso);
	}

	// Lanza error 403 si no tiene el permiso
	function exigir(permiso) {
		if (!puede(permiso)) {
			throw new Error('403: no tienes permiso para esta acción');
		}
	}

	// Pertenencia: el empleado solo ve lo suyo, el jefe solo su área
	function pertenece(registro) {
		if (!sesion) {
			return false;
		}
		if (sesion.rol === 'empleado') {
			return registro.empleadoId === sesion.id;
		}
		if (sesion.rol === 'jefe') {
			return registro.area === sesion.area;
		}

		return true;
	}


	// ----- Validaciones de entrada -----

	// Archivo del trámite: PDF/JPG/PNG de máximo 5 MB
	function validarArchivo(archivo) {
		if (!archivo) {
			throw new Error('Adjunta el documento');
		}
		if (archivo.size > 5 * 1024 * 1024) {
			throw new Error('El archivo excede 5 MB');
		}

		const extensionValida = /\.(pdf|jpe?g|png)$/i.test(archivo.name);
		const tipoValido = /(pdf|jpeg|png)/.test(archivo.type);

		if (!extensionValida || !tipoValido) {
			throw new Error('Tipo de archivo no permitido');
		}
	}

	// Escapa HTML para evitar XSS al imprimir datos en pantalla
	function sanitizar(texto) {
		const mapa = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

		return String(texto ?? '').replace(/[&<>"']/g, caracter => mapa[caracter]);
	}


	return {
		hash, cifrar, descifrar, enmascarar,
		login, logout, usuario,
		puede, exigir, pertenece,
		validarArchivo, sanitizar,
		PERMISOS
	};
})();