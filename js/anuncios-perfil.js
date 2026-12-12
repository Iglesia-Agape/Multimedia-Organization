        async function cargarAnunciosDesdeSupabase() {
            const contenedor = document.getElementById('contenedor-anuncios');
            const { data: anuncios } = await supabaseClient.from('anuncios').select('*').order('created_at', { ascending: false });

            // Solo el Líder ve el botón "+" para publicar.
            document.getElementById('boton-crear-anuncio').classList.toggle('hidden', !esLider());

            if (!anuncios || anuncios.length === 0) {
                contenedor.innerHTML = `<p class="text-xs text-gray-500 italic">No hay anuncios recientes.</p>`;
                return;
            }
            contenedor.innerHTML = anuncios.map(a => `
                <div class="border-b border-[#222226] last:border-0 pb-1.5 last:pb-0 relative group/msg">
                    <p class="text-xs text-gray-300 leading-relaxed">${escaparHTML(a.contenido)}</p>
                    ${esLider() ? `<button onclick="eliminarAnuncio('${a.id}')" aria-label="Eliminar anuncio" class="absolute top-0 right-0 text-gray-600 hover:text-rose-400 text-[11px] cursor-pointer transition px-2 py-1">✕</button>` : ''}
                </div>`).join('');
        }

        function abrirModalAnuncio() {
            if (!esLider()) return;
            document.getElementById('anuncio-texto').value = '';
            abrirModal('modal-anuncio');
        }

        function cerrarModalAnuncio() {
            cerrarModal('modal-anuncio');
        }

        async function crearAnuncio() {
            const contenido = document.getElementById('anuncio-texto').value.trim();
            if (!contenido) return mostrarToast('Escribe el anuncio.', 'error');
            const restaurarBoton = botonCargando(document.getElementById('boton-publicar-anuncio'), 'Publicando...');
            try {
                const rAnu = await supabaseClient.from('anuncios').insert([{ contenido }]);
                if (rAnu.error) { mostrarToast('No se pudo publicar el anuncio.', 'error'); return; }
                cerrarModalAnuncio();
                await cargarAnunciosDesdeSupabase();
            } finally {
                restaurarBoton();
            }
        }

        async function eliminarAnuncio(id) {
            if (!esLider()) return;
            if (!await confirmarAccion('¿Eliminar este anuncio?', 'Eliminar')) return;
            await conManejoDeErrores(async () => {
                await sb(supabaseClient.from('anuncios').delete().eq('id', id));
                await cargarAnunciosDesdeSupabase();
                mostrarToast('Anuncio eliminado.', 'exito');
            }, 'No se pudo eliminar el anuncio.');
        }

        function abrirModalMiPerfil() {
            const miPerfil = cacheMiembros.find(m => m.nombre === OPERADOR_ACTUAL);
            if (!miPerfil) return;
            document.getElementById('mi-perfil-error').classList.add('hidden');
            document.getElementById('mi-perfil-nombre').value = miPerfil.nombre;
            document.getElementById('mi-perfil-rol').value = miPerfil.rol;

            // Si ya existe un Líder distinto a mí, no me dejes elegir ese rol.
            const yaHayOtroLider = cacheMiembros.some(m => m.rol === 'Líder' && m.id !== miPerfil.id);
            const optLider = document.getElementById('opt-lider-mi-perfil');
            if (optLider) optLider.style.display = (yaHayOtroLider && miPerfil.rol !== 'Líder') ? 'none' : 'block';

            abrirModal('modal-mi-perfil');
            actualizarEstadoTextoPush();
        }

        async function guardarMiPerfil() {
            const miPerfil = cacheMiembros.find(m => m.nombre === OPERADOR_ACTUAL);
            if (!miPerfil) return;
            const nombre = document.getElementById('mi-perfil-nombre').value.trim();
            const rol = document.getElementById('mi-perfil-rol').value;
            const elError = document.getElementById('mi-perfil-error');
            elError.classList.add('hidden');

            if (!nombre) {
                elError.innerText = 'El nombre no puede estar vacío.';
                elError.classList.remove('hidden');
                return;
            }

            if (cacheMiembros.some(m => m.id !== miPerfil.id && (m.nombre || '').trim().toLowerCase() === nombre.toLowerCase())) {
                elError.innerText = 'Ya existe un miembro con ese nombre.';
                elError.classList.remove('hidden');
                return;
            }
            const restaurarBoton = botonCargando(document.getElementById('boton-guardar-perfil'), 'Guardando...');
            try {
                const { error } = await supabaseClient.from('miembros').update({ nombre, rol }).eq('id', miPerfil.id);
                if (error) {
                    elError.innerText = error.message;
                    elError.classList.remove('hidden');
                    return;
                }

                if (nombre !== miPerfil.nombre) await renombrarMiembroEnTareas(miPerfil.nombre, nombre);
                cerrarModal('modal-mi-perfil');
                await sincronizarMiembrosYSelects();

                // La base puede rechazar el cambio a "Líder" (solo el Líder actual puede nombrar a otro).
                const verificado = cacheMiembros.find(m => m.id === miPerfil.id);
                if (verificado && verificado.rol !== rol) {
                    mostrarToast('El cambio de rol no se aplicó: solo el Líder actual puede asignar el rol de Líder.', 'error');
                }
            } finally {
                restaurarBoton();
            }
        }

        function abrirModalConfiguracion() {
            abrirModal('modal-configuracion');
            renderizarListaConfigMiembros();
            cargarMetricaGeneralEquipo();

            const lider = esLider();
            document.getElementById('acciones-lider-metricas').classList.toggle('hidden', !lider);
            document.getElementById('seccion-auditoria-lider').classList.toggle('hidden', !lider);
            if (lider) cargarTareasEliminadas();
        }

        async function cargarTareasEliminadas() {
            document.getElementById('lista-auditoria-eliminadas').innerHTML = '';
            const btnPurgarTodas = document.getElementById('btn-purgar-todas-eliminadas');
            const contador = document.getElementById('contador-auditoria-eliminadas');

            const { count: totalEliminadas } = await supabaseClient.from('tareas')
                .select('id', { count: 'exact', head: true })
                .eq('eliminada', true);

            const { data: eliminadas } = await supabaseClient.from('tareas')
                .select('id, titulo, eliminada_por, eliminada_en, segmento_id')
                .eq('eliminada', true)
                .order('eliminada_en', { ascending: false })
                .limit(30);

            const lista = document.getElementById('lista-auditoria-eliminadas');
            const total = totalEliminadas || 0;

            if (total === 0) {
                btnPurgarTodas.classList.add('hidden');
                contador.classList.add('hidden');
                lista.innerHTML = `<p class="text-[11px] text-gray-500 text-center py-2">Sin tareas eliminadas.</p>`;
                return;
            }

            btnPurgarTodas.classList.remove('hidden');
            contador.classList.remove('hidden');
            contador.innerText = `(${total}${total > 30 ? ', mostrando 30 recientes' : ''})`;

            lista.innerHTML = eliminadas.map(t => `
                <div class="flex items-center justify-between bg-[#121214] border border-[#222226] rounded-lg p-2">
                    <div class="min-w-0 pr-2">
                        <p class="text-[11px] text-gray-300 truncate">${escaparHTML(t.titulo)}</p>
                        <p class="text-[9px] text-gray-500">Por ${escaparHTML(t.eliminada_por || 'desconocido')} · ${new Date(t.eliminada_en).toLocaleString('es-HN', { dateStyle: 'short', timeStyle: 'short' })}</p>
                    </div>
                    <div class="flex items-center gap-1 shrink-0">
                        <button onclick="restaurarTareaEliminada('${t.id}')" class="text-[10px] text-emerald-400 hover:text-emerald-300 px-2 py-1 cursor-pointer">Restaurar</button>
                        <button onclick="purgarRegistroAuditoria('${t.id}')" title="Borrar este registro permanentemente" class="text-[10px] text-rose-500 hover:text-rose-400 px-1.5 py-1 cursor-pointer">✕</button>
                    </div>
                </div>`).join('');
        }

        async function purgarTodasTareasEliminadas() {
            if (!esLider()) return;
            const { count } = await supabaseClient.from('tareas')
                .select('id', { count: 'exact', head: true })
                .eq('eliminada', true);
            if (!count) return;
            if (!await confirmarAccion(`¿Borrar permanentemente ${count} tarea(s) de la auditoría? Esta acción no se puede deshacer.`, 'Borrar todo')) return;
            await conManejoDeErrores(async () => {
                await sb(supabaseClient.from('tareas').delete().eq('eliminada', true));
                await cargarTareasEliminadas();
                mostrarToast('Auditoría limpiada.', 'exito');
            }, 'No se pudo borrar la auditoría.');
        }

        async function purgarRegistroAuditoria(id) {
            if (!esLider()) return;
            if (!await confirmarAccion('Esto borra el registro de auditoría para siempre (la tarea ya estaba eliminada, esto solo limpia la lista). ¿Continuar?', 'Borrar')) return;
            await conManejoDeErrores(async () => {
                await sb(supabaseClient.from('tareas').delete().eq('id', id));
                await cargarTareasEliminadas();
            }, 'No se pudo borrar el registro.');
        }

        async function restaurarTareaEliminada(id) {
            if (!esLider()) return;
            await conManejoDeErrores(async () => {
                await sb(supabaseClient.from('tareas').update({ eliminada: false, eliminada_por: null, eliminada_en: null }).eq('id', id));
                await cargarTareasEliminadas();
                if (tableroActualId) await cargarColumnasYTasks();
                mostrarToast('Tarea restaurada.', 'exito');
            }, 'No se pudo restaurar la tarea.');
        }

        // Descarga jsPDF solo cuando se necesita. Antes se cargaba en cada visita
        // aunque nadie fuera a exportar el reporte.
