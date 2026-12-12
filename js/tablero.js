        // =========================================================================
        // FASE 1: Carga eficiente del tablero
        // Antes: 1 query de segmentos + (1 query de tareas + 1 query de conteo) POR columna.
        // Con 5 columnas eso eran ~9-11 round-trips a Supabase solo para pintar el tablero.
        // Ahora: 1 query de segmentos + 1 query de tareas activas (todo el tablero) +
        // 1 query agregada de conteo para el crédito de finalizadas eliminadas = 3 queries fijas,
        // sin importar cuántas columnas tenga el tablero.
        // El sistema de tokens/cancelación y la deduplicación de segmentos se mantienen igual.
        // =========================================================================
        async function ejecutarCargaColumnasYTasks() {
            if (!tableroActualId) return;
            const token = ++cargarColumnasToken;
            const contenedor = document.getElementById('tablero-columnas');
            if (!contenedor) return;
            const tableroId = tableroActualId;
            let totalPorHacer = 0, totalEnProceso = 0, totalFinalizado = 0, totalVencidas = 0, totalProximas = 0, totalGeneral = 0;
            const hoy = new Date();

            let { data: segmentsRaw } = await supabaseClient.from('segmentos').select('*').eq('tablero_id', tableroId).order('posicion', { ascending: true });
            if (token !== cargarColumnasToken || tableroActualId !== tableroId) return;

            const segments = deduplicarSegmentos(segmentsRaw);
            cacheSegmentosActuales = segments;

            if (segments.length === 0) {
                contenedor.innerHTML = `
                    <div class="text-center py-12 px-4 border-2 border-dashed border-[#222226] rounded-xl max-w-sm mx-auto mt-6">
                        <p class="text-gray-500 text-xs mb-3">Este espacio no tiene columnas todavía.</p>
                        <button onclick="inicializarColumnasEspacio()" class="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white font-medium text-xs rounded-lg transition cursor-pointer">
                            ✨ Inicializar Pipeline
                        </button>
                    </div>`;
                actualizarMetricas(0,0,0,0,0,0);
                return;
            }

            const idsSegmentos = segments.map(s => s.id);
            const idsFinalizado = segments.filter(col => esColumnaFinal(col)).map(s => s.id);

            // Una sola query para TODAS las tareas activas del tablero (todas las columnas a la vez)
            let queryTareas = supabaseClient.from('tareas').select('*')
                .in('segmento_id', idsSegmentos).eq('eliminada', false).eq('archivada', false);
            // El filtro "asignados" se aplica en memoria (soporta tareas antiguas con solo el campo "responsable").
            const { data: tareasCrudas } = await queryTareas.order('posicion', { ascending: true });
            const tareasRaw = filtroActual === 'asignados' ? (tareasCrudas || []).filter(t => listaResponsablesDe(t).includes(OPERADOR_ACTUAL)) : tareasCrudas;
            if (token !== cargarColumnasToken || tableroActualId !== tableroId) return;

            // Una sola query agregada para el crédito de tareas finalizadas que ya fueron borradas
            if (idsFinalizado.length > 0) {
                let queryCredito = supabaseClient.from('tareas').select('id', { count: 'exact', head: true })
                    .in('segmento_id', idsFinalizado).eq('eliminada', true).eq('archivada', false);
                if (filtroActual === 'asignados') queryCredito = queryCredito.contains('responsables', [OPERADOR_ACTUAL]);
                const { count } = await queryCredito;
                if (token !== cargarColumnasToken || tableroActualId !== tableroId) return;
                totalFinalizado += count || 0;
                totalGeneral += count || 0;
            }

            // Agrupa las tareas ya cargadas por columna (en memoria, sin más viajes a la red)
            cacheTareasPorId.clear();
            const tareasPorColumna = {};
            (tareasRaw || []).forEach(t => {
                cacheTareasPorId.set(t.id, t);
                if (!tareasPorColumna[t.segmento_id]) tareasPorColumna[t.segmento_id] = [];
                tareasPorColumna[t.segmento_id].push(t);
            });

            let htmlColumnas = '';

            for (const col of segments) {
                const esFin = esColumnaFinal(col);
                const esPro = (col.nombre || '').toLowerCase().match(/(proceso|haciendo)/);
                const esHac = (col.nombre || '').toLowerCase().match(/(hacer|pendiente)/);

                const tasksRaw = tareasPorColumna[col.id] || [];
                let tasks;
                if (esFin) {
                    // En "Finalizado" agrupamos por miembro responsable, así las tareas de
                    // una misma persona quedan seguidas en vez de mezcladas entre todos.
                    // Dentro de cada persona, las más recientes van primero.
                    tasks = tasksRaw.slice().sort((a, b) => {
                        const respA = (listaResponsablesDe(a)[0] || '').toLowerCase();
                        const respB = (listaResponsablesDe(b)[0] || '').toLowerCase();
                        if (respA !== respB) return respA.localeCompare(respB);
                        const fA = a.created_at || a.fecha_entrega || '';
                        const fB = b.created_at || b.fecha_entrega || '';
                        return fB.localeCompare(fA);
                    });
                } else {
                    // El orden manual (campo "posicion") manda; si dos tareas no tienen
                    // orden asignado, se ordenan por fecha de entrega como antes.
                    tasks = tasksRaw.slice().sort((a, b) => {
                        const pa = Number(a.posicion) || 0;
                        const pb = Number(b.posicion) || 0;
                        if (pa !== pb) return pa - pb;
                        if (!a.fecha_entrega && !b.fecha_entrega) return 0;
                        if (!a.fecha_entrega) return 1;
                        if (!b.fecha_entrega) return -1;
                        return a.fecha_entrega.localeCompare(b.fecha_entrega);
                    });
                }

                let htmlTareas = '';
                if (tasks && tasks.length > 0) {
                    tasks.forEach(t => {
                        totalGeneral++;
                        if (esFin) totalFinalizado++;
                        else if (esPro) totalEnProceso++;
                        else if (esHac) totalPorHacer++;

                        const { html, esVencida, proximaAVencer } = renderizarTarjetaTarea(t, col, esFin, hoy);
                        if (esVencida) totalVencidas++;
                        else if (proximaAVencer) totalProximas++;
                        htmlTareas += html;
                    });
                } else {
                    htmlTareas = `<div class="text-[11px] text-gray-600 text-center py-6 border border-dashed border-[#1c1c21]/40 rounded-xl select-none empty-state-msg">No hay asignaciones</div>`;
                }

                htmlColumnas += `
                    <div class="w-[78vw] sm:w-72 shrink-0 flex flex-col max-h-[calc(100vh-260px)] bg-[#121214]/60 p-3 rounded-xl border border-[#1c1c21] snap-center"
                         data-columna-id="${col.id}" ondragover="handleDragOver(event)" ondragleave="handleDragLeave(event)" ondrop="handleDrop(event, '${col.id}')">
                        <div class="flex justify-between items-center mb-2.5">
                            <div class="flex items-center gap-2">
                                <h3 class="font-semibold text-xs tracking-wide text-gray-300">${escaparHTML(col.nombre)}</h3>
                                <span class="bg-[#1c1c21] text-[10px] text-gray-400 px-2 py-0.5 rounded-full font-bold">${tasks ? tasks.length : 0}</span>
                            </div>
                            <div class="flex items-center gap-0.5">
                                ${esFin && tasks.length > 0 ? `<button onclick="vaciarFinalizadasDelArea('${col.id}', ${tasks.length})" class="text-gray-500 hover:text-rose-400 transition text-xs p-1 cursor-pointer" title="Vaciar tareas finalizadas de esta área" aria-label="Vaciar tareas finalizadas de esta área">🗑️</button>` : ''}
                                <button onclick="abrirModalTarea('${col.id}')" class="text-gray-500 hover:text-white transition text-sm p-1 font-bold cursor-pointer" aria-label="Agregar tarea en ${escaparHTML(col.nombre)}">＋</button>
                            </div>
                        </div>
                        <div class="space-y-2 overflow-y-auto pr-1 flex-1 lista-tareas-contenedor">${htmlTareas}</div>
                    </div>`;
            }

            if (token !== cargarColumnasToken || tableroActualId !== tableroId) return;
            contenedor.innerHTML = htmlColumnas;
            if (textoBusquedaActual) buscarTareas(textoBusquedaActual);
            actualizarMetricas(totalPorHacer, totalEnProceso, totalFinalizado, totalVencidas, totalProximas, totalGeneral);
        }

        // --- Utilidades de avatares para responsables múltiples ---
        function colorAvatar(nombre) {
            let hash = 0;
            const n = nombre || '?';
            for (let i = 0; i < n.length; i++) hash = n.charCodeAt(i) + ((hash << 5) - hash);
            return PALETA_AVATARES[Math.abs(hash) % PALETA_AVATARES.length];
        }
        function inicialesDe(nombre) {
            if (!nombre) return '?';
            const partes = nombre.trim().split(/\s+/);
            const ini = (partes[0]?.[0] || '') + (partes[1]?.[0] || '');
            return escaparHTML((ini || nombre[0] || '?').toUpperCase());
        }
        // Devuelve la lista de nombres responsables de una tarea, con compatibilidad hacia atrás
        // para tareas antiguas que solo tenían el campo de texto "responsable".
        function listaResponsablesDe(t) {
            if (Array.isArray(t.responsables) && t.responsables.length) return t.responsables;
            if (t.responsable) return t.responsable.split(',').map(s => s.trim()).filter(Boolean);
            return [];
        }
        // Genera el stack de avatares superpuestos (estilo Notion) para mostrar en la tarjeta.
        function renderizarAvataresResponsables(lista) {
            if (!lista || !lista.length) return `<span class="text-[9px] text-gray-600">Sin asignar</span>`;
            const max = 3;
            const visibles = lista.slice(0, max);
            let html = visibles.map(n => `<div class="w-5 h-5 rounded-full ${colorAvatar(n)} border-2 border-[#161619] flex items-center justify-center text-[8px] font-bold text-white shrink-0" title="${escaparHTML(n)}">${inicialesDe(n)}</div>`).join('');
            if (lista.length > max) {
                html += `<div class="w-5 h-5 rounded-full bg-[#2a2a30] border-2 border-[#161619] flex items-center justify-center text-[8px] font-bold text-gray-300 shrink-0" title="${escaparHTML(lista.slice(max).join(', '))}">+${lista.length - max}</div>`;
            }
            return `<div class="flex -space-x-1.5">${html}</div>`;
        }

        // --- Selector múltiple de responsables (dentro del modal de tarea) ---
        // Ordena a los miembros activos priorizando quienes pertenecen al área/espacio
        // de trabajo actual (comparando su rol con el título del tablero abierto).
        function miembrosOrdenadosParaAsignar() {
            const activos = cacheMiembros.filter(m => m.activo !== false);
            const tituloActual = (tableroActualTitulo || '').toLowerCase();
            return activos.slice().sort((a, b) => {
                const aMatch = a.rol && a.rol.toLowerCase() === tituloActual;
                const bMatch = b.rol && b.rol.toLowerCase() === tituloActual;
                if (aMatch !== bMatch) return aMatch ? -1 : 1;
                const aLider = a.rol === 'Líder', bLider = b.rol === 'Líder';
                if (aLider !== bLider) return aLider ? -1 : 1;
                return (a.nombre || '').localeCompare(b.nombre || '');
            });
        }

        function renderizarPanelSelectorResponsables() {
            const panel = document.getElementById('panel-selector-responsables');
            if (!panel) return;
            const miembros = miembrosOrdenadosParaAsignar();
            const tituloActual = (tableroActualTitulo || '').toLowerCase();
            if (!miembros.length) {
                panel.innerHTML = `<p class="text-[11px] text-gray-500 text-center py-2">No hay miembros disponibles.</p>`;
                return;
            }
            panel.innerHTML = miembros.map(m => {
                const seleccionado = responsablesSeleccionados.includes(m.nombre);
                const esDeEstaArea = m.rol && m.rol.toLowerCase() === tituloActual;
                const nombreEscapado = escaparHTML(JSON.stringify(m.nombre || ''));
                return `
                <button type="button" onclick="toggleResponsable(${nombreEscapado})"
                    class="w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-left transition cursor-pointer ${seleccionado ? 'bg-indigo-500/10' : 'hover:bg-[#1c1c21]'}">
                    <div class="w-6 h-6 rounded-full ${colorAvatar(m.nombre)} flex items-center justify-center text-[9px] font-bold text-white shrink-0">${inicialesDe(m.nombre)}</div>
                    <div class="min-w-0 flex-1">
                        <p class="text-xs text-gray-200 truncate">${escaparHTML(m.nombre)}</p>
                        <p class="text-[9px] ${esDeEstaArea ? 'text-indigo-400' : 'text-gray-500'} truncate">${esDeEstaArea ? '⭐ ' : ''}${escaparHTML(m.rol || '')}</p>
                    </div>
                    <span class="text-xs font-bold ${seleccionado ? 'text-indigo-400' : 'text-transparent'} shrink-0">✓</span>
                </button>`;
            }).join('');
        }

        function renderizarChipsResponsables() {
            const cont = document.getElementById('chips-responsables');
            if (!cont) return;
            if (!responsablesSeleccionados.length) { cont.innerHTML = ''; return; }
            cont.innerHTML = responsablesSeleccionados.map(n => {
                const nombreEscapado = escaparHTML(JSON.stringify(n || ''));
                return `
                <span class="inline-flex items-center gap-1.5 bg-[#1c1c21] border border-[#2a2a33] rounded-full pl-1 pr-2 py-1">
                    <span class="w-5 h-5 rounded-full ${colorAvatar(n)} flex items-center justify-center text-[8px] font-bold text-white shrink-0">${inicialesDe(n)}</span>
                    <span class="text-xs text-gray-200">${escaparHTML(n)}</span>
                    <button type="button" onclick="quitarResponsable(${nombreEscapado})" class="text-gray-500 hover:text-rose-400 text-[10px] font-bold cursor-pointer">✕</button>
                </span>`;
            }).join('');
        }

        function toggleResponsable(nombre) {
            const idx = responsablesSeleccionados.indexOf(nombre);
            if (idx === -1) responsablesSeleccionados.push(nombre); else responsablesSeleccionados.splice(idx, 1);
            renderizarChipsResponsables();
            renderizarPanelSelectorResponsables();
        }

        function quitarResponsable(nombre) {
            responsablesSeleccionados = responsablesSeleccionados.filter(n => n !== nombre);
            renderizarChipsResponsables();
            renderizarPanelSelectorResponsables();
        }

        function toggleSelectorResponsables() {
            const panel = document.getElementById('panel-selector-responsables');
            const btnTexto = document.getElementById('texto-btn-selector-responsables');
            if (!panel) return;
            panel.classList.toggle('hidden');
            if (btnTexto) btnTexto.innerText = panel.classList.contains('hidden') ? '＋ Asignar personas' : '▴ Cerrar lista';
        }

        // Genera el HTML de una sola tarjeta de tarea. Extraído como función independiente
        // para poder reutilizarlo en actualizaciones puntuales (ver handleDrop) sin tener
        // que volver a renderizar el tablero completo.
        function renderizarTarjetaTarea(t, col, esFin, hoy) {
            hoy = hoy || new Date();

            let esVencida = false, proximaAVencer = false, diasRestantes = null;
            if (t.fecha_entrega) {
                const limite = new Date(t.fecha_entrega + 'T23:59:59');
                // Comparamos por día completo (medianoche a medianoche), no por hora exacta,
                // para que el día de hoy siempre calcule 0 días restantes en vez de 1.
                const hoyInicioDia = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
                const limiteInicioDia = new Date(limite.getFullYear(), limite.getMonth(), limite.getDate());
                diasRestantes = Math.round((limiteInicioDia - hoyInicioDia) / 86400000);
                if (!esFin) {
                    if (limite < hoy) esVencida = true;
                    else if (diasRestantes <= 2) proximaAVencer = true;
                }
            }

            // Estilo Notion: la prioridad se indica con una barra de color a la izquierda
            // en vez de un borde completo alrededor de toda la tarjeta.
            let barraPrioridad = "border-l-gray-600";
            let textoPrioridad = "text-gray-500";
            if (t.prioridad === 'Media') { barraPrioridad = "border-l-sky-500"; textoPrioridad = "text-sky-400"; }
            if (t.prioridad === 'Alta') { barraPrioridad = "border-l-amber-500"; textoPrioridad = "text-amber-400"; }
            if (t.prioridad === 'Urgente') { barraPrioridad = "border-l-rose-500"; textoPrioridad = "text-rose-400"; }

            let claseFondoEstado = '';
            if (esVencida) claseFondoEstado = 'bg-rose-500/[0.04]';
            else if (proximaAVencer) claseFondoEstado = 'bg-amber-500/[0.03]';

            let chipFecha = '';
            if (t.fecha_entrega) {
                const [y, m, d] = t.fecha_entrega.split('-');
                const fechaLegible = `${d}/${m}`;
                let claseFecha = "text-gray-500";
                let textoFecha = fechaLegible;
                if (esVencida) {
                    claseFecha = "text-rose-400 font-semibold";
                    textoFecha = `Venció ${fechaLegible}`;
                } else if (proximaAVencer) {
                    claseFecha = "text-amber-400 font-semibold";
                    textoFecha = diasRestantes === 0 ? `Hoy` : diasRestantes === 1 ? `Mañana` : fechaLegible;
                }
                chipFecha = `<span class="text-[9px] ${claseFecha} shrink-0">📅 ${textoFecha}</span>`;
            }

            const creadorEsLider = t.creado_por && cacheMiembros.some(m => m.nombre === t.creado_por && m.rol === 'Líder');
            const listaResp = listaResponsablesDe(t);
            const responsablesJSON = escaparHTML(JSON.stringify(listaResp));

            // Info de creación: quién la creó y cuándo. Para tareas creadas por la Líder
            // no repetimos el nombre (ya se indica con el ícono 👑), solo la fecha.
            let infoCreacion = '';
            if (t.created_at) {
                const fechaCreacionCorta = new Date(t.created_at).toLocaleDateString('es-HN', { day: '2-digit', month: '2-digit' });
                if (creadorEsLider) {
                    infoCreacion = `<p class="text-[10px] sm:text-[9px] text-gray-600">Creada el ${fechaCreacionCorta}</p>`;
                } else if (t.creado_por) {
                    infoCreacion = `<p class="text-[10px] sm:text-[9px] text-gray-600">Creada por ${escaparHTML(t.creado_por)} · ${fechaCreacionCorta}</p>`;
                } else {
                    infoCreacion = `<p class="text-[10px] sm:text-[9px] text-gray-600">Creada el ${fechaCreacionCorta}</p>`;
                }
            }

            const html = `
                <div id="tarea-${t.id}" tabindex="0" draggable="${esFin ? 'false' : 'true'}" ondragstart="handleDragStart(event, '${t.id}')" ondragend="handleDragEnd(event)"
                     onclick="abrirModalEditarTarea(event, '${t.id}')" onkeydown="if(event.target===event.currentTarget&&(event.key==='Enter'||event.key===' ')){event.preventDefault();abrirModalEditarTarea(event, '${t.id}')}"
                     data-id="${t.id}" data-segmento-id="${col.id}"
                     data-titulo="${escaparHTML(t.titulo)}"
                     data-prioridad="${escaparHTML(t.prioridad)}" data-responsable="${escaparHTML(t.responsable || listaResp.join(', '))}"
                     data-responsables="${responsablesJSON}"
                     data-fecha="${escaparHTML(t.fecha_entrega || '')}" data-miniatura="${escaparHTML(urlSegura(t.miniatura_url))}"
                     class="tarea-card bg-[#161619] ${claseFondoEstado} border-l-[3px] ${barraPrioridad} hover:bg-[#1b1b1f] transition group space-y-1.5 px-2.5 py-2 rounded-md ${esFin ? 'cursor-pointer' : 'cursor-grab active:cursor-grabbing'} select-none relative"
                     role="group" aria-label="${escaparHTML((t.titulo || 'Tarea') + ', prioridad ' + t.prioridad + ', asignado a ' + (listaResp.join(', ') || 'sin asignar'))}">
                    <button onclick="event.stopPropagation(); eliminarTarea('${t.id}')" class="absolute top-1.5 right-1.5 text-gray-400 hover:text-rose-500 active:text-rose-600 transition-colors font-bold text-[11px] cursor-pointer z-20 w-7 h-7 sm:w-6 sm:h-6 flex items-center justify-center rounded-full bg-[#1f1f24] hover:bg-rose-500/10 border border-[#2a2a30]" aria-label="Eliminar tarea">✕</button>
                    ${urlSegura(t.miniatura_url) ? `<img src="${escaparHTML(urlSegura(t.miniatura_url))}" class="w-full h-14 object-cover rounded-md border border-[#222226]" draggable="false" alt="" />` : ''}
                    <div class="flex items-start gap-1 pr-8 sm:pr-6">
                        ${creadorEsLider ? `<span class="text-[10px] sm:text-[9px] shrink-0 mt-0.5" title="Asignada por la Líder">👑</span>` : ''}
                        <h4 class="font-medium text-[13px] sm:text-[12px] text-gray-200 group-hover:text-white leading-snug line-clamp-2">${escaparHTML(t.titulo)}</h4>
                    </div>
                    ${infoCreacion}
                    <div class="flex items-center justify-between gap-1.5">
                        <div class="flex items-center min-w-0">${renderizarAvataresResponsables(listaResp)}</div>
                        <div class="flex items-center gap-2 shrink-0">
                            <span class="text-[10px] sm:text-[9px] font-semibold ${textoPrioridad}">${escaparHTML(t.prioridad)}</span>
                            ${chipFecha}
                            <button type="button" data-boton-mover onclick="event.stopPropagation(); abrirMenuMoverTarea(event, '${t.id}', '${col.id}')" class="text-gray-500 hover:text-indigo-400 transition text-[14px] sm:text-[12px] leading-none cursor-pointer shrink-0 w-7 h-7 sm:w-4 sm:h-4 flex items-center justify-center" title="Mover a otra columna">⇅</button>
                        </div>
                    </div>
                </div>`;

            return { html, esVencida, proximaAVencer };
        }

        function actualizarMetricas(porHacer, enProceso, finalizado, vencidas, proximas, total) {
            document.getElementById('meta-por-hacer').innerText = porHacer;
            document.getElementById('meta-en-proceso').innerText = enProceso;
            document.getElementById('meta-finalizado').innerText = finalizado;
            document.getElementById('meta-vencidas').innerText = vencidas;
            document.getElementById('meta-proximas').innerText = proximas;
            document.getElementById('meta-total').innerText = total;
            const eficienciaPct = total === 0 ? 100 : Math.round((finalizado / total) * 100);
            document.getElementById('meta-eficiencia').innerText = eficienciaPct + '%';
            document.getElementById('meta-eficiencia-barra').style.width = eficienciaPct + '%';
        }

        // En el teléfono las métricas van plegadas para acortar el final del tablero.
        function alternarMetricas() {
            const contenido = document.getElementById('contenido-metricas');
            const flecha = document.getElementById('flecha-metricas');
            const boton = contenido && contenido.previousElementSibling;
            if (!contenido) return;
            const seOculta = contenido.classList.toggle('hidden');
            if (flecha) flecha.innerText = seOculta ? '▾' : '▴';
            if (boton && boton.setAttribute) boton.setAttribute('aria-expanded', String(!seOculta));
        }

        function handleDragStart(e, id) {
            e.dataTransfer.setData("text/plain", id);
            e.dataTransfer.effectAllowed = 'move';
            document.getElementById(`tarea-${id}`)?.classList.add('dragging');
        }
        function handleDragEnd(e) { e.currentTarget.classList.remove('dragging'); }

        // Devuelve la tarjeta sobre la que debe quedar la tarjeta arrastrada, según el puntero.
        function tarjetaAntesDelPuntero(contenedor, clientY) {
            const tarjetas = Array.from(contenedor.querySelectorAll('[id^="tarea-"]')).filter(el => !el.classList.contains('dragging'));
            for (const el of tarjetas) {
                const r = el.getBoundingClientRect();
                if (clientY < r.top + r.height / 2) return el;
            }
            return null;
        }

        // Mueve la tarjeta arrastrada en el DOM mientras se pasa por encima, para que
        // el usuario vea dónde va a quedar antes de soltar.
        function handleDragOver(e) {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            const col = e.currentTarget;
            col.classList.add('drag-over');
            const contenedor = col.querySelector('.lista-tareas-contenedor');
            const arrastrada = document.querySelector('.tarea-card.dragging');
            if (!contenedor || !arrastrada) return;
            const antes = tarjetaAntesDelPuntero(contenedor, e.clientY);
            if (antes) {
                if (antes !== arrastrada.nextElementSibling) contenedor.insertBefore(arrastrada, antes);
            } else if (contenedor.lastElementChild !== arrastrada) {
                contenedor.appendChild(arrastrada);
            }
        }
        function handleDragLeave(e) { e.currentTarget.classList.remove('drag-over'); }

        // FASE 1: Antes, al soltar la tarjeta se movía el nodo en el DOM (optimista) y
        // luego se llamaba a cargarColumnasYTasks() completo, lo cual reconstruía TODO
        // el tablero y anulaba esa ganancia optimista (parpadeo + pérdida de scroll).
        // Ahora: se actualiza primero la tarjeta movida en el DOM (sus atributos pueden
        // cambiar si entra o sale de la columna "Finalizado") y los contadores de las dos
        // columnas involucradas, sin esperar a la red. Luego se llama a cargarColumnasYTasks()
        // (el wrapper con cola) para reconciliar en segundo plano — gracias al sistema de
        // tokens, si el usuario sigue interactuando esa reconciliación no pisa nada visible.
        async function handleDrop(e, colId) {
            e.preventDefault();
            e.stopPropagation();
            const col = e.currentTarget; col.classList.remove('drag-over');
            const tId = e.dataTransfer.getData("text/plain");
            if (!tId) return;
            await moverTareaAColumna(tId, colId);
        }

        // Mueve una tarea a otra columna, actualizando la UI al instante (optimista) y luego
        // guardando el cambio en la base de datos. La usan tanto el drag&drop (escritorio)
        // como el menú "⇅ Mover a..." (para pantallas táctiles, donde no existe drag&drop nativo).
        async function moverTareaAColumna(tId, colDestinoId) {
            const tDOM = document.getElementById(`tarea-${tId}`);
            if (!tDOM) return;
            const colOrigenId = tDOM.dataset.segmentoId;
            const colDestino = cacheSegmentosActuales.find(s => s.id === colDestinoId);
            if (!colDestino) return;
            const cambioDeColumna = colOrigenId !== colDestinoId;
            const contenedorDestino = document.querySelector(`[data-columna-id="${colDestinoId}"] .lista-tareas-contenedor`);
            if (!contenedorDestino) return;

            // Usa la tarea real de memoria. Antes se reconstruía desde el DOM y se
            // inventaba "creado_por", así que al moverla desaparecía "Creada por …".
            let tareaParaPintar = cacheTareasPorId.get(tId);
            if (!tareaParaPintar) {
                let responsablesPlano = [];
                if (tDOM.dataset.responsables) { try { responsablesPlano = JSON.parse(tDOM.dataset.responsables); } catch (err) { responsablesPlano = []; } }
                tareaParaPintar = {
                    id: tId, titulo: tDOM.dataset.titulo, prioridad: tDOM.dataset.prioridad,
                    responsable: tDOM.dataset.responsable, responsables: responsablesPlano,
                    fecha_entrega: tDOM.dataset.fecha || null,
                    miniatura_url: tDOM.dataset.miniatura || null,
                    segmento_id: colOrigenId
                };
                cacheTareasPorId.set(tId, tareaParaPintar);
            }

            const empty = contenedorDestino.querySelector('.empty-state-msg'); if (empty) empty.remove();

            // Si viene del menú "⇅" la tarjeta no está en el destino: se agrega al final.
            if (tDOM.parentElement !== contenedorDestino) contenedorDestino.appendChild(tDOM);

            if (cambioDeColumna) {
                // Se vuelve a pintar para que tome el estilo de la columna nueva.
                const { html } = renderizarTarjetaTarea(tareaParaPintar, colDestino, esColumnaFinal(colDestino), new Date());
                const temp = document.createElement('div');
                temp.innerHTML = html.trim();
                contenedorDestino.replaceChild(temp.firstElementChild, tDOM);
            }

            if (cambioDeColumna) {
                const rMv = await supabaseClient.from('tareas').update({ segmento_id: colDestinoId }).eq('id', tId);
                if (rMv.error) mostrarToast('No se pudo mover la tarea.', 'error');
                tareaParaPintar.segmento_id = colDestinoId;
                actualizarContadorColumna(colOrigenId);
            }
            actualizarContadorColumna(colDestinoId);

            // Guarda el orden visible de la columna, para que se mantenga al recargar.
            await guardarOrdenColumna(colDestinoId);
            await cargarColumnasYTasks();
        }

        // Guarda en "posicion" el orden actual de las tarjetas de una columna.
        // Solo actualiza las tareas cuyo número cambió.
        async function guardarOrdenColumna(colId) {
            const contenedor = document.querySelector(`[data-columna-id="${colId}"] .lista-tareas-contenedor`);
            if (!contenedor) return;
            const ids = Array.from(contenedor.querySelectorAll('[id^="tarea-"]')).map(el => el.dataset.id).filter(Boolean);
            const cambios = [];
            ids.forEach((id, i) => {
                const tarea = cacheTareasPorId.get(id);
                if (!tarea) return;
                if (Number(tarea.posicion) !== i + 1) {
                    tarea.posicion = i + 1;
                    cambios.push({ id, posicion: i + 1 });
                }
            });
            if (!cambios.length) return;
            const resultados = await Promise.all(cambios.map(c => supabaseClient.from('tareas').update({ posicion: c.posicion }).eq('id', c.id)));
            if (resultados.some(r => r.error)) mostrarToast('No se pudo guardar el orden de las tarjetas.', 'error');
        }

        // Menú flotante "Mover a..." pensado para pantallas táctiles, donde arrastrar
        // tarjetas (drag & drop nativo del navegador) no funciona con el dedo.
        function abrirMenuMoverTarea(e, tareaId, colOrigenId) {
            const menu = document.getElementById('menu-mover-tarea');
            const otras = cacheSegmentosActuales.filter(s => s.id !== colOrigenId);
            if (!otras.length) return;

            menu.innerHTML = `
                <p class="text-[10px] uppercase tracking-wide text-gray-500 font-semibold px-3 pt-2 pb-1">Mover a</p>
                ${otras.map(s => `<button type="button" onclick="event.stopPropagation(); cerrarMenuMoverTarea(); moverTareaAColumna('${tareaId}', '${s.id}')" class="w-full text-left px-3 py-2 text-xs text-gray-200 hover:bg-[#232328] transition cursor-pointer truncate">➜ ${escaparHTML(s.nombre)}</button>`).join('')}
            `;

            menu.classList.remove('hidden');
            menu._botonOrigen = e.currentTarget;
            const btnRect = e.currentTarget.getBoundingClientRect();
            const anchoMenu = menu.offsetWidth;
            const altoMenu = menu.offsetHeight;

            let izquierda = btnRect.right - anchoMenu;
            izquierda = Math.min(izquierda, window.innerWidth - anchoMenu - 12);
            izquierda = Math.max(izquierda, 12);

            let arriba = btnRect.bottom + 6;
            if (arriba + altoMenu > window.innerHeight - 12) arriba = btnRect.top - altoMenu - 6;

            menu.style.left = `${izquierda}px`;
            menu.style.top = `${arriba}px`;

            // El teclado entra directo al menú y Escape lo cierra.
            const primerBoton = menu.querySelector('button');
            if (primerBoton) primerBoton.focus();
        }

        function cerrarMenuMoverTarea() {
            document.getElementById('menu-mover-tarea').classList.add('hidden');
        }

        document.addEventListener('click', (e) => {
            const menu = document.getElementById('menu-mover-tarea');
            if (menu && !menu.classList.contains('hidden') && !menu.contains(e.target) && !e.target.closest('[data-boton-mover]')) {
                menu.classList.add('hidden');
            }
        });

        document.addEventListener('keydown', (e) => {
            if (e.key !== 'Escape') return;
            const menu = document.getElementById('menu-mover-tarea');
            if (!menu || menu.classList.contains('hidden')) return;
            menu.classList.add('hidden');
            if (menu._botonOrigen && document.body.contains(menu._botonOrigen)) menu._botonOrigen.focus();
        });

        // Actualiza solo el contador numérico de tareas visibles en el encabezado de una columna,
        // sin reconstruir su contenido. Es una mejora visual inmediata; cargarColumnasYTasks()
        // (con su sistema de tokens) confirma el estado real poco después.
        function actualizarContadorColumna(colId) {
            const columnaEl = document.querySelector(`[data-columna-id="${colId}"]`);
            if (!columnaEl) return;
            const lista = columnaEl.querySelector('.lista-tareas-contenedor');
            const contador = columnaEl.querySelector('span.rounded-full');
            if (lista && contador) {
                const cantidad = lista.querySelectorAll('[id^="tarea-"]').length;
                contador.innerText = cantidad;
                const empty = lista.querySelector('.empty-state-msg');
                if (cantidad === 0 && !empty) {
                    lista.innerHTML = `<div class="text-[11px] text-gray-600 text-center py-6 border border-dashed border-[#1c1c21]/40 rounded-xl select-none empty-state-msg">No hay asignaciones</div>`;
                }
            }
        }
