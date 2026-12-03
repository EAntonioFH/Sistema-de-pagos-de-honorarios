/* ===== MÓDULO DE SEGURIDAD (transversal) =====
   Versión escolar: lista para endurecerse después (ver TODO). */

const Seguridad = (() => {

    const PERMISOS = {
        empleado: [
            'tramite.crear',
            'tramite.ver'
        ],

        jefe: [
            'contratacion.crear',
            'contratacion.ver',
            'flujo.nivel1',
            'reportes.area'
        ],

        rh: [
            'contratacion.ver',
            'contratacion.monto',
            'reportes.area'
        ],

        finanzas: [
            'flujo.nivel2',
            'fiscal.editar',
            'pagos.registrar',
            'reportes.todo'
        ],

        directivos: [
            'reportes.todo'
        ]
    };

    const MAX_INTENTOS = 3;
    const BLOQUEO_MS = 60000;

    let sesion = JSON.parse(
        sessionStorage.getItem('hon_sesion') || 'null'
    );


    async function hash(texto) {
        const b = await crypto.subtle.digest(
            'SHA-256',
            new TextEncoder().encode(texto)
        );

        return [...new Uint8Array(b)]
            .map(x => x.toString(16).padStart(2, '0'))
            .join('');
    }


    const cifrar = t => btoa(t);

    const descifrar = t => atob(t);

    const enmascarar = t =>
        t
            ? '*'.repeat(Math.max(0, t.length - 4)) + t.slice(-4)
            : '';


    async function login(correo, password) {
        const bloq = JSON.parse(
            localStorage.getItem('hon_bloq_' + correo) ||
            '{"n":0,"hasta":0}'
        );

        if (Date.now() < bloq.hasta) {
            throw new Error(
                'Cuenta bloqueada temporalmente. Intenta en un minuto.'
            );
        }

        const [u] = await Db.listar(
            'usuarios',
            x => x.correo === correo.trim().toLowerCase()
        );

        if (!u || u.hash !== await hash(password)) {
            bloq.n++;

            if (bloq.n >= MAX_INTENTOS) {
                bloq.hasta = Date.now() + BLOQUEO_MS;
                bloq.n = 0;
            }

            localStorage.setItem(
                'hon_bloq_' + correo,
                JSON.stringify(bloq)
            );

            throw new Error('Credenciales incorrectas');
        }

        localStorage.removeItem('hon_bloq_' + correo);

        sesion = {
            id: u.id,
            nombre: u.nombre,
            rol: u.rol,
            area: u.area,
            token: crypto.randomUUID()
        };

        sessionStorage.setItem(
            'hon_sesion',
            JSON.stringify(sesion)
        );

        return sesion;
    }


    const logout = () => {
        sesion = null;
        sessionStorage.removeItem('hon_sesion');
    };


    const usuario = () => sesion;


    const puede = p =>
        !!sesion &&
        (PERMISOS[sesion.rol] || []).includes(p);


    const exigir = p => {
        if (!puede(p)) {
            throw new Error(
                '403: no tienes permiso para esta acción'
            );
        }
    };


    const pertenece = r =>
        !sesion
            ? false
            : sesion.rol === 'empleado'
                ? r.empleadoId === sesion.id
                : sesion.rol === 'jefe'
                    ? r.area === sesion.area
                    : true;


    const validarArchivo = f => {
        if (!f) {
            throw new Error('Adjunta el documento');
        }

        if (f.size > 5 * 1024 * 1024) {
            throw new Error('El archivo excede 5 MB');
        }

        if (
            !/\.(pdf|jpe?g|png)$/i.test(f.name) ||
            !/(pdf|jpeg|png)/.test(f.type)
        ) {
            throw new Error('Tipo de archivo no permitido');
        }
    };


    const sanitizar = t =>
        String(t ?? '').replace(
            /[&<>"']/g,
            c => ({
                '&': '&amp;',
                '<': '&lt;',
                '>': '&gt;',
                '"': '&quot;',
                "'": '&#39;'
            }[c])
        );


    return {
        hash,
        cifrar,
        descifrar,
        enmascarar,
        login,
        logout,
        usuario,
        puede,
        exigir,
        pertenece,
        validarArchivo,
        sanitizar,
        PERMISOS
    };

})();
