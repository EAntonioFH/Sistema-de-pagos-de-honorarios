/* =====================================================================
 * DATOS DE DEMOSTRACIÓN
 * Elimina este archivo (y su <script>) cuando exista la BD real.
 * Usa los alias S y D definidos en servicios.js.
 * ===================================================================== */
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
