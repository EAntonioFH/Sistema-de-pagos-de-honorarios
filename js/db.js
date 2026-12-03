/* ===== CAPA DE DATOS (puerto de persistencia) =====
   Hoy usa localStorage para poder probar. Para conectar la BD real,
   reemplaza SOLO el cuerpo de estas funciones por fetch('/api/...').
   El resto del sistema no conoce el medio de almacenamiento. */

const Db = (() => {

    const P = 'hon_';

    const leer = c =>
        JSON.parse(localStorage.getItem(P + c) || '[]');

    const guardar = (c, d) =>
        localStorage.setItem(P + c, JSON.stringify(d));

    const SOLO_INSERTAR = ['bitacora'];

    const SEPARADAS = ['acuerdos'];


    return {

        async listar(col, filtro = () => true) {
            return leer(col).filter(filtro);
        },


        async obtener(col, id) {
            return leer(col).find(x => x.id === id) || null;
        },


        async insertar(col, obj) {
            const d = leer(col);

            obj.id = obj.id || crypto.randomUUID();

            d.push(obj);

            guardar(col, d);

            return obj;
        },


        async actualizar(col, id, cambios, versionEsperada) {
            if (SOLO_INSERTAR.includes(col)) {
                throw new Error('Colección append-only');
            }

            const d = leer(col);
            const i = d.findIndex(x => x.id === id);

            if (i < 0) {
                throw new Error('No existe el registro');
            }

            if (
                versionEsperada !== undefined &&
                d[i].version !== versionEsperada
            ) {
                throw new Error(
                    'Conflicto de versión (bloqueo optimista)'
                );
            }

            d[i] = {
                ...d[i],
                ...cambios,
                version: (d[i].version || 0) + 1
            };

            guardar(col, d);

            return d[i];
        },


        async eliminar(col, id) {
            if (SOLO_INSERTAR.includes(col)) {
                throw new Error('Colección append-only');
            }

            guardar(
                col,
                leer(col).filter(x => x.id !== id)
            );
        },


        acuerdos: {

            porContratacion: async cid =>
                (
                    leer('acuerdos').find(
                        a => a.contratacionId === cid
                    ) || null
                ),


            guardar: async (cid, monto) => {
                const d = leer('acuerdos').filter(
                    a => a.contratacionId !== cid
                );

                d.push({
                    id: crypto.randomUUID(),
                    contratacionId: cid,
                    monto
                });

                guardar('acuerdos', d);
            }

        },


        vacia: () =>
            localStorage.getItem(P + 'usuarios') === null

    };

})();
