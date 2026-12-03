/* ===== DOMINIO: reglas puras, sin DOM ni almacenamiento ===== */

const Dominio = (() => {

    const E = {
        ENVIADA: 'Enviada',
        JEFE: 'Aprobada por Jefe',
        FIN: 'Aprobada por Finanzas',
        PAGADA: 'Pagada',
        RECHAZADA: 'Rechazada'
    };

    const TASAS_INICIALES = {
        isr: 10,
        iva: 16,
        ivaRetenido: 10.6667
    };

    const dinero = n =>
        Math.round((n + Number.EPSILON) * 100) / 100;

    const mxn = n =>
        new Intl.NumberFormat('es-MX', {
            style: 'currency',
            currency: 'MXN'
        }).format(n);


    function validarContratacion(c, monto) {
        if (!c.empleadoId || !c.proyecto?.trim()) {
            throw new Error('Empleado y proyecto son obligatorios');
        }

        if (!c.inicio || !c.fin || c.fin < c.inicio) {
            throw new Error('Periodo inválido');
        }

        if (!c.justificacion?.trim()) {
            throw new Error('La justificación es obligatoria');
        }

        if (monto !== undefined && !(monto > 0)) {
            throw new Error('El monto debe ser mayor a 0 MXN');
        }
    }


    function validarExpediente(x, hoy = new Date()) {
        if (
            !x.periodo ||
            !x.rfc?.trim() ||
            !x.fechaDomicilio
        ) {
            throw new Error('Completa los campos obligatorios');
        }

        if (!/^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}$/i.test(x.rfc.trim())) {
            throw new Error('RFC con formato inválido');
        }

        if (
            x.metodo === 'SPEI' &&
            !/^\d{18}$/.test(x.clabe || '')
        ) {
            throw new Error('La CLABE debe tener 18 dígitos');
        }

        const lim = new Date(hoy);
        lim.setMonth(lim.getMonth() - 3);

        if (new Date(x.fechaDomicilio) < lim) {
            throw new Error(
                'El comprobante de domicilio tiene más de 3 meses'
            );
        }
    }


    function calcular(bruto, t) {
        const iva = dinero(bruto * t.iva / 100);
        const isr = dinero(bruto * t.isr / 100);
        const ivaRet = dinero(bruto * t.ivaRetenido / 100);

        return {
            bruto,
            iva,
            isr,
            ivaRet,
            neto: dinero(bruto + iva - isr - ivaRet),
            tasasUsadas: {
                ...t
            }
        };
    }


    const T = {

        aprobarPorJefe: s => {
            exigirEstado(s, E.ENVIADA);

            return {
                estado: E.JEFE
            };
        },


        aprobarPorFinanzas: (s, usuarioId) => {
            exigirEstado(s, E.JEFE);

            if (s.aprobadorJefe === usuarioId) {
                throw new Error(
                    'Segregación de funciones: no puedes aprobar ambos niveles'
                );
            }

            return {
                estado: E.FIN
            };
        },


        rechazar: (s, motivo) => {
            if (![E.ENVIADA, E.JEFE].includes(s.estado)) {
                throw new Error(
                    'No se puede rechazar en este estado'
                );
            }

            if (!motivo?.trim()) {
                throw new Error('El rechazo exige un motivo');
            }

            return {
                estado: E.RECHAZADA,
                motivo: motivo.trim()
            };
        },


        registrarPago: s => {
            exigirEstado(s, E.FIN);

            return {
                estado: E.PAGADA
            };
        }

    };


    function exigirEstado(s, esperado) {
        if (s.estado !== esperado) {
            throw new Error(
                `Transición inválida: la solicitud está "${s.estado}"`
            );
        }
    }


    return {
        E,
        T,
        TASAS_INICIALES,
        validarContratacion,
        validarExpediente,
        calcular,
        mxn,
        dinero
    };

})();
