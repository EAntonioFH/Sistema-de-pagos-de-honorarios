/* =====================================================================
 * DOMINIO: reglas de negocio puras (sin DOM y sin almacenamiento)
 * ===================================================================== */
const Dominio = (() => {

	// Estados de una solicitud de pago
	const E = {
		ENVIADA: 'Enviada',
		JEFE: 'Aprobada por Jefe',
		FIN: 'Aprobada por Finanzas',
		PAGADA: 'Pagada',
		RECHAZADA: 'Rechazada'
	};

	// Estados de una contratación
	const EC = {
		PENDIENTE: 'Pendiente de monto',
		VALIDADA: 'Validada',
		RECHAZADA: 'Rechazada'
	};

	// Nombres amigables de los roles
	const ROLES = {
		empleado: 'Empleado',
		jefe: 'Jefe de área',
		rh: 'Recursos Humanos',
		finanzas: 'Finanzas',
		directivos: 'Directivos'
	};

	// Tasas por defecto (en porcentaje)
	const TASAS_INICIALES = { isr: 10, iva: 16, ivaRetenido: 10.6667 };


	// ----- Errores asociados a un campo del formulario -----
	// "campo" es el atributo name del input que debe marcarse en rojo.
	class ErrorCampo extends Error {
		constructor(mensaje, campo) {
			super(mensaje);
			this.campo = campo;
		}
	}

	function fallo(mensaje, campo) {
		throw new ErrorCampo(mensaje, campo);
	}


	// ----- Formato -----

	// Redondea a 2 decimales. TODO: usar DECIMAL en la BD, nunca float
	function dinero(numero) {
		return Math.round((numero + Number.EPSILON) * 100) / 100;
	}

	function mxn(numero) {
		return new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(numero);
	}

	// "2026-03-01" -> "01/03/2026"
	function fecha(iso) {
		return iso ? iso.slice(0, 10).split('-').reverse().join('/') : '-';
	}

	// "2026-03" -> "Marzo 2026"
	function periodo(texto) {
		if (!texto) {
			return '-';
		}

		const nombre = new Date(texto + '-01T12:00:00')
			.toLocaleDateString('es-MX', { month: 'long', year: 'numeric' });

		return nombre.charAt(0).toUpperCase() + nombre.slice(1);
	}

	const hoyISO = () => new Date().toISOString().slice(0, 10);


	// ----- Validaciones -----

	// "existentes": contrataciones activas del mismo empleado (para detectar traslapes)
	function validarContratacion(c, existentes = []) {
		if (!c.empleadoId) {
			fallo('Selecciona un empleado', 'empleado');
		}
		if (!c.proyecto?.trim()) {
			fallo('El proyecto es obligatorio', 'proyecto');
		}
		if (!c.inicio) {
			fallo('Indica la fecha de inicio', 'inicio');
		}
		if (!c.fin || c.fin < c.inicio) {
			fallo('La fecha de fin debe ser igual o posterior al inicio', 'fin');
		}
		if (!c.justificacion?.trim()) {
			fallo('La justificación es obligatoria', 'justificacion');
		}

		const traslapa = existentes.some(e => c.inicio <= e.fin && c.fin >= e.inicio);
		if (traslapa) {
			fallo('Ya existe una contratación de este empleado en esas fechas', 'inicio');
		}
	}

	function validarMonto(monto) {
		if (!(monto > 0)) {
			fallo('El monto debe ser mayor a 0 MXN', 'monto');
		}
	}

	function validarMotivo(motivo) {
		if (!motivo?.trim()) {
			throw new Error('El rechazo exige un motivo');
		}
	}

	// Recibe los valores crudos (texto) del formulario y devuelve números
	function validarTasas(crudas) {
		const tasas = {};

		for (const [clave, valor] of Object.entries(crudas)) {
			if (String(valor).trim() === '') {
				fallo('Campo obligatorio', clave);
			}

			const numero = Number(valor);

			if (Number.isNaN(numero) || numero < 0 || numero > 100) {
				fallo('Debe ser un número entre 0 y 100', clave);
			}

			tasas[clave] = numero;
		}

		return tasas;
	}

	function validarExpediente(x, hoy = hoyISO()) {
		if (!x.periodo) {
			fallo('Selecciona el periodo', 'periodo');
		}
		if (x.periodo > hoy.slice(0, 7)) {
			fallo('El periodo no puede ser futuro', 'periodo');
		}
		if (!x.rfc?.trim()) {
			fallo('El RFC es obligatorio', 'rfc');
		}
		if (!/^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}$/i.test(x.rfc.trim())) {
			fallo('RFC con formato inválido', 'rfc');
		}
		if (x.metodo === 'SPEI' && !/^\d{18}$/.test(x.clabe || '')) {
			fallo('La CLABE debe tener 18 dígitos', 'clabe');
		}
		if (!x.fechaDomicilio) {
			fallo('Indica la fecha del comprobante', 'domicilio');
		}
		if (x.fechaDomicilio > hoy) {
			fallo('La fecha del comprobante no puede ser futura', 'domicilio');
		}

		// El comprobante de domicilio no puede tener más de 3 meses
		const limite = new Date(hoy + 'T12:00:00');
		limite.setMonth(limite.getMonth() - 3);

		if (new Date(x.fechaDomicilio + 'T12:00:00') < limite) {
			fallo('El comprobante de domicilio tiene más de 3 meses', 'domicilio');
		}
	}


	// ----- Cálculo fiscal -----

	function calcular(bruto, tasas) {
		const iva = dinero(bruto * tasas.iva / 100);
		const isr = dinero(bruto * tasas.isr / 100);
		const ivaRet = dinero(bruto * tasas.ivaRetenido / 100);

		return {
			bruto: bruto,
			iva: iva,
			isr: isr,
			ivaRet: ivaRet,
			neto: dinero(bruto + iva - isr - ivaRet),
			tasasUsadas: { ...tasas }   // se guarda qué tasas se usaron
		};
	}


	// ----- Máquina de estados -----
	// Única vía para cambiar el estado de una solicitud.

	function exigirEstado(solicitud, esperado) {
		if (solicitud.estado !== esperado) {
			throw new Error(`Transición inválida: la solicitud está "${solicitud.estado}"`);
		}
	}

	const T = {

		aprobarPorJefe(solicitud) {
			exigirEstado(solicitud, E.ENVIADA);
			return { estado: E.JEFE };
		},

		aprobarPorFinanzas(solicitud, usuarioId) {
			exigirEstado(solicitud, E.JEFE);

			// Segregación de funciones: solo aplica si un usuario llegara a tener ambos roles
			if (solicitud.aprobadorJefe === usuarioId) {
				throw new Error('Segregación de funciones: no puedes aprobar ambos niveles');
			}

			return { estado: E.FIN };
		},

		rechazar(solicitud, motivo) {
			if (![E.ENVIADA, E.JEFE].includes(solicitud.estado)) {
				throw new Error('No se puede rechazar en este estado');
			}

			validarMotivo(motivo);
			return { estado: E.RECHAZADA, motivo: motivo.trim() };
		},

		registrarPago(solicitud) {
			exigirEstado(solicitud, E.FIN);
			return { estado: E.PAGADA };
		}
	};


	// ----- Autopruebas (se ven en la consola del navegador) -----
	(function autoprueba() {
		const tasas = { isr: 10, iva: 16, ivaRetenido: 10.6667 };
		const lanza = fn => { try { fn(); return false; } catch (e) { return true; } };

		console.assert(calcular(1000, tasas).neto === 953.33, 'calcular: neto esperado 953.33');
		console.assert(lanza(() => validarTasas({ isr: '' })), 'validarTasas: vacío debe fallar');
		console.assert(lanza(() => validarTasas({ isr: '500' })), 'validarTasas: 500 debe fallar');
		console.assert(lanza(() => T.aprobarPorFinanzas({ estado: E.ENVIADA }, 'x')), 'estados: no se salta el nivel 1');
		console.assert(lanza(() => T.rechazar({ estado: E.ENVIADA }, '  ')), 'estados: rechazo exige motivo');
		console.assert(lanza(() => validarExpediente({ periodo: '2999-01', rfc: 'AAAA010101AAA', metodo: 'Cheque', fechaDomicilio: hoyISO() })), 'expediente: periodo futuro debe fallar');
	})();


	return {
		E, EC, ROLES, T, TASAS_INICIALES, ErrorCampo,
		validarContratacion, validarMonto, validarMotivo, validarTasas, validarExpediente,
		calcular, mxn, dinero, fecha, periodo, hoyISO
	};
})();