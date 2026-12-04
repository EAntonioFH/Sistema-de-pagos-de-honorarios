/* =====================================================================
 * APLICACIÓN: servicios (casos de uso) + interfaz
 * Todos los botones de acción viven dentro de un <form> y se manejan
 * con el evento "submit" (ver MANEJADORES DE FORMULARIOS).
 * ===================================================================== */

const $ = id => document.getElementById(id);
const S = Seguridad;
const D = Dominio;
const esc = Seguridad.sanitizar;

let panelActivo = '';


/* =====================================================================
 * SERVICIOS (casos de uso). No tocan el DOM.
 * ===================================================================== */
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

		const detalle = `${solicitud.empleado} · ${D.periodo(solicitud.periodo)}` + (motivo ? ` · Motivo: ${motivo.trim()}` : '');
		await this.auditar(motivo !== undefined ? 'Solicitud rechazada' : 'Solicitud aprobada (nivel ' + nivel + ')', solicitud.estado, cambios.estado, detalle);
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


/* =====================================================================
 * UTILIDADES DE INTERFAZ
 * ===================================================================== */

// Muestra un mensaje temporal en pantalla
function aviso(texto, correcto = true) {
	const caja = $('aviso');

	caja.textContent = texto;
	caja.classList.toggle('aviso-error', !correcto);
	caja.classList.remove('oculto');

	clearTimeout(aviso.temporizador);
	aviso.temporizador = setTimeout(() => caja.classList.add('oculto'), 4500);
}

// Marca un campo con error: borde rojo, mensaje junto al campo y foco
function marcarError(form, nombreCampo, mensaje) {
	const campo = form.elements[nombreCampo];

	if (!campo) {
		aviso(mensaje, false);
		return;
	}

	const contenedor = campo.closest('.campo') || campo.parentElement;
	const texto = document.createElement('span');

	texto.className = 'error-campo';
	texto.setAttribute('role', 'alert');
	texto.textContent = mensaje;

	campo.setAttribute('aria-invalid', 'true');
	contenedor.classList.add('invalido');
	contenedor.appendChild(texto);
	campo.focus();
}

function limpiarErrores(form) {
	if (!form) {
		return;
	}

	form.querySelectorAll('.error-campo').forEach(e => e.remove());
	form.querySelectorAll('.invalido').forEach(e => e.classList.remove('invalido'));
	form.querySelectorAll('[aria-invalid]').forEach(e => e.removeAttribute('aria-invalid'));
}

// Ejecuta una acción, muestra los errores y refresca la pantalla.
// Devuelve true si la acción terminó sin errores.
async function ejecutar(accion, form) {
	limpiarErrores(form);

	try {
		await accion();
		await render();
		return true;

	} catch (error) {
		await render(true).catch(() => {});   // refresca datos sin borrar lo que escribió el usuario

		if (error.campo && form) {
			marcarError(form, error.campo, error.message);
		} else {
			aviso(error.message, false);
		}

		return false;
	}
}

// Diálogo de confirmación. Devuelve null si se cancela; true si se
// confirma; o el texto del motivo si "pedirMotivo" es true.
function confirmar({ titulo, mensaje, pedirMotivo = false }) {
	const dialogo = $('dialogo');
	const motivo = $('dialogo-motivo');

	$('dialogo-titulo').textContent = titulo;
	$('dialogo-mensaje').textContent = mensaje;
	$('dialogo-campo-motivo').classList.toggle('oculto', !pedirMotivo);
	motivo.required = pedirMotivo;
	motivo.value = '';

	dialogo.returnValue = 'cancelar';
	dialogo.showModal();

	return new Promise(resolver => {
		dialogo.addEventListener('close', () => {
			if (dialogo.returnValue !== 'confirmar') {
				resolver(null);
			} else {
				resolver(pedirMotivo ? motivo.value.trim() : true);
			}
		}, { once: true });
	});
}

// Estados: color + ícono + texto (no depende solo del color)
const VISTA_ESTADO = {
	[D.E.ENVIADA]: ['alerta', '...'],
	[D.E.JEFE]: ['info', '➜'],
	[D.E.FIN]: ['info', '➜'],
	[D.E.PAGADA]: ['ok', '✔'],
	[D.E.RECHAZADA]: ['error', '✖'],
	[D.EC.PENDIENTE]: ['alerta', '...'],
	[D.EC.VALIDADA]: ['ok', '✔']
};

function etiqueta(estado) {
	const [clase, icono] = VISTA_ESTADO[estado] || ['info', ''];
	return `<span class="etiqueta etiqueta-${clase}">${icono} ${esc(estado)}</span>`;
}

// Indicador de avance de una solicitud
function progreso(solicitud) {
	if (solicitud.estado === D.E.RECHAZADA) {
		return '<span class="etiqueta etiqueta-error">✖ Detenida</span>';
	}

	const pasos = ['Enviada', 'Jefe', 'Finanzas', 'Pagada'];
	const actual = [D.E.ENVIADA, D.E.JEFE, D.E.FIN, D.E.PAGADA].indexOf(solicitud.estado);

	return '<ol class="progreso" aria-label="Avance del trámite">' +
		pasos.map((paso, i) => `<li class="${i <= actual ? 'hecho' : ''}">${paso}</li>`).join('') +
		'</ol>';
}

// Rellena un <tbody> con filas (o con un mensaje si no hay datos).
// El colspan se calcula con las columnas reales de la tabla.
function llenarFilas(idCuerpo, filas, mensajeVacio) {
	const cuerpo = $(idCuerpo);
	const columnas = cuerpo.closest('table').querySelectorAll('thead th').length;

	cuerpo.innerHTML = filas.length > 0
		? filas.join('')
		: `<tr><td colspan="${columnas}" class="ayuda">${mensajeVacio}</td></tr>`;
}

// Rellena un <select> conservando la opción elegida
function llenarSelect(select, opciones, vacio) {
	const previo = select.value;

	select.innerHTML = opciones.length > 0 ? opciones.join('') : `<option value="">${vacio}</option>`;

	if ([...select.options].some(o => o.value === previo)) {
		select.value = previo;
	}
}


/* =====================================================================
 * RENDER: pinta SOLO el panel activo
 * "conservar" = true evita reescribir lo que el usuario está escribiendo.
 * ===================================================================== */
async function render(conservar = false) {
	const usuario = S.usuario();

	// Muestra solo lo que corresponde al rol (y solo el panel activo)
	document.querySelectorAll('[data-roles]').forEach(elemento => {
		const rolPermitido = elemento.dataset.roles.split(',').includes(usuario.rol);
		const esPanel = elemento.classList.contains('panel');
		const ocultar = !rolPermitido || (esPanel && elemento.id !== panelActivo);

		elemento.classList.toggle('oculto', ocultar);
	});

	const solicitudes = (await Db.listar('solicitudes')).filter(S.pertenece);

	const pintores = {
		'panel-contratacion': () => renderContrataciones(usuario, conservar),
		'panel-tramite': () => renderTramites(solicitudes, conservar),
		'panel-aprobaciones': () => renderAprobaciones(solicitudes, usuario.rol),
		'panel-fiscal': () => renderFiscal(conservar),
		'panel-pagos': () => renderPagos(solicitudes),
		'panel-reportes': () => renderReportes(solicitudes)
	};

	await pintores[panelActivo]?.();
	await actualizarContadores();
}

async function renderContrataciones(usuario, conservar) {
	const rol = usuario.rol;

	// Solo empleados del área del jefe
	if (!conservar && rol === 'jefe') {
		const empleados = await Db.listar('usuarios', u => u.rol === 'empleado' && u.area === usuario.area);

		llenarSelect(
			$('contr-empleado'),
			empleados.map(e => `<option value="${esc(e.id)}" data-nombre="${esc(e.nombre)}">${esc(e.nombre)}</option>`),
			'Sin empleados en tu área'
		);
	}

	const contrataciones = (await Db.listar('contrataciones'))
		.filter(c => rol === 'rh' || c.area === usuario.area);
	const filas = [];

	for (const c of contrataciones) {
		const acuerdo = S.puede('monto.ver') ? await Db.acuerdos.porContratacion(c.id) : null;
		let celdaMonto;

		if (c.estado === D.EC.VALIDADA) {
			celdaMonto = acuerdo ? D.mxn(acuerdo.monto) : '';
		} else if (c.estado === D.EC.RECHAZADA) {
			celdaMonto = `<span class="ayuda">${esc(c.motivo || '')}</span>`;
		} else if (S.puede('contratacion.monto')) {
			// Formulario propio por fila: RR. HH. captura el monto o rechaza
			celdaMonto = `
				<form class="form-monto" data-id="${esc(c.id)}" novalidate>
					<input id="monto-${esc(c.id)}" class="campo-monto" name="monto" type="number" min="1" step="0.01"
						aria-label="Monto mensual para ${esc(c.empleado)}">
					<button class="btn btn-chico" type="submit" name="decision" value="validar">Validar</button>
					<button class="btn btn-chico btn-resaltar" type="submit" name="decision" value="rechazar" formnovalidate>Rechazar</button>
				</form>`;
		} else {
			celdaMonto = '<span class="ayuda">Pendiente</span>';
		}

		filas.push(`
			<tr>
				<td>${esc(c.empleado)}</td>
				<td>${esc(c.area)}</td>
				<td>${esc(c.proyecto)}</td>
				<td>${esc(D.fecha(c.inicio))} a ${esc(D.fecha(c.fin))}</td>
				<td>${etiqueta(c.estado)}</td>
				<td class="num">${celdaMonto}</td>
			</tr>`);
	}

	llenarFilas('cuerpo-contratacion', filas, 'Sin contrataciones');
}

async function renderTramites(solicitudes, conservar) {
	// Aviso si no hay contrato vigente (antes de llenar todo el formulario)
	const vigentes = await Servicios.contratosDelMes(D.hoyISO().slice(0, 7));
	$('aviso-tramite').classList.toggle('oculto', vigentes.length > 0);

	// Precarga los datos del último trámite para no escribirlos cada mes
	const ultima = solicitudes[solicitudes.length - 1];

	if (!conservar && ultima && !$('tram-rfc').value) {
		$('tram-rfc').value = S.descifrar(ultima.rfc);
		$('tram-metodo').value = ultima.metodo;
		$('tram-clabe').value = S.descifrar(ultima.clabe);
		sincronizarClabe();
	}

	const filas = solicitudes.map(s => {
		const aprobada = s.calculo && [D.E.FIN, D.E.PAGADA].includes(s.estado);
		const corregir = s.estado === D.E.RECHAZADA
			? `<form class="form-corregir" data-periodo="${esc(s.periodo)}"><button class="btn btn-chico" type="submit">Corregir y reenviar</button></form>`
			: '';

		return `
			<tr>
				<td>${esc(D.periodo(s.periodo))}</td>
				<td>${etiqueta(s.estado)}</td>
				<td>${progreso(s)}</td>
				<td>${s.motivo ? `<span class="motivo-rechazo">${esc(s.motivo)}</span>` : ''} ${corregir}</td>
				<td class="num">${aprobada ? D.mxn(s.calculo.neto) : '-'}</td>
				<td>${esc(s.folio || '-')}</td>
			</tr>`;
	});

	llenarFilas('cuerpo-tramite', filas, 'Aún no tienes trámites');
}

async function renderAprobaciones(solicitudes, rol) {
	const nivel = rol === 'jefe' ? 1 : 2;
	const pendientes = solicitudes.filter(s =>
		rol === 'jefe' ? s.estado === D.E.ENVIADA : s.estado === D.E.JEFE
	);
	const filas = [];

	for (const s of pendientes) {
		let calculo = '-';

		if (s.calculo) {
			calculo = `Bruto ${D.mxn(s.calculo.bruto)}<br>Neto ${D.mxn(s.calculo.neto)}`;
		} else if (S.puede('monto.ver')) {
			const acuerdo = await Db.acuerdos.porContratacion(s.contratacionId);
			calculo = acuerdo ? `Monto mensual ${D.mxn(acuerdo.monto)}` : 'Sin monto registrado';
		}

		// Datos que el aprobador necesita para decidir con información
		const detalle = `
			RFC: ${esc(S.descifrar(s.rfc))}<br>
			Domicilio: ${esc(D.fecha(s.fechaDomicilio))}<br>
			Archivo: ${esc(s.archivo?.nombre || '-')}`;

		filas.push(`
			<tr>
				<td>${esc(s.empleado)}</td>
				<td>${esc(s.proyecto || '-')}</td>
				<td>${esc(D.periodo(s.periodo))}</td>
				<td class="detalle">${detalle}</td>
				<td>${etiqueta(s.estado)}</td>
				<td class="num">${calculo}</td>
				<td>
					<form class="form-decision" data-id="${esc(s.id)}" data-nivel="${nivel}">
						<button class="btn btn-chico" type="submit" name="decision" value="aprobar">Aprobar</button>
						<button class="btn btn-chico btn-resaltar" type="submit" name="decision" value="rechazar">Rechazar</button>
					</form>
				</td>
			</tr>`);
	}

	llenarFilas('cuerpo-aprobaciones', filas, 'Nada pendiente');
}

async function renderFiscal(conservar) {
	if (conservar) {
		return;
	}

	const tasas = await Servicios.tasas();

	$('fis-isr').value = tasas.isr;
	$('fis-iva').value = tasas.iva;
	$('fis-iva-ret').value = tasas.ivaRetenido;
}

async function renderPagos(solicitudes) {
	const porPagar = solicitudes.filter(s => s.estado === D.E.FIN);
	const filas = porPagar.map(s => {
		const cuenta = s.metodo === 'SPEI' ? S.enmascarar(S.descifrar(s.clabe)) : 'Cheque';

		return `
			<tr>
				<td>${esc(s.empleado)}</td>
				<td>${esc(D.periodo(s.periodo))}</td>
				<td>${esc(s.folio)}</td>
				<td class="num">${D.mxn(s.calculo.neto)}</td>
				<td>${esc(s.metodo)}</td>
				<td>${esc(cuenta)}</td>
				<td>
					<form class="form-pago" data-id="${esc(s.id)}">
						<button class="btn btn-chico" type="submit">Registrar pago</button>
					</form>
				</td>
			</tr>`;
	});

	llenarFilas('cuerpo-pagos', filas, 'Sin pagos pendientes');

	const pagos = (await Db.listar('pagos')).reverse();
	const historial = pagos.map(p => `
		<tr>
			<td>${esc(new Date(p.fecha).toLocaleString('es-MX'))}</td>
			<td>${esc(p.empleado)}</td>
			<td>${esc(D.periodo(p.periodo))}</td>
			<td>${esc(p.folio)}</td>
			<td class="num">${D.mxn(p.monto)}</td>
			<td>${esc(p.metodo)}</td>
			<td>${esc(p.referencia)}</td>
		</tr>`);

	llenarFilas('cuerpo-historial', historial, 'Aún no hay pagos registrados');
}

async function renderReportes(solicitudes) {
	const contar = estado => solicitudes.filter(s => s.estado === estado).length;
	const totalPagado = solicitudes
		.filter(s => s.estado === D.E.PAGADA)
		.reduce((suma, s) => suma + s.calculo.neto, 0);

	const indicadores = [
		['Enviadas', contar(D.E.ENVIADA)],
		['Aprobadas por Jefe', contar(D.E.JEFE)],
		['Aprobadas por Finanzas', contar(D.E.FIN)],
		['Pagadas', contar(D.E.PAGADA)],
		['Rechazadas', contar(D.E.RECHAZADA)],
		['Total pagado', D.mxn(totalPagado)]
	];

	$('resumen-reportes').innerHTML = indicadores
		.map(([nombre, valor]) => `<div class="resumen-item">${esc(nombre)}<strong>${esc(valor)}</strong></div>`)
		.join('');

	const bitacora = (await Db.listar('bitacora')).reverse().slice(0, 100);
	const filas = bitacora.map(b => `
		<tr>
			<td>${esc(new Date(b.fecha).toLocaleString('es-MX'))}</td>
			<td>${esc(b.usuario)}</td>
			<td>${esc(b.accion)}</td>
			<td>${esc(b.detalle)}</td>
			<td>${esc(b.previo)}</td>
			<td>${esc(b.nuevo)}</td>
		</tr>`);

	llenarFilas('cuerpo-bitacora', filas, 'Sin registros');
}


/* =====================================================================
 * MENÚ Y NAVEGACIÓN
 * ===================================================================== */
const NOMBRES_PANELES = {
	contratacion: 'Contratación',
	tramite: 'Mi trámite',
	aprobaciones: 'Aprobaciones',
	fiscal: 'Tasas fiscales',
	pagos: 'Pagos',
	reportes: 'Reportes'
};

function panelesDelRol() {
	const rol = S.usuario().rol;

	return [...document.querySelectorAll('section.panel')]
		.filter(p => p.dataset.roles.split(',').includes(rol));
}

function armarMenu() {
	const paneles = panelesDelRol();

	$('menu').innerHTML = paneles
		.map(p => `<button id="menu-${p.id}" class="menu-btn" type="button" data-panel="${p.id}">${NOMBRES_PANELES[p.id.replace('panel-', '')]}</button>`)
		.join('');

	// Recuerda el último panel visitado
	const guardado = sessionStorage.getItem('hon_panel');
	const inicial = paneles.some(p => p.id === guardado) ? guardado : paneles[0].id;

	irA(inicial, false);
}

async function irA(idPanel, enfocar = true) {
	panelActivo = idPanel;
	sessionStorage.setItem('hon_panel', idPanel);

	document.querySelectorAll('.menu-btn').forEach(boton => {
		const activo = boton.dataset.panel === idPanel;

		boton.classList.toggle('activo', activo);
		activo ? boton.setAttribute('aria-current', 'page') : boton.removeAttribute('aria-current');
	});

	await render();

	// Accesibilidad: mueve el foco al título del panel
	if (enfocar) {
		const titulo = document.querySelector(`#${idPanel} h2`);
		titulo.tabIndex = -1;
		titulo.focus();
	}
}

// Muestra cuántos pendientes hay en "Aprobaciones" y "Pagos"
async function actualizarContadores() {
	const solicitudes = (await Db.listar('solicitudes')).filter(S.pertenece);
	const rol = S.usuario().rol;
	const cuentas = {
		'panel-aprobaciones': solicitudes.filter(s => s.estado === (rol === 'jefe' ? D.E.ENVIADA : D.E.JEFE)).length,
		'panel-pagos': solicitudes.filter(s => s.estado === D.E.FIN).length
	};

	for (const [idPanel, total] of Object.entries(cuentas)) {
		const boton = $('menu-' + idPanel);

		if (boton) {
			boton.textContent = NOMBRES_PANELES[idPanel.replace('panel-', '')] + (total > 0 ? ` (${total})` : '');
		}
	}
}

function entrar() {
	const usuario = S.usuario();

	$('vista-login').classList.add('oculto');
	$('vista-app').classList.remove('oculto');
	$('info-usuario').textContent = `${usuario.nombre} · ${D.ROLES[usuario.rol]}`;

	armarMenu();
}

// CLABE solo aplica cuando el método de pago es SPEI
function sincronizarClabe() {
	const esCheque = $('tram-metodo').value === 'Cheque';

  if (esCheque) {
    $('tram-clabe').value = '';
    $('campo-clabe').classList.remove('oculto');
  }
  else
  {
    $('tram-clabe').disabled = esCheque;
    $('campo-clabe').classList.add('oculto');
  }
}


/* =====================================================================
 * MANEJADORES DE FORMULARIOS
 * Un solo listener de "submit" en el documento (el evento sube desde
 * cada <form>). Cada manejador recibe el formulario ya enviado.
 * ===================================================================== */
const manejadores = {

	// ----- Formularios fijos (se identifican por id) -----

	async 'form-login'(form) {
		try {
			await S.login($('correo').value, $('password').value);
			$('error-login').textContent = '';
			form.reset();
			entrar();
		} catch (error) {
			$('error-login').textContent = error.message;
		}
	},

	async 'form-logout'() {
		S.logout();
		sessionStorage.removeItem('hon_panel');
		location.reload();
	},

	async 'form-contratacion'(form) {
		const lista = $('contr-empleado');

		const correcto = await ejecutar(async () => {
			await Servicios.crearContratacion({
				empleadoId: lista.value,
				empleado: lista.selectedOptions[0]?.dataset.nombre,
				proyecto: $('contr-proyecto').value,
				inicio: $('contr-inicio').value,
				fin: $('contr-fin').value,
				justificacion: $('contr-justificacion').value
			});
		}, form);

		if (correcto) {
			form.reset();
			aviso('Solicitud enviada a RR. HH.');
		}
	},

	async 'form-tramite'(form) {
		const correcto = await ejecutar(async () => {
			await Servicios.enviarTramite({
				periodo: $('tram-periodo').value,
				rfc: $('tram-rfc').value,
				metodo: $('tram-metodo').value,
				clabe: $('tram-clabe').value,
				fechaDomicilio: $('tram-domicilio').value
			}, $('tram-archivo').files[0]);
		}, form);

		if (correcto) {
			$('tram-periodo').value = '';
			$('tram-domicilio').value = '';
			$('tram-archivo').value = '';
			aviso('Trámite enviado');
		}
	},

	async 'form-fiscal'(form) {
		const correcto = await ejecutar(async () => {
			await Servicios.guardarTasas({
				isr: $('fis-isr').value,
				iva: $('fis-iva').value,
				ivaRetenido: $('fis-iva-ret').value
			});
		}, form);

		if (correcto) {
			aviso('Tasas guardadas');
		}
	},

	// ----- Formularios dinámicos (dentro de las tablas; se identifican por clase) -----

	async 'form-monto'(form, evento) {
		const id = form.dataset.id;

		if (evento.submitter.value === 'rechazar') {
			const motivo = await confirmar({
				titulo: 'Rechazar contratación',
				mensaje: 'Indica por qué no procede esta contratación.',
				pedirMotivo: true
			});

			if (motivo !== null) {
				await ejecutar(() => Servicios.rechazarContratacion(id, motivo), form);
			}
			return;
		}

		await ejecutar(() => Servicios.registrarMonto(id, Number(form.elements.monto.value)), form);
	},

	async 'form-decision'(form, evento) {
		const id = form.dataset.id;
		const nivel = Number(form.dataset.nivel);

		if (evento.submitter.value === 'rechazar') {
			const motivo = await confirmar({
				titulo: 'Rechazar solicitud',
				mensaje: 'El empleado verá este motivo. Escríbelo con claridad.',
				pedirMotivo: true
			});

			if (motivo !== null) {
				await ejecutar(() => Servicios.decidir(id, nivel, motivo));
			}
			return;
		}

		const confirmado = await confirmar({
			titulo: 'Aprobar solicitud',
			mensaje: 'Esta acción no se puede deshacer. ¿Deseas continuar?'
		});

		if (confirmado) {
			await ejecutar(() => Servicios.decidir(id, nivel));
		}
	},

	async 'form-pago'(form) {
		const confirmado = await confirmar({
			titulo: 'Registrar pago',
			mensaje: 'Se marcará la solicitud como pagada. Esta acción no se puede deshacer.'
		});

		if (confirmado) {
			await ejecutar(() => Servicios.registrarPago(form.dataset.id));
		}
	},

	// Rechazada: precarga el periodo para corregir y reenviar
	async 'form-corregir'(form) {
		$('tram-periodo').value = form.dataset.periodo;
		$('tram-periodo').focus();
		aviso('Revisa los datos y vuelve a enviar el trámite');
	}
};

document.addEventListener('submit', async evento => {
	const form = evento.target;

	// Los formularios del diálogo (method="dialog") se cierran solos
	if (form.method === 'dialog') {
		return;
	}

	evento.preventDefault();   // evita que la página se recargue

	// Busca el manejador por id y, si no hay, por cada clase del formulario
	const clave = [form.id, ...form.classList].find(nombre => manejadores[nombre]);

	if (!clave || form.dataset.ocupado) {
		return;
	}

	// Evita el doble envío: bloquea los botones mientras se procesa
	const boton = evento.submitter;
	const textoOriginal = boton?.textContent;

	form.dataset.ocupado = '1';
	form.querySelectorAll('button').forEach(b => b.disabled = true);

	if (boton && form.dataset.cargando) {
		boton.textContent = form.dataset.cargando;
	}

	try {
		await manejadores[clave](form, evento);
	} finally {
		delete form.dataset.ocupado;
		form.querySelectorAll('button').forEach(b => b.disabled = false);

		if (boton && form.dataset.cargando) {
			boton.textContent = textoOriginal;
		}
	}
});

// Al escribir en un campo se quita su error
document.addEventListener('input', evento => {
	const contenedor = evento.target.closest('.campo');

	if (contenedor?.classList.contains('invalido')) {
		contenedor.classList.remove('invalido');
		contenedor.querySelector('.error-campo')?.remove();
		evento.target.removeAttribute('aria-invalid');
	}
});


/* =====================================================================
 * ARRANQUE
 * ===================================================================== */

// Datos de demostración. Elimina esta función cuando exista la BD real.
async function sembrar() {
	if (!Db.vacia()) {
		return;
	}

	const hash = await S.hash('Demo1234');
	const usuarios = [
		['Ana Empleada', 'empleado', 'Sistemas'],
		['Jorge Jefe', 'jefe', 'Sistemas'],
		['Rosa RR.HH.', 'rh', 'RR. HH.'],
		['Fer Finanzas', 'finanzas', 'Finanzas'],
		['Diego Directivo', 'directivos', 'Dirección']
	];

	for (const [nombre, rol, area] of usuarios) {
		await Db.insertar('usuarios', {
			nombre,
			rol,
			area,
			correo: rol + '@empresa.mx',
			hash
		});
	}

	await Db.insertar('reglas', { id: 'vigente', ...D.TASAS_INICIALES });
}

document.addEventListener('DOMContentLoaded', async () => {
	try {
		await sembrar();
	} catch (error) {
		aviso(error.message, false);
	}

	// La navegación del menú no es un formulario: son pestañas
	$('menu').addEventListener('click', evento => {
		const idPanel = evento.target.dataset.panel;

		if (idPanel) {
			irA(idPanel);
		}
	});

	// Límites de fechas en los formularios
	$('tram-periodo').max = D.hoyISO().slice(0, 7);
	$('tram-domicilio').max = D.hoyISO();
	$('contr-inicio').addEventListener('change', () => { $('contr-fin').min = $('contr-inicio').value; });
	$('tram-metodo').addEventListener('change', sincronizarClabe);

	// Si ya hay sesión abierta, entra directo
	if (S.usuario()) {
		entrar();
	}
});