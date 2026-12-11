        async function cargarEspaciosDeTrabajo(opciones) {
            const lista = document.getElementById('lista-espacios');
            if (!lista) return;
            let { data: tableros } = await supabaseClient.from('tableros').select('*').order('created_at', { ascending: true });

            if (!tableros || tableros.length === 0) {
                lista.innerHTML = `<p class="text-xs text-gray-500 p-2">No hay espacios.</p>`;
                return;
            }

            if (opciones && opciones.seleccionarPrimero && !tableroActualId) {
                tableroActualId = tableros[0].id;
            }

            lista.innerHTML = '';
            tableros.forEach((tab) => {
                const t = (tab.titulo || '').toLowerCase();
                let icono = '🎬';
                if (t.includes('audio')) icono = '🎛️';
                else if (t.includes('diseño') || t.includes('grafic')) icono = '🎨';
                else if (t.includes('redes') || t.includes('social')) icono = '📱';
                else if (t.includes('fotograf')) icono = '📸';
                else if (t.includes('transmisión') || t.includes('transmision') || t.includes('streaming')) icono = '📡';
                else if (t.includes('proyec')) icono = '🖥️';
                else if (t.includes('camarograf') || t.includes('cámara') || t.includes('camara')) icono = '🎥';
                else if (t.includes('luces') || t.includes('iluminación') || t.includes('iluminacion')) icono = '💡';
                else if (t.includes('producción') || t.includes('produccion')) icono = '🎬';

                const esActivo = tab.id === tableroActualId;
                if (esActivo) {
                    tableroActualTitulo = tab.titulo;
                    document.getElementById('tablero-titulo').innerText = tab.titulo;
                    document.getElementById('tablero-icono').innerText = icono;
                    establecerBannerFondo(tab.titulo);
                }

                lista.innerHTML += `
                    <button onclick="cambiarTablero('${tab.id}')" class="w-full flex items-center gap-3 px-3 py-2 text-left rounded-lg text-sm font-medium transition cursor-pointer ${esActivo ? 'bg-[#222226] text-indigo-400' : 'text-gray-400 hover:bg-[#1a1a1e] hover:text-gray-200'}">
                        <span>${icono}</span> ${escaparHTML(tab.titulo)}
                    </button>`;
            });

        }

        async function refrescarTableroActivo() {
            await cargarEspaciosDeTrabajo();
            if (tableroActualId) await cargarColumnasYTasks();
        }

        // Fotos de los espacios de trabajo. Viven dentro de la app (img/espacios/),
        // así cargan sin internet y cada área puede tener una imagen distinta.
        const IMAGENES_ESPACIO = {
            audio: 'img/espacios/audio.jpg',
            video: 'img/espacios/video.jpg',
            proyeccion: 'img/espacios/proyeccion.jpg',
            camarografia: 'img/espacios/camarografia.jpg',
            diseno: 'img/espacios/diseno.jpg',
            redes: 'img/espacios/redes.jpg',
            fotografia: 'img/espacios/fotografia.jpg',
            streaming: 'img/espacios/streaming.jpg',
            iluminacion: 'img/espacios/iluminacion.jpg',
            proyectos: 'img/espacios/proyectos.jpg'
        };

        // Palabras que llevan a cada foto. El orden importa: gana la primera lista que coincide.
        const CLAVES_IMAGEN = [
            ['audio', ['audio', 'sonido', 'música', 'musica', 'podcast', 'mezcla', 'locución', 'locucion']],
            ['proyeccion', ['proyecc', 'proyector', 'propresenter', 'pantalla led', 'letras', 'versículo', 'versiculo']],
            ['camarografia', ['camarograf', 'camarógraf', 'cámaras', 'camaras', 'operador de cámara', 'operador de camara']],
            ['video', ['video', 'vídeo', 'edición', 'edicion', 'postproducción', 'postproduccion', 'producción', 'produccion']],
            ['diseno', ['diseño', 'diseno', 'grafic', 'gráfic', 'creativ', 'branding', 'arte']],
            ['redes', ['redes', 'social', 'marketing', 'publicidad', 'instagram', 'facebook']],
            ['fotografia', ['fotograf', 'foto', 'cámara', 'camara']],
            ['streaming', ['transmisión', 'transmision', 'streaming', 'en vivo', 'vivo']],
            ['iluminacion', ['luces', 'luz', 'iluminación', 'iluminacion', 'escenari']],
            ['proyectos', ['proyecto', 'evento', 'planific', 'agenda', 'culto', 'servicio']]
        ];

        // Elige la foto del espacio según su nombre.
        function imagenDeEspacio(titulo) {
            const t = (titulo || '').toLowerCase();
            for (const [clave, palabras] of CLAVES_IMAGEN) {
                if (palabras.some(p => t.includes(p))) return IMAGENES_ESPACIO[clave];
            }
            // Sin palabra clave: el mismo nombre usa siempre la misma foto,
            // pero cada espacio recibe una distinta. Antes todos caían en la misma.
            const claves = Object.keys(IMAGENES_ESPACIO);
            let suma = 0;
            for (let i = 0; i < t.length; i++) suma = (suma * 31 + t.charCodeAt(i)) % 100000;
            return IMAGENES_ESPACIO[claves[suma % claves.length]];
        }

        function establecerBannerFondo(titulo) {
            const banner = document.getElementById('header-banner');
            if (!banner) return;
            banner.style.backgroundImage = `url('${imagenDeEspacio(titulo)}')`;
        }

        async function cambiarTablero(id) {
            tableroActualId = id;
            mostrarVistaTablero();
            document.getElementById('tablero-columnas').innerHTML = '';
            await cargarEspaciosDeTrabajo();
            await cargarColumnasYTasks();
            cerrarSidebarMobile();
        }

        function mostrarVistaTablero() {
            document.getElementById('vista-tablero').classList.remove('hidden');
            document.getElementById('vista-calendario').classList.add('hidden');
        }

        function mostrarVistaCalendario() {
            document.getElementById('vista-tablero').classList.add('hidden');
            document.getElementById('vista-calendario').classList.remove('hidden');
            cerrarModal('modal-configuracion');
            tableroActualId = null;
            cargarEspaciosDeTrabajo();
            cerrarSidebarMobile();
            renderizarCalendario();
        }

        function cambiarMesCalendario(delta) {
            mesCalendarioActual.setDate(1);
            mesCalendarioActual.setMonth(mesCalendarioActual.getMonth() + delta);
            renderizarCalendario();
        }

        async function renderizarCalendario() {
            const año = mesCalendarioActual.getFullYear();
            const mes = mesCalendarioActual.getMonth();
            const nombresMeses = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
            document.getElementById('calendario-mes-titulo').innerText = `${nombresMeses[mes]} ${año}`;

            const primerDiaMes = new Date(año, mes, 1);
            const ultimoDiaMes = new Date(año, mes + 1, 0);
            const inicioRango = new Date(año, mes, 1 - primerDiaMes.getDay());
            const finRango = new Date(año, mes, ultimoDiaMes.getDate() + (6 - ultimoDiaMes.getDay()));

            const { data: eventos } = await supabaseClient.from('eventos')
                .select('*').gte('fecha', fechaLocalISO(inicioRango)).lte('fecha', fechaLocalISO(finRango)).order('hora', { ascending: true });
            cacheEventos = eventos || [];

            const hoyStr = fechaLocalISO(new Date());
            const grid = document.getElementById('calendario-grid');
            let html = '';
            let cursor = new Date(inicioRango);

            while (cursor <= finRango) {
                const fechaStr = fechaLocalISO(cursor);
                const esMesActual = cursor.getMonth() === mes;
                const esHoy = fechaStr === hoyStr;
                const eventosDelDia = cacheEventos.filter(e => e.fecha === fechaStr);

                html += `
                    <div onclick="abrirModalDia('${fechaStr}')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();abrirModalDia('${fechaStr}')}"
                         tabindex="0" role="button" aria-label="${cursor.getDate()} de ${cursor.toLocaleDateString('es', {month:'long'})}${eventosDelDia.length ? `, ${eventosDelDia.length} evento(s)` : ''}"
                         class="min-h-[64px] sm:min-h-[84px] p-1.5 rounded-lg border cursor-pointer transition hover:border-indigo-500/40 ${esHoy ? 'border-indigo-500/50 bg-indigo-500/5' : 'border-[#222226] bg-[#161619]'} ${!esMesActual ? 'opacity-30' : ''}">
                        <p class="text-[10px] sm:text-xs font-semibold ${esHoy ? 'text-indigo-400' : 'text-gray-400'} mb-1">${cursor.getDate()}</p>
                        <div class="space-y-0.5">
                            ${eventosDelDia.slice(0, 2).map(e => `<div class="text-[8px] sm:text-[9px] bg-indigo-500/10 text-indigo-300 rounded px-1 py-0.5 truncate">${escaparHTML(e.titulo)}</div>`).join('')}
                            ${eventosDelDia.length > 2 ? `<div class="text-[8px] text-gray-500">+${eventosDelDia.length - 2} más</div>` : ''}
                        </div>
                    </div>`;
                cursor.setDate(cursor.getDate() + 1);
            }
            grid.innerHTML = html;
        }

        function abrirModalDia(fechaStr) {
            const eventosDelDia = cacheEventos.filter(e => e.fecha === fechaStr);
            const [y, m, d] = fechaStr.split('-');
            document.getElementById('modal-dia-titulo').innerText = `${d}/${m}/${y}`;
            document.getElementById('modal-dia-lista').innerHTML = eventosDelDia.length === 0
                ? `<p class="text-xs text-gray-500 text-center py-4">Sin eventos este día.</p>`
                : eventosDelDia.map(e => `
                    <div onclick="abrirModalEvento('${e.id}')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();abrirModalEvento('${e.id}')}"
                         tabindex="0" role="button" aria-label="Evento: ${escaparHTML(e.titulo)}"
                         class="bg-[#1c1c21] border border-[#222226] rounded-lg p-3 cursor-pointer hover:border-indigo-500/40 transition">
                        <p class="text-xs font-semibold text-gray-200">${escaparHTML(e.titulo)}</p>
                        <p class="text-[10px] text-gray-400 mt-0.5">${e.hora ? '🕐 ' + e.hora.slice(0,5) : 'Sin hora definida'} ${e.ubicacion ? '· 📍 ' + escaparHTML(e.ubicacion) : ''}</p>
                        ${e.descripcion ? `<p class="text-[10px] text-gray-500 mt-1">${escaparHTML(e.descripcion)}</p>` : ''}
                    </div>`).join('');
            document.getElementById('modal-dia-boton-agregar').setAttribute('onclick', `abrirModalEvento(null, '${fechaStr}')`);
            abrirModal('modal-dia-eventos');
        }

        function abrirModalEvento(id, fechaPrellenada) {
            cerrarModal('modal-dia-eventos');
            document.getElementById('evento-id').value = '';
            document.getElementById('evento-titulo').value = '';
            document.getElementById('evento-fecha').value = fechaPrellenada || '';
            document.getElementById('evento-hora').value = '';
            document.getElementById('evento-ubicacion').value = '';
            document.getElementById('evento-descripcion').value = '';
            document.getElementById('boton-borrar-evento').classList.add('hidden');
            document.getElementById('modal-evento-titulo-header').innerText = '📅 Nuevo Evento';

            if (id) {
                const ev = cacheEventos.find(e => e.id === id);
                if (ev) {
                    document.getElementById('evento-id').value = ev.id;
                    document.getElementById('evento-titulo').value = ev.titulo;
                    document.getElementById('evento-fecha').value = ev.fecha;
                    document.getElementById('evento-hora').value = ev.hora || '';
                    document.getElementById('evento-ubicacion').value = ev.ubicacion || '';
                    document.getElementById('evento-descripcion').value = ev.descripcion || '';
                    document.getElementById('boton-borrar-evento').classList.remove('hidden');
                    document.getElementById('modal-evento-titulo-header').innerText = '✏️ Editar Evento';
                }
            }
            abrirModal('modal-evento');
        }

        async function guardarEvento() {
            const id = document.getElementById('evento-id').value;
            const titulo = document.getElementById('evento-titulo').value.trim();
            const fecha = document.getElementById('evento-fecha').value;
            const hora = document.getElementById('evento-hora').value || null;
            const ubicacion = document.getElementById('evento-ubicacion').value.trim() || null;
            const descripcion = document.getElementById('evento-descripcion').value.trim() || null;

            if (!titulo || !fecha) return mostrarToast('El título y la fecha son obligatorios.', 'error');

            if (id) {
                { const r = await supabaseClient.from('eventos').update({ titulo, fecha, hora, ubicacion, descripcion }).eq('id', id);
                  if (r.error) return mostrarToast('No se pudo guardar el evento.', 'error'); }
            } else {
                { const r = await supabaseClient.from('eventos').insert([{ titulo, fecha, hora, ubicacion, descripcion, creado_por: OPERADOR_ACTUAL }]);
                  if (r.error) return mostrarToast('No se pudo guardar el evento.', 'error'); }
                await notificarEventoATodos(titulo, fecha);
            }
            cerrarModal('modal-evento');
            renderizarCalendario();
        }

        // Avisa a todo el equipo (excepto a quien lo creó) cuando se agenda un evento nuevo.
        async function notificarEventoATodos(titulo, fecha) {
            const [anio, mes, dia] = fecha.split('-');
            const fechaLegible = `${dia}/${mes}/${anio}`;
            const tituloNotificacion = `📅 Nuevo evento: ${titulo} (${fechaLegible})`;
            const destinatarios = cacheMiembros.filter(m => m.activo !== false && m.user_id && m.nombre !== OPERADOR_ACTUAL);
            if (destinatarios.length === 0) return;

            const filas = destinatarios.map(m => ({
                miembro_user_id: m.user_id,
                tarea_id: null,
                tarea_titulo: tituloNotificacion,
                tipo: 'evento'
            }));
            await supabaseClient.from('notificaciones').insert(filas);

            destinatarios.forEach(m => enviarPushANotificacion(m.user_id, 'Nuevo evento agendado', `${titulo} — ${fechaLegible}`));
        }

        async function eliminarEvento() {
            const id = document.getElementById('evento-id').value;
            if (!id || !await confirmarAccion('¿Eliminar este evento?', 'Eliminar')) return;
            await conManejoDeErrores(async () => {
                await sb(supabaseClient.from('eventos').delete().eq('id', id));
                cerrarModal('modal-evento');
                renderizarCalendario();
            }, 'No se pudo eliminar el evento.');
        }

