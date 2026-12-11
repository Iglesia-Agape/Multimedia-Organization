        let debounceTareas = null;
        let cargarColumnasToken = 0;
        let cargarColumnasEnCurso = false;
        let cargarColumnasCola = false;
        let suprimirRealtimeTareasHasta = 0;

        function normalizarClaveColumna(nombre) {
            return (nombre || '')
                .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
                .replace(/[^\p{L}\p{N}\s]/gu, '')
                .trim()
                .toLowerCase();
        }

        // Nombre de una columna que cuenta como "terminada".
        // Un solo lugar para cambiarlo: antes la misma expresión estaba repetida 8 veces.
        const RE_COLUMNA_FINAL = /(finalizado|listo|terminado)/;
        function esNombreFinal(nombre) {
            return RE_COLUMNA_FINAL.test(String(nombre || '').toLowerCase());
        }
        function esColumnaFinal(col) {
            return !!col && esNombreFinal(col.nombre);
        }

        function deduplicarSegmentos(segmentsRaw) {
            const porClave = new Map();
            for (const s of (segmentsRaw || [])) {
                const clave = normalizarClaveColumna(s.nombre);
                if (!clave) continue;
                const existente = porClave.get(clave);
                if (!existente || s.posicion < existente.posicion) porClave.set(clave, s);
            }
            return Array.from(porClave.values()).sort((a, b) => a.posicion - b.posicion);
        }

        async function cargarColumnasYTasks() {
            if (!tableroActualId) return;
            if (cargarColumnasEnCurso) {
                cargarColumnasCola = true;
                return;
            }
            cargarColumnasEnCurso = true;
            try {
                do {
                    cargarColumnasCola = false;
                    await ejecutarCargaColumnasYTasks();
                } while (cargarColumnasCola);
            } finally {
                cargarColumnasEnCurso = false;
            }
        }
        async function refrescarMiembrosSinRecargar() {
            await sincronizarMiembrosYSelects();
            renderizarListaConfigMiembros();
            verificarLiderEnRegistro();
        }
        function configurarRealtime(session) {
            if (canalRealtime) supabaseClient.removeChannel(canalRealtime);
            if (canalPresencia) supabaseClient.removeChannel(canalPresencia);
            const userId = session?.user?.id;

            // Canal de presencia: detecta quién está conectado a la app en este momento.
            canalPresencia = supabaseClient.channel('presencia-equipo', { config: { presence: { key: userId } } });
            canalPresencia.on('presence', { event: 'sync' }, () => {
                usuariosEnLinea = new Set(Object.keys(canalPresencia.presenceState()));
                renderizarListaConfigMiembros();
            });
            canalPresencia.subscribe(async (status) => {
                if (status === 'SUBSCRIBED') await canalPresencia.track({ en_linea_desde: new Date().toISOString() });
            });

            canalRealtime = supabaseClient
                .channel('cambios-en-vivo')
                .on('postgres_changes', { event: '*', schema: 'public', table: 'tareas' }, () => {
                    if (Date.now() < suprimirRealtimeTareasHasta) return;
                    clearTimeout(debounceTareas);
                    debounceTareas = setTimeout(() => {
                        if (tableroActualId) cargarColumnasYTasks();
                        // Si el modal de configuración está abierto, sus secciones de
                        // auditoría y métricas generales también dependen de la tabla
                        // "tareas" y deben refrescarse aunque no haya tablero activo visible.
                        const modalConfig = document.getElementById('modal-configuracion');
                        if (modalConfig && modalConfig.classList.contains('modal-visible')) {
                            cargarMetricaGeneralEquipo();
                            if (esLider()) cargarTareasEliminadas();
                        }
                    }, 300);
                })
                .on('postgres_changes', { event: '*', schema: 'public', table: 'segmentos' }, () => {
                    if (Date.now() < suprimirRealtimeTareasHasta) return;
                    clearTimeout(debounceTareas);
                    debounceTareas = setTimeout(() => { if (tableroActualId) cargarColumnasYTasks(); }, 300);
                })
                .on('postgres_changes', { event: '*', schema: 'public', table: 'tableros' }, () => {
                    cargarEspaciosDeTrabajo();
                })
                .on('postgres_changes', { event: '*', schema: 'public', table: 'anuncios' }, () => {
                    cargarAnunciosDesdeSupabase();
                })
                .on('postgres_changes', { event: '*', schema: 'public', table: 'eventos' }, () => {
                    if (!document.getElementById('vista-calendario').classList.contains('hidden')) renderizarCalendario();
                })
                .on('postgres_changes', { event: '*', schema: 'public', table: 'miembros' }, () => {
                    refrescarMiembrosSinRecargar();
                })
                .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notificaciones', filter: `miembro_user_id=eq.${userId}` }, () => {
                    cargarNotificaciones();
                })
                .subscribe((status) => {
                    if (status === 'SUBSCRIBED') suprimirRealtimeTareasHasta = Date.now() + 1000;
                });
        }

        // Función para controlar la visibilidad del rol Líder
        function verificarRolLider() {
            const yaExisteLider = cacheMiembros.some(m => m.rol === 'Líder');
            const optLider = document.getElementById('opt-lider');
            if (optLider) {
                optLider.style.display = yaExisteLider ? 'none' : 'block';
            }
        }

        async function sincronizarMiembrosYSelects(session) {
            let { data: miembros } = await supabaseClient.from('miembros').select('*').order('nombre', { ascending: true });

            cacheMiembros = miembros || [];

            const sesionActual = session || (await supabaseClient.auth.getSession()).data.session;
            const userId = sesionActual?.user?.id;
            let miPerfil = cacheMiembros.find(m => m.user_id === userId);
            if (!miPerfil && sesionActual?.user?.email) {
                const correoSesion = sesionActual.user.email.toLowerCase();
                const previo = cacheMiembros.find(m => !m.user_id && (m.correo || '').toLowerCase() === correoSesion);
                if (previo) {
                    const { data: vinculado, error: errVinculo } = await supabaseClient.from('miembros').update({ user_id: userId }).eq('id', previo.id).select();
                    if (!errVinculo && vinculado && vinculado[0]) { Object.assign(previo, vinculado[0]); miPerfil = previo; }
                }
            }

            // Primera vez que esta persona inicia sesión con éxito: aún no tiene fila en "miembros".
            // La creamos ahora, ya autenticada, usando los datos que guardó al registrarse.
            if (!miPerfil && sesionActual?.user) {
                const meta = sesionActual.user.user_metadata || {};
                const nombreNuevo = meta.nombre || sesionActual.user.email;
                const rolNuevo = meta.rol || 'Diseño gráfico';
                const { data: creado, error: errorCreado } = await supabaseClient.from('miembros')
                    .insert([{ nombre: nombreNuevo, correo: sesionActual.user.email, rol: rolNuevo, user_id: userId }])
                    .select();
                if (errorCreado) {
                    console.error('No se pudo crear el perfil en miembros:', errorCreado);
                }
                if (creado && creado[0]) {
                    cacheMiembros.push(creado[0]);
                    miPerfil = creado[0];
                }
            }

            if (miPerfil && miPerfil.activo === false) {
                accesoRemovido = true;
                mostrarToast('Tu acceso a esta app fue removido por el Líder. Si crees que es un error, contáctalo.', 'error');
                await supabaseClient.auth.signOut();
                return;
            }

            if (miPerfil) {
                OPERADOR_ACTUAL = miPerfil.nombre;
                document.getElementById('usuario-nombre').innerText = miPerfil.nombre;
                document.getElementById('usuario-rol').innerText = miPerfil.rol;
                document.getElementById('usuario-iniciales').innerText = miPerfil.nombre.split(' ').map(p => p[0]).join('').slice(0, 2).toUpperCase();
            }

            verificarRolLider();
        }

        function renderizarListaConfigMiembros() {
            verificarRolLider();
            const yoSoyLider = cacheMiembros.some(m => m.nombre === OPERADOR_ACTUAL && m.rol === 'Líder');
            const container = document.getElementById('lista-config-miembros');
            if (!container) return;
            container.innerHTML = cacheMiembros.map(m => {
                const enLinea = m.user_id && usuariosEnLinea.has(m.user_id);
                return `
                <div class="flex items-center justify-between p-3 bg-[#1c1c21] border border-[#222226] rounded-lg ${m.activo === false ? 'opacity-50' : ''}">
                    <div class="min-w-0 flex-1 pr-2">
                        <p class="text-sm font-semibold text-gray-200 truncate flex items-center gap-1.5">
                            <span class="w-2 h-2 rounded-full shrink-0 ${enLinea ? 'bg-emerald-400' : 'bg-gray-600'}" title="${enLinea ? 'En línea' : 'Desconectado'}"></span>
                            ${escaparHTML(m.nombre)} ${m.activo === false ? '<span class="text-[10px] text-rose-400">(removido)</span>' : ''}
                        </p>
                        <p class="text-xs text-gray-400 font-mono truncate">${escaparHTML(m.correo || 'Sin correo')}</p>
                        <p class="text-[11px] ${enLinea ? 'text-emerald-400' : 'text-indigo-400'} mt-0.5">${enLinea ? '🟢 Activo ahora · ' : ''}${escaparHTML(m.rol)}</p>
                    </div>
                    <div>
                        ${m.nombre === OPERADOR_ACTUAL ? '<span class="text-[10px] text-indigo-400 bg-indigo-500/10 px-2 py-0.5 rounded font-bold">Tú</span>' :
                          !yoSoyLider ? '' :
                          m.activo === false ? `<button onclick="reactivarMiembroEquipo('${m.id}')" class="text-gray-500 hover:text-emerald-400 text-xs px-2 py-1 cursor-pointer transition">Reactivar</button>` :
                          `<button onclick="removerMiembroEquipo('${m.id}')" class="text-gray-600 hover:text-rose-500 text-sm px-2 py-1 cursor-pointer transition">✕</button>`}
                    </div>
                </div>`;
            }).join('');
        }

        // --- El resto de tus funciones originales permanecen sin cambios ---
        function esLider() {
            return cacheMiembros.some(m => m.nombre === OPERADOR_ACTUAL && m.rol === 'Líder');
        }

