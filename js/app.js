/* ===== APLICACIÓN: servicios (casos de uso) + interfaz ===== */

const $ = id => document.getElementById(id);
const S = Seguridad, D = Dominio, esc = Seguridad.sanitizar;

/* ---------- Servicios ---------- */

const Servicios = {
    async auditar(accion, previo, nuevo) {
        await Db.insertar('bitacora', {
            fecha: new Date().toISOString(),
            usuario: S.usuario().nombre,
            accion,
            previo: previo || '-',
            nuevo: nuevo || '-'
        });
    },

    async tasas() {
        return (await Db.obtener('reglas', 'vigente')) || D.TASAS_INICIALES;
    },

    async crearContratacion(d) {
        S.exigir('contratacion.crear');
        D.validarContratacion(d);

        const c = await Db.insertar('contrataciones', {
            ...d,
            area: S.usuario().area,
            estado: 'Pendiente de monto'
        });

        await this.auditar('Solicitud de contratación', '', c.estado);
    },

    async registrarMonto(cid, monto) {
        S.exigir('contratacion.monto');

        if (!(monto > 0)) {
            throw new Error('El monto debe ser mayor a 0 MXN');
        }

        await Db.acuerdos.guardar(cid, D.dinero(monto));
        await Db.actualizar('contrataciones', cid, {
            estado: 'Validada'
        });

        await this.auditar(
            'Monto confidencial registrado',
            'Pendiente de monto',
            'Validada'
        );
    },

    async enviarTramite(d, archivo) {
        S.exigir('tramite.crear');
        D.validarExpediente(d);
        S.validarArchivo(archivo);

        const u = S.usuario();

        const [c] = await Db.listar(
            'contrataciones',
            x =>
                x.empleadoId === u.id &&
                x.estado === 'Validada' &&
                d.periodo + '-15' >= x.inicio.slice(0, 7) + '-01' &&
                d.periodo <= x.fin.slice(0, 7)
        );

        if (!c) {
            throw new Error('No tienes contrato vigente para ese mes');
        }

        const rep = await Db.listar(
            'solicitudes',
            x =>
                x.empleadoId === u.id &&
                x.periodo === d.periodo &&
                x.estado !== D.E.RECHAZADA
        );

        if (rep.length) {
            throw new Error('Ya existe un trámite para ese periodo');
        }

        const s = await Db.insertar('solicitudes', {
            empleadoId: u.id,
            empleado: u.nombre,
            area: u.area,
            contratacionId: c.id,
            periodo: d.periodo,
            rfc: S.cifrar(d.rfc.toUpperCase()),
            clabe: S.cifrar(d.clabe || ''),
            metodo: d.metodo,
            fechaDomicilio: d.fechaDomicilio,
            archivo: {
                nombre: archivo.name,
                tamano: archivo.size
            },
            estado: D.E.ENVIADA,
            version: 1
        });

        await this.auditar(
            'Trámite enviado ' + d.periodo,
            '',
            s.estado
        );
    },

    async decidir(id, nivel, motivo) {
        const u = S.usuario();
        const s = await Db.obtener('solicitudes', id);

        S.exigir(
            nivel === 1 ? 'flujo.nivel1' : 'flujo.nivel2'
        );

        if (nivel === 1 && !S.pertenece(s)) {
            throw new Error('403: la solicitud es de otra área');
        }

        let cambios;

        if (motivo !== undefined) {
            cambios = D.T.rechazar(s, motivo);

        } else if (nivel === 1) {
            const a = await Db.acuerdos.porContratacion(s.contratacionId);

            cambios = {
                ...D.T.aprobarPorJefe(s),
                aprobadorJefe: u.id,
                calculo: D.calcular(a.monto, await this.tasas())
            };

        } else {
            cambios = {
                ...D.T.aprobarPorFinanzas(s, u.id),
                aprobadorFin: u.id
            };

            const folio = 'HON-' +
                String(
                    (await Db.listar('solicitudes', x => x.folio)).length + 1
                ).padStart(5, '0');

            const base = [
                folio,
                s.periodo,
                s.calculo.neto,
                s.aprobadorJefe,
                u.id,
                new Date().toISOString()
            ].join('|');

            cambios.folio = folio;
            cambios.hash = await S.hash(base);
        }

        await Db.actualizar('solicitudes', id, cambios, s.version);

        await this.auditar(
            'Decisión nivel ' + nivel,
            s.estado,
            cambios.estado
        );
    },

    async registrarPago(id) {
        S.exigir('pagos.registrar');

        const s = await Db.obtener('solicitudes', id);
        const cambios = D.T.registrarPago(s);

        await Db.actualizar('solicitudes', id, cambios, s.version);

        await Db.insertar('pagos', {
            solicitudId: id,
            metodo: s.metodo,
            fecha: new Date().toISOString()
        });

        await this.auditar(
            'Pago registrado',
            s.estado,
            cambios.estado
        );
    },

    async guardarTasas(t) {
        S.exigir('fiscal.editar');

        if (Object.values(t).some(v => !(v >= 0))) {
            throw new Error('Tasas inválidas');
        }

        const ya = await Db.obtener('reglas', 'vigente');

        ya
            ? await Db.actualizar('reglas', 'vigente', t)
            : await Db.insertar('reglas', {
                id: 'vigente',
                ...t
            });

        await this.auditar('Tasas fiscales actualizadas');
    }
};


/* ---------- Interfaz ---------- */

const aviso = (t, ok = true) => {
    const a = $('aviso');

    a.textContent = t;
    a.classList.remove('oculto');
    a.style.borderLeftColor = ok ? '' : '#b3261e';

    setTimeout(() => a.classList.add('oculto'), 3500);
};

const ejecutar = async fn => {
    try {
        await fn();
        await render();
    } catch (e) {
        aviso(e.message, false);
    }
};

const etiqueta = e =>
    `<span class="etiqueta ${[D.E.ENVIADA, D.E.JEFE].includes(e) ? 'alerta' : ''}">${esc(e)}</span>`;

const filas = (id, arr, vacio) =>
    $(id).innerHTML = arr.length
        ? arr.join('')
        : `<tr><td colspan="9" class="ayuda">${vacio}</td></tr>`;


async function render() {
    const u = S.usuario();
    const rol = u.rol;

    document.querySelectorAll('[data-roles]').forEach(el => {
        el.classList.toggle(
            'oculto',
            !el.dataset.roles.split(',').includes(rol) ||
            (el.classList.contains('panel') && el.id !== panelActivo)
        );
    });

    const empl = await Db.listar(
        'usuarios',
        x => x.rol === 'empleado'
    );

    $('contr-empleado').innerHTML = empl
        .map(e =>
            `<option value="${e.id}" data-nombre="${esc(e.nombre)}">${esc(e.nombre)}</option>`
        )
        .join('');

    const contr = (await Db.listar('contrataciones'))
        .filter(
            S.pertenece === undefined
                ? () => true
                : c => rol === 'rh' || c.area === u.area
        );

    const filasC = [];

    for (const c of contr) {
        const a = S.puede('contratacion.monto') || rol === 'jefe'
            ? await Db.acuerdos.porContratacion(c.id)
            : null;

        const celda = c.estado === 'Validada'
            ? (a ? D.mxn(a.monto) : '')
            : rol === 'rh'
                ? `<input id="monto-${c.id}" class="campo-monto" type="number" min="1" step="0.01"> <button class="btn btn-chico" data-accion="monto" data-id="${c.id}">Validar</button>`
                : '<span class="ayuda">Pendiente</span>';

        filasC.push(
            `<tr>
                <td>${esc(c.empleado)}</td>
                <td>${esc(c.area)}</td>
                <td>${esc(c.proyecto)}</td>
                <td>${c.inicio} a ${c.fin}</td>
                <td>${etiqueta(c.estado)}</td>
                <td>${celda}</td>
            </tr>`
        );
    }

    filas('cuerpo-contratacion', filasC, 'Sin contrataciones');

    const sols = (await Db.listar('solicitudes'))
        .filter(S.pertenece);

    if (rol === 'empleado') {
        filas(
            'cuerpo-tramite',
            sols.map(s =>
                `<tr>
                    <td>${s.periodo}</td>
                    <td>${etiqueta(s.estado)}</td>
                    <td>${esc(s.motivo || '')}</td>
                    <td>${s.calculo && s.estado !== D.E.ENVIADA && s.estado !== D.E.JEFE
                        ? D.mxn(s.calculo.neto)
                        : '-'}</td>
                    <td>${esc(s.folio || '-')}</td>
                </tr>`
            ),
            'Aún no tienes trámites'
        );
    }

    const pend = sols.filter(
        s => rol === 'jefe'
            ? s.estado === D.E.ENVIADA
            : s.estado === D.E.JEFE
    );

    const nivel = rol === 'jefe' ? 1 : 2;

    filas(
        'cuerpo-aprobaciones',
        pend.map(s =>
            `<tr>
                <td>${esc(s.empleado)}</td>
                <td>${s.periodo}</td>
                <td>${etiqueta(s.estado)}</td>
                <td>${s.calculo
                    ? `Bruto ${D.mxn(s.calculo.bruto)} / Neto ${D.mxn(s.calculo.neto)}`
                    : '-'}</td>
                <td>
                    <button class="btn btn-chico" data-accion="aprobar" data-nivel="${nivel}" data-id="${s.id}">Aprobar</button>
                    <button class="btn btn-chico btn-resaltar" data-accion="rechazar" data-nivel="${nivel}" data-id="${s.id}">Rechazar</button>
                </td>
            </tr>`
        ),
        'Nada pendiente'
    );

    if (rol === 'finanzas') {
        const t = await Servicios.tasas();

        $('fis-isr').value = t.isr;
        $('fis-iva').value = t.iva;
        $('fis-iva-ret').value = t.ivaRetenido;

        filas(
            'cuerpo-pagos',
            sols
                .filter(s => s.estado === D.E.FIN)
                .map(s =>
                    `<tr>
                        <td>${esc(s.empleado)}</td>
                        <td>${s.periodo}</td>
                        <td>${s.folio}</td>
                        <td>${D.mxn(s.calculo.neto)}</td>
                        <td>${s.metodo}</td>
                        <td>
                            <button class="btn btn-chico" data-accion="pagar" data-id="${s.id}">Registrar pago</button>
                        </td>
                    </tr>`
                ),
            'Sin pagos pendientes'
        );
    }

    const conteo = e =>
        sols.filter(s => s.estado === e).length;

    const total = sols
        .filter(s => s.estado === D.E.PAGADA)
        .reduce((a, s) => a + s.calculo.neto, 0);

    $('resumen-reportes').innerHTML = [
        ['Enviadas', conteo(D.E.ENVIADA)],
        ['Aprob. Jefe', conteo(D.E.JEFE)],
        ['Aprob. Finanzas', conteo(D.E.FIN)],
        ['Pagadas', conteo(D.E.PAGADA)],
        ['Rechazadas', conteo(D.E.RECHAZADA)],
        ['Total pagado', D.mxn(total)]
    ]
        .map(([n, v]) =>
            `<div class="resumen-item">${n}<strong>${v}</strong></div>`
        )
        .join('');

    const bit = (await Db.listar('bitacora'))
        .reverse()
        .slice(0, 30);

    filas(
        'cuerpo-bitacora',
        bit.map(b =>
            `<tr>
                <td>${new Date(b.fecha).toLocaleString('es-MX')}</td>
                <td>${esc(b.usuario)}</td>
                <td>${esc(b.accion)}</td>
                <td>${esc(b.previo)}</td>
                <td>${esc(b.nuevo)}</td>
            </tr>`
        ),
        'Sin registros'
    );
}


let panelActivo = '';

const NOMBRES = {
    contratacion: 'Contratación',
    tramite: 'Mi trámite',
    aprobaciones: 'Aprobaciones',
    fiscal: 'Tasas fiscales',
    pagos: 'Pagos',
    reportes: 'Reportes'
};


function armarMenu() {
    const rol = S.usuario().rol;

    const paneles = [...document.querySelectorAll('section.panel')]
        .filter(p => p.dataset.roles.split(',').includes(rol));

    $('menu').innerHTML = paneles
        .map(p =>
            `<button class="menu-btn" id="menu-${p.id}" data-panel="${p.id}">${NOMBRES[p.id.replace('panel-', '')]}</button>`
        )
        .join('');

    irA(paneles[0].id);
}


function irA(id) {
    panelActivo = id;

    document.querySelectorAll('.menu-btn').forEach(b => {
        b.classList.toggle('activo', b.dataset.panel === id);
    });

    render();
}


async function entrar() {
    $('vista-login').classList.add('oculto');
    $('vista-app').classList.remove('oculto');

    const u = S.usuario();

    $('info-usuario').textContent = `${u.nombre} · ${u.rol}`;

    armarMenu();
}


async function sembrar() {
    if (!Db.vacia()) return;

    const h = await S.hash('Demo1234');

    for (const [n, r, a] of [
        ['Ana Empleada', 'empleado', 'Sistemas'],
        ['Jorge Jefe', 'jefe', 'Sistemas'],
        ['Rosa RR.HH.', 'rh', 'RRHH'],
        ['Fer Finanzas', 'finanzas', 'Finanzas'],
        ['Diego Directivo', 'directivos', 'Dirección']
    ]) {
        await Db.insertar('usuarios', {
            nombre: n,
            rol: r,
            area: a,
            correo: r + '@empresa.mx',
            hash: h
        });
    }

    await Db.insertar('reglas', {
        id: 'vigente',
        ...D.TASAS_INICIALES
    });
}


document.addEventListener('DOMContentLoaded', async () => {
    await sembrar();

    if (S.usuario()) entrar();

    $('btn-login').onclick = async () => {
        try {
            await S.login(
                $('correo').value,
                $('password').value
            );

            $('error-login').textContent = '';
            $('password').value = '';

            entrar();

        } catch (e) {
            $('error-login').textContent = e.message;
        }
    };

    $('password').addEventListener('keydown', e => {
        if (e.key === 'Enter') {
            $('btn-login').click();
        }
    });

    $('btn-logout').onclick = () => {
        S.logout();
        location.reload();
    };

    $('menu').onclick = e => {
        if (e.target.dataset.panel) {
            irA(e.target.dataset.panel);
        }
    };

    $('btn-crear-contratacion').onclick = () =>
        ejecutar(async () => {
            const sel = $('contr-empleado');

            if (!sel.value) {
                throw new Error('No hay empleados registrados');
            }

            await Servicios.crearContratacion({
                empleadoId: sel.value,
                empleado: sel.selectedOptions[0].dataset.nombre,
                proyecto: $('contr-proyecto').value,
                inicio: $('contr-inicio').value,
                fin: $('contr-fin').value,
                justificacion: $('contr-justificacion').value
            });

            aviso('Solicitud enviada a RR. HH.');
        });

    $('btn-enviar-tramite').onclick = () =>
        ejecutar(async () => {
            await Servicios.enviarTramite(
                {
                    periodo: $('tram-periodo').value,
                    rfc: $('tram-rfc').value,
                    metodo: $('tram-metodo').value,
                    clabe: $('tram-clabe').value,
                    fechaDomicilio: $('tram-domicilio').value
                },
                $('tram-archivo').files[0]
            );

            aviso('Trámite enviado');
        });

    $('btn-guardar-tasas').onclick = () =>
        ejecutar(async () => {
            await Servicios.guardarTasas({
                isr: +$('fis-isr').value,
                iva: +$('fis-iva').value,
                ivaRetenido: +$('fis-iva-ret').value
            });

            aviso('Tasas guardadas');
        });

    $('contenido').onclick = e => {
        const b = e.target.closest('[data-accion]');

        if (!b) return;

        const { accion, id, nivel } = b.dataset;

        ejecutar(async () => {
            if (accion === 'monto') {
                await Servicios.registrarMonto(
                    id,
                    +$('monto-' + id).value
                );
            }

            if (accion === 'aprobar') {
                await Servicios.decidir(id, +nivel);
            }

            if (accion === 'rechazar') {
                await Servicios.decidir(id, +nivel, prompt('Motivo del rechazo:') || '');
            }

            if (accion === 'pagar') {
                await Servicios.registrarPago(id);
            }
        });
    };
});