/* =====================================================================
 * SERVICIOS (casos de uso). No tocan el DOM.
 * Define los alias S (Seguridad) y D (Dominio) que también usan
 * seed.js y ui.js, por eso este archivo se carga antes que ellos.
 * ===================================================================== */

const S = Seguridad;
const D = Dominio;

const Servicios = {

	// Registra un evento en la bitácora (append-only)
	async auditar(accion, previo, nuevo, detalle) {
		await Db.insertar('bitacora', {
			fecha: new Date().toISOString(),
			usuario: S.usuario().nombre,
			accion: accion,
			detalle: detalle || '-',
			previo: previo || '-',
			nuevo: nuevo || '-'
		});
	},

	// Tasas fiscales vigentes (o las iniciales si aún no existen)
	async tasas() {
		return (await Db.obtener('reglas', 'vigente')) || D.TASAS_INICIALES;
	},

	// Jefe: solicita una contratación para un empleado de su área
	async crearContratacion(datos) {
		S.exigir('contratacion.crear');

		const empleado = await Db.obtener('usuarios', datos.empleadoId);
		if (!empleado || empleado.area !== S.usuario().area) {
			throw new D.ErrorCampo('El empleado no pertenece a tu área', 'empleado');
		}

		const activas = await Db.listar('contrataciones', c =>
			c.empleadoId === datos.empleadoId && c.estado !== D.EC.RECHAZADA
		);
		D.validarContratacion(datos, activas);

		const contratacion = await Db.insertar('contrataciones', {
			...datos,
			area: S.usuario().area,
			estado: D.EC.PENDIENTE
		});

		await this.auditar('Solicitud de contratación', '', contratacion.estado, `${datos.empleado} · ${datos.proyecto}`);
	},

	// RR. HH.: registra el monto confidencial y valida la contratación
	async registrarMonto(contratacionId, monto) {
		S.exigir('contratacion.monto');
		D.validarMonto(monto);

		const contratacion = await Db.obtener('contrataciones', contratacionId);
		if (!contratacion || contratacion.estado !== D.EC.PENDIENTE) {
			throw new Error('La contratación ya fue atendida');
		}

		await Db.acuerdos.guardar(contratacionId, D.dinero(monto));
		await Db.actualizar('contrataciones', contratacionId, { estado: D.EC.VALIDADA });
		await this.auditar('Monto confidencial registrado', D.EC.PENDIENTE, D.EC.VALIDADA, `${contratacion.empleado} · ${contratacion.proyecto}`);
	},

	// RR. HH.: rechaza una contratación que no procede
	async rechazarContratacion(contratacionId, motivo) {
		S.exigir('contratacion.monto');
		D.validarMotivo(motivo);

		const contratacion = await Db.obtener('contrataciones', contratacionId);
		if (!contratacion || contratacion.estado !== D.EC.PENDIENTE) {
			throw new Error('La contratación ya fue atendida');
		}

		await Db.actualizar('contrataciones', contratacionId, { estado: D.EC.RECHAZADA, motivo: motivo.trim() });
		await this.auditar('Contratación rechazada', D.EC.PENDIENTE, D.EC.RECHAZADA, `${contratacion.empleado} · Motivo: ${motivo.trim()}`);
	},

	// Contratos validados del empleado que cubren un mes (formato AAAA-MM)
	async contratosDelMes(mes) {
		const usuario = S.usuario();

		return Db.listar('contrataciones', c =>
			c.empleadoId === usuario.id &&
			c.estado === D.EC.VALIDADA &&
			mes >= c.inicio.slice(0, 7) &&
			mes <= c.fin.slice(0, 7)
		);
	},

	// Empleado: envía su trámite mensual
	async enviarTramite(datos, archivo) {
		S.exigir('tramite.crear');
		D.validarExpediente(datos);

		try {
			S.validarArchivo(archivo);
		} catch (error) {
			throw new D.ErrorCampo(error.message, 'archivo');
		}

		const usuario = S.usuario();
		const [contrato] = await this.contratosDelMes(datos.periodo);

		if (!contrato) {
			throw new D.ErrorCampo('No tienes contrato vigente para ese mes', 'periodo');
		}

		// No se permiten dos trámites activos para el mismo periodo
		const repetidos = await Db.listar('solicitudes', s =>
			s.empleadoId === usuario.id &&
			s.periodo === datos.periodo &&
			s.estado !== D.E.RECHAZADA
		);

		if (repetidos.length > 0) {
			throw new D.ErrorCampo('Ya existe un trámite para ese periodo', 'periodo');
		}

		const solicitud = await Db.insertar('solicitudes', {
			empleadoId: usuario.id,
			empleado: usuario.nombre,
			area: usuario.area,
			contratacionId: contrato.id,
			proyecto: contrato.proyecto,
			periodo: datos.periodo,
			rfc: S.cifrar(datos.rfc.toUpperCase()),
			clabe: S.cifrar(datos.clabe || ''),
			metodo: datos.metodo,
			fechaDomicilio: datos.fechaDomicilio,
			archivo: { nombre: archivo.name, tamano: archivo.size },   // TODO: guardar el archivo en el servidor
			estado: D.E.ENVIADA,
			version: 1
		});

		await this.auditar('Trámite enviado', '', solicitud.estado, `${usuario.nombre} · ${D.periodo(datos.periodo)}`);
	},

	// Jefe (nivel 1) y Finanzas (nivel 2): aprobar o rechazar.
	// Si se recibe "motivo", la decisión es un rechazo.
	async decidir(id, nivel, motivo) {
		S.exigir(nivel === 1 ? 'flujo.nivel1' : 'flujo.nivel2');   // primero permisos

		const usuario = S.usuario();
		const solicitud = await Db.obtener('solicitudes', id);
		let cambios;

		if (!solicitud) {
			throw new Error('La solicitud ya no existe');
		}
		if (nivel === 1 && !S.pertenece(solicitud)) {
			throw new Error('403: la solicitud es de otra área');
		}

		if (motivo !== undefined) {
			// ----- Rechazo -----
			cambios = { ...D.T.rechazar(solicitud, motivo), rechazadoPor: usuario.nombre };

		} else if (nivel === 1) {
			// ----- Aprobación del Jefe: se calcula el desglose fiscal -----
			const acuerdo = await Db.acuerdos.porContratacion(solicitud.contratacionId);

			if (!acuerdo) {
				throw new Error('RR. HH. aún no registra el monto de esta contratación');
			}

			cambios = {
				...D.T.aprobarPorJefe(solicitud),
				aprobadorJefe: usuario.id,
				calculo: D.calcular(acuerdo.monto, await this.tasas())
			};

		} else {
			// ----- Aprobación de Finanzas: se genera folio y sello -----
			cambios = {
				...D.T.aprobarPorFinanzas(solicitud, usuario.id),
				aprobadorFin: usuario.id
			};

			const numero = await Db.siguiente('folio');   // contador independiente
			const folio = 'HON-' + String(numero).padStart(5, '0');
			const base = [
				folio,
				solicitud.periodo,
				solicitud.calculo.neto,
				solicitud.aprobadorJefe,
				usuario.id,
				new Date().toISOString()
			].join('|');

			cambios.folio = folio;
			cambios.hash = await S.hash(base);
		}

		await Db.actualizar('solicitudes', id, cambios, solicitud.version);

		const accion = motivo !== undefined ? 'Solicitud rechazada' : 'Solicitud aprobada (nivel ' + nivel + ')';
		const detalle = `${solicitud.empleado} · ${D.periodo(solicitud.periodo)}` + (motivo ? ` · Motivo: ${motivo.trim()}` : '');
		await this.auditar(accion, solicitud.estado, cambios.estado, detalle);
	},

	// Finanzas: registra el pago de una solicitud aprobada
	async registrarPago(id) {
		S.exigir('pagos.registrar');

		const solicitud = await Db.obtener('solicitudes', id);
		if (!solicitud) {
			throw new Error('La solicitud ya no existe');
		}

		const cambios = D.T.registrarPago(solicitud);

		await Db.actualizar('solicitudes', id, cambios, solicitud.version);
		await Db.insertar('pagos', {
			solicitudId: id,
			empleado: solicitud.empleado,
			periodo: solicitud.periodo,
			folio: solicitud.folio,
			monto: solicitud.calculo.neto,
			metodo: solicitud.metodo,
			referencia: 'PAG-' + solicitud.folio.replace('HON-', ''),
			fecha: new Date().toISOString()
		});

		await this.auditar('Pago registrado', solicitud.estado, cambios.estado, `${solicitud.empleado} · ${solicitud.folio} · ${D.mxn(solicitud.calculo.neto)}`);
	},

	// Finanzas: actualiza las tasas fiscales
	async guardarTasas(crudas) {
		S.exigir('fiscal.editar');

		const nuevas = D.validarTasas(crudas);
		const previas = await this.tasas();
		const existente = await Db.obtener('reglas', 'vigente');

		if (existente) {
			await Db.actualizar('reglas', 'vigente', nuevas);
		} else {
			await Db.insertar('reglas', { id: 'vigente', ...nuevas });
		}

		const texto = t => `ISR ${t.isr}% · IVA ${t.iva}% · IVA ret. ${t.ivaRetenido}%`;
		await this.auditar('Tasas fiscales actualizadas', texto(previas), texto(nuevas));
	}
};
