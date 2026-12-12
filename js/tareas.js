
        let tareaIdParaEliminar = null;

        function eliminarTarea(id) {
            const tDOM = document.getElementById(`tarea-${id}`);
            tareaIdParaEliminar = id;
            document.getElementById('texto-tarea-a-eliminar').innerText = tDOM ? `"${tDOM.dataset.titulo}"` : '';
            abrirModal('modal-confirmar-eliminar');
        }

        async function confirmarEliminarTarea() {
            const id = tareaIdParaEliminar;
            if (!id) return;
            const restaurarBoton = botonCargando(document.getElementById('boton-confirmar-eliminar-tarea'), 'Eliminando...');
            try {
                const { error } = await supabaseClient.from('tareas').update({
                    eliminada: true,
                    eliminada_por: OPERADOR_ACTUAL,
                    eliminada_en: new Date().toISOString()
                }).eq('id', id);
                if (error) throw error;

                cerrarModal('modal-confirmar-eliminar');
                tareaIdParaEliminar = null;

                // Solo se quita la tarjeta cuando la base confirmó el borrado.
                const tDOM = document.getElementById(`tarea-${id}`);
                if (tDOM) {
                    tDOM.classList.add('saliendo');
                    setTimeout(() => { tDOM.remove(); }, 150);
                }
                await cargarColumnasYTasks();
                mostrarToast('Tarea eliminada.', 'exito');
            } catch (err) {
                console.error(err);
                mostrarToast('No se pudo eliminar la tarea. Intenta de nuevo.', 'error');
            } finally {
                restaurarBoton();
            }
        }

        // Vacía las tareas finalizadas SOLO del área (espacio) que se está viendo.
        // Usa el mismo borrado suave que el botón ✕ de cada tarjeta: quedan en la auditoría
        // y el Líder puede restaurarlas desde ahí.
        async function vaciarFinalizadasDelArea(segmentoId, cantidad) {
            const area = tableroActualTitulo || 'esta área';
            if (!await confirmarAccion(`¿Vaciar las ${cantidad} tarea(s) finalizadas de "${area}"? Solo afecta esta área y quedan en la auditoría, donde el Líder puede restaurarlas.`, 'Vaciar finalizadas')) return;
            await conManejoDeErrores(async () => {
                const idsVisibles = Array.from(document.querySelectorAll(`[data-columna-id="${segmentoId}"] [id^="tarea-"]`)).map(el => el.dataset.id);
                if (!idsVisibles.length) return;
                const { error } = await supabaseClient.from('tareas').update({
                    eliminada: true,
                    eliminada_por: OPERADOR_ACTUAL,
                    eliminada_en: new Date().toISOString()
                }).in('id', idsVisibles).eq('segmento_id', segmentoId).eq('eliminada', false).eq('archivada', false);
                if (error) throw error;
                await cargarColumnasYTasks();
                mostrarToast(`Se vaciaron las tareas finalizadas de "${area}".`, 'exito');
            }, 'No se pudieron vaciar las tareas finalizadas.');
        }

        async function inicializarColumnasEspacio() {
            const { data: existentes } = await supabaseClient.from('segmentos').select('id').eq('tablero_id', tableroActualId).limit(1);
            if (existentes && existentes.length > 0) {
                await cargarColumnasYTasks();
                return;
            }
            await supabaseClient.from('segmentos').insert([
                { tablero_id: tableroActualId, nombre: "📋 Por Hacer", posicion: 1 },
                { tablero_id: tableroActualId, nombre: "🎬 En Proceso", posicion: 2 },
                { tablero_id: tableroActualId, nombre: "🚀 Finalizado", posicion: 3 }
            ]);
            await cargarColumnasYTasks();
        }

        function llenarSelectorEstado(segIdSeleccionado) {
            const select = document.getElementById('form-segmento-id');
            select.innerHTML = cacheSegmentosActuales.map(s =>
                `<option value="${s.id}" ${s.id === segIdSeleccionado ? 'selected' : ''}>${escaparHTML(s.nombre)}</option>`
            ).join('');
        }

        function abrirModalTarea(segId) {
            document.getElementById('form-tarea-id').value = '';
            llenarSelectorEstado(segId);
            document.getElementById('form-titulo').value = '';
            document.getElementById('form-prioridad').value = 'Media';
            document.getElementById('form-miniatura').value = '';
            document.getElementById('form-miniatura-archivo').value = '';
            document.getElementById('miniatura-estado').innerText = '';
            document.getElementById('miniatura-preview').classList.add('hidden');
            document.getElementById('form-fecha').value = '';
            responsablesSeleccionados = [];
            document.getElementById('panel-selector-responsables').classList.add('hidden');
            document.getElementById('texto-btn-selector-responsables').innerText = '＋ Asignar personas';
            renderizarChipsResponsables();
            renderizarPanelSelectorResponsables();
            document.getElementById('modal-tarea-titulo-header').innerText = '📝 Nueva Asignación';
            document.getElementById('boton-guardar-tarea').innerText = '🚀 Desplegar Asignación';
            document.getElementById('seccion-comentarios-tarea').classList.add('hidden');
            abrirModal('modal-tarea');
        }

        function abrirModalEditarTarea(e, id) {
            e.stopPropagation();
            const card = document.getElementById(`tarea-${id}`);
            if (!card) return;
            const d = card.dataset;

            document.getElementById('form-tarea-id').value = d.id;
            llenarSelectorEstado(d.segmentoId);
            document.getElementById('form-titulo').value = d.titulo;
            document.getElementById('form-prioridad').value = d.prioridad;
            let listaResp = [];
            if (d.responsables) { try { listaResp = JSON.parse(d.responsables); } catch (err) { listaResp = []; } }
            if (!listaResp.length && d.responsable) listaResp = d.responsable.split(',').map(s => s.trim()).filter(Boolean);
            responsablesSeleccionados = listaResp;
            document.getElementById('panel-selector-responsables').classList.add('hidden');
            document.getElementById('texto-btn-selector-responsables').innerText = '＋ Asignar personas';
            renderizarChipsResponsables();
            renderizarPanelSelectorResponsables();
            document.getElementById('form-fecha').value = d.fecha;
            document.getElementById('form-miniatura').value = d.miniatura;
            document.getElementById('form-miniatura-archivo').value = '';
            document.getElementById('miniatura-estado').innerText = '';
            const preview = document.getElementById('miniatura-preview');
            if (d.miniatura) { preview.src = d.miniatura; preview.classList.remove('hidden'); }
            else { preview.classList.add('hidden'); }
            document.getElementById('modal-tarea-titulo-header').innerText = '✏️ Editar Asignación';
            document.getElementById('boton-guardar-tarea').innerText = '💾 Guardar Cambios';
            document.getElementById('seccion-comentarios-tarea').classList.remove('hidden');
            document.getElementById('input-nuevo-comentario').value = '';
            cargarComentariosTarea(d.id);
            abrirModal('modal-tarea');
        }

        // Sube la imagen elegida al bucket "miniaturas" de Supabase Storage y guarda la URL pública.
        async function subirMiniatura(event) {
            const input = event.target;
            const archivo = input.files[0];
            if (!archivo) return;
            const estado = document.getElementById('miniatura-estado');

            if (!archivo.type.startsWith('image/')) {
                estado.innerText = '⚠️ Solo se permiten archivos de imagen.';
                input.value = '';
                return;
            }
            if (archivo.size > 5 * 1024 * 1024) {
                estado.innerText = '⚠️ La imagen es muy grande (máx. 5MB).';
                input.value = '';
                return;
            }

            input.disabled = true;
            estado.innerText = 'Subiendo imagen...';
            try {
                const nombreArchivo = `tareas/${Date.now()}_${archivo.name.replace(/[^a-zA-Z0-9.]/g, '_')}`;
                const { error } = await supabaseClient.storage.from('miniaturas').upload(nombreArchivo, archivo);
                if (error) throw error;

                const { data: urlData } = supabaseClient.storage.from('miniaturas').getPublicUrl(nombreArchivo);
                document.getElementById('form-miniatura').value = urlData.publicUrl;

                const preview = document.getElementById('miniatura-preview');
                preview.src = urlData.publicUrl;
                preview.classList.remove('hidden');
                estado.innerText = '✅ Imagen lista';
            } catch (err) {
                console.error(err);
                estado.innerText = '⚠️ No se pudo subir la imagen. Intenta de nuevo.';
                mostrarToast('No se pudo subir la imagen.', 'error');
            } finally {
                // Se limpia el campo para poder elegir el mismo archivo otra vez.
                input.disabled = false;
                input.value = '';
            }
        }

        function cerrarModalTarea() { cerrarModal('modal-tarea'); document.getElementById('form-titulo').value = ''; }

        // --- Comentarios de tarea ---
        async function cargarComentariosTarea(tareaId) {
            const lista = document.getElementById('lista-comentarios-tarea');
            lista.innerHTML = `<p class="text-[10px] text-gray-600 text-center py-2">Cargando...</p>`;
            // La tabla usa "creado_en", no "created_at". Con el nombre equivocado
            // la consulta fallaba y la lista siempre salía vacía.
            const { data: comentarios } = await supabaseClient.from('comentarios_tarea')
                .select('*').eq('tarea_id', tareaId).order('creado_en', { ascending: true });

            if (!comentarios || !comentarios.length) {
                lista.innerHTML = `<p class="text-[10px] text-gray-600 text-center py-2">Sin comentarios todavía.</p>`;
                return;
            }
            lista.innerHTML = comentarios.map(c => `
                <div class="bg-[#1c1c21] border border-[#26262b] rounded-lg px-2.5 py-1.5">
                    <div class="flex items-center gap-1.5 mb-0.5">
                        <span class="w-4 h-4 rounded-full ${colorAvatar(c.autor)} flex items-center justify-center text-[7px] font-bold text-white shrink-0">${inicialesDe(c.autor)}</span>
                        <span class="text-[10px] font-semibold text-gray-300">${escaparHTML(c.autor)}</span>
                        <span class="text-[9px] text-gray-600">${new Date(c.creado_en).toLocaleString('es-HN', { dateStyle: 'short', timeStyle: 'short' })}</span>
                    </div>
                    <p class="text-xs text-gray-300 leading-snug break-words">${escaparHTML(c.texto)}</p>
                </div>`).join('');
            lista.scrollTop = lista.scrollHeight;
        }

        async function enviarComentarioTarea() {
            const tareaId = document.getElementById('form-tarea-id').value;
            const input = document.getElementById('input-nuevo-comentario');
            const texto = input.value.trim();
            if (!tareaId || !texto) return;

            input.value = '';
            const rCom = await supabaseClient.from('comentarios_tarea').insert([{ tarea_id: tareaId, autor: OPERADOR_ACTUAL, texto }]);
            if (rCom.error) { input.value = texto; mostrarToast('No se pudo enviar el comentario.', 'error'); return; }
            input.value = '';
            await cargarComentariosTarea(tareaId);

            // Notifica a los demás responsables de la tarea (no a quien escribió el comentario)
            const card = document.getElementById(`tarea-${tareaId}`);
            if (card) {
                let listaResp = [];
                if (card.dataset.responsables) { try { listaResp = JSON.parse(card.dataset.responsables); } catch (err) { listaResp = []; } }
                const destinatarios = listaResp.filter(n => n !== OPERADOR_ACTUAL);
                for (const nombre of destinatarios) {
                    const miembro = cacheMiembros.find(m => m.nombre === nombre);
                    if (miembro && miembro.user_id) {
                        await supabaseClient.from('notificaciones').insert([{
                            miembro_user_id: miembro.user_id,
                            tarea_id: tareaId,
                            tarea_titulo: card.dataset.titulo,
                            tipo: 'comentario'
                        }]);
                        enviarPushANotificacion(miembro.user_id, 'Nuevo comentario', `${OPERADOR_ACTUAL}: "${texto}" en "${card.dataset.titulo}"`);
                    }
                }
            }
        }

        async function guardarTarea() {
            const tareaId = document.getElementById('form-tarea-id').value;
            const segId = document.getElementById('form-segmento-id').value;
            const titulo = document.getElementById('form-titulo').value.trim();
            const prioridad = document.getElementById('form-prioridad').value;
            const mini = document.getElementById('form-miniatura').value;
            const fecha = document.getElementById('form-fecha').value;

            if(!titulo) return mostrarToast("Escribe un título.", "error");
            if(!responsablesSeleccionados.length) return mostrarToast("Asigna al menos una persona responsable.", "error");

            const restaurarBoton = botonCargando(document.getElementById('boton-guardar-tarea'), 'Guardando...');

            const listaResp = responsablesSeleccionados.slice();
            const datosTarea = { segmento_id: segId, titulo, prioridad, responsables: listaResp, responsable: listaResp.join(', '), miniatura_url: mini || null, fecha_entrega: fecha || null };

            if (!tareaId) {
                datosTarea.creado_por = OPERADOR_ACTUAL;
                // La tarea nueva se coloca al final de su columna.
                const posiciones = Array.from(cacheTareasPorId.values())
                    .filter(t => t.segmento_id === segId)
                    .map(t => Number(t.posicion) || 0);
                datosTarea.posicion = Math.max(0, ...posiciones) + 1;
            }

            try {
                let nuevosParaNotificar = listaResp.filter(n => n !== OPERADOR_ACTUAL);

                if (tareaId) {
                    // Modo edición: notifica solo a las personas recién agregadas (no a las que ya estaban).
                    const card = document.getElementById(`tarea-${tareaId}`);
                    let responsablesAnteriores = [];
                    if (card && card.dataset.responsables) {
                        try { responsablesAnteriores = JSON.parse(card.dataset.responsables); } catch (err) { responsablesAnteriores = []; }
                    }
                    nuevosParaNotificar = listaResp.filter(n => !responsablesAnteriores.includes(n) && n !== OPERADOR_ACTUAL);

                    const rUp = await supabaseClient.from('tareas').update(datosTarea).eq('id', tareaId);
                    if (rUp.error) { mostrarToast('No se pudo guardar la tarea.', 'error'); return; }

                    for (const nombre of nuevosParaNotificar) {
                        const miembro = cacheMiembros.find(m => m.nombre === nombre);
                        if (miembro && miembro.user_id) {
                            await supabaseClient.from('notificaciones').insert([{
                                miembro_user_id: miembro.user_id,
                                tarea_id: tareaId,
                                tarea_titulo: titulo
                            }]);
                            enviarPushANotificacion(miembro.user_id, 'Nueva tarea asignada', titulo);
                        }
                    }
                } else {
                    // Modo creación
                    const { data: nuevaTarea, error: errIns } = await supabaseClient.from('tareas').insert([datosTarea]).select();
                    if (errIns) { mostrarToast('No se pudo crear la tarea.', 'error'); return; }
                    if (nuevaTarea && nuevaTarea[0]) {
                        for (const nombre of nuevosParaNotificar) {
                            const miembro = cacheMiembros.find(m => m.nombre === nombre);
                            if (miembro && miembro.user_id) {
                                await supabaseClient.from('notificaciones').insert([{
                                    miembro_user_id: miembro.user_id,
                                    tarea_id: nuevaTarea[0].id,
                                    tarea_titulo: titulo
                                }]);
                                enviarPushANotificacion(miembro.user_id, 'Nueva tarea asignada', titulo);
                            }
                        }
                    }
                }

                cerrarModalTarea();
                await cargarColumnasYTasks();
            } finally {
                restaurarBoton();
            }
        }

        function abrirModalEspacio() { abrirModal('modal-espacio'); }
        function cerrarModalEspacio() { cerrarModal('modal-espacio'); document.getElementById('espacio-titulo').value = ''; }
        
        async function guardarEspacio() {
            const titulo = document.getElementById('espacio-titulo').value.trim();
            if(!titulo) return mostrarToast("Escribe el nombre del espacio", "error");
            const restaurarBoton = botonCargando(document.getElementById('boton-guardar-espacio'), 'Creando...');
            try {
                const { data, error } = await supabaseClient.from('tableros').insert([{ titulo, descripcion: `Mesa para ${titulo}` }]).select();
                if (error) throw error;
                cerrarModalEspacio();
                if(data && data[0]) tableroActualId = data[0].id;
                await refrescarTableroActivo();
                mostrarToast('Espacio creado.', 'exito');
            } catch (err) {
                console.error(err);
                mostrarToast('No se pudo crear el espacio. Intenta de nuevo.', 'error');
            } finally {
                restaurarBoton();
            }
        }

        function buscarTareas(texto) {
            textoBusquedaActual = texto;
            const q = texto.trim().toLowerCase();
            document.querySelectorAll('[id^="tarea-"]').forEach(card => {
                const titulo = (card.dataset.titulo || '').toLowerCase();
                const responsables = (card.dataset.responsable || '').toLowerCase();
                card.style.display = (!q || titulo.includes(q) || responsables.includes(q)) ? '' : 'none';
            });

            // El número del encabezado debe mostrar solo las tarjetas visibles.
            // Se toca únicamente el contador para no borrar las tarjetas ocultas.
            document.querySelectorAll('[data-columna-id]').forEach(col => {
                const lista = col.querySelector('.lista-tareas-contenedor');
                const contador = col.querySelector('span.rounded-full');
                if (!lista || !contador) return;
                const visibles = Array.from(lista.querySelectorAll('[id^="tarea-"]'))
                    .filter(el => el.style.display !== 'none').length;
                contador.innerText = visibles;
            });
        }

        function cambiarFiltro(tipo) {
            filtroActual = tipo;
            document.getElementById('filtro-todo').className = tipo === 'todo' ? "px-3 py-1.5 font-medium rounded-md bg-[#222226] text-indigo-400 shadow-sm cursor-pointer transition" : "px-3 py-1.5 font-medium rounded-md text-gray-400 hover:text-white cursor-pointer transition";
            document.getElementById('filtro-asignados').className = tipo === 'asignados' ? "px-3 py-1.5 font-medium rounded-md bg-[#222226] text-indigo-400 shadow-sm cursor-pointer transition" : "px-3 py-1.5 font-medium rounded-md text-gray-400 hover:text-white cursor-pointer transition";
            document.getElementById('filtro-todo').setAttribute('aria-pressed', String(tipo === 'todo'));
            document.getElementById('filtro-asignados').setAttribute('aria-pressed', String(tipo === 'asignados'));
            cargarColumnasYTasks();
        }
