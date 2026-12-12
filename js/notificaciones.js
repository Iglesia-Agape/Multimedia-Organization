
        let limpiezaNotificacionesHecha = false;

        // Borra notificaciones viejas una vez por sesión: las leídas con más de 30 días
        // y todo lo que pase de las 100 más recientes. Si el SQL aún no se aplicó en
        // Supabase, falla en silencio y la app sigue igual.
        async function limpiarNotificacionesViejas() {
            const { error } = await supabaseClient.rpc('limpiar_mis_notificaciones');
            if (error) console.warn('No se pudo limpiar el historial de notificaciones:', error.message);
        }

        async function cargarNotificaciones() {
            const { data: session } = await supabaseClient.auth.getSession();
            const userId = session?.session?.user?.id;
            if (!userId) return;

            if (!limpiezaNotificacionesHecha) {
                limpiezaNotificacionesHecha = true;
                limpiarNotificacionesViejas();
            }

            // La lista muestra las últimas 20. El contador rojo cuenta TODAS las no leídas,
            // no solo las visibles en la lista.
            const [{ data: notis }, { count: totalSinLeer }] = await Promise.all([
                supabaseClient.from('notificaciones')
                    .select('*').eq('miembro_user_id', userId)
                    .order('created_at', { ascending: false }).limit(20),
                supabaseClient.from('notificaciones')
                    .select('id', { count: 'exact', head: true })
                    .eq('miembro_user_id', userId).eq('leida', false)
            ]);

            const lista = document.getElementById('lista-notificaciones');
            const badge = document.getElementById('badge-notificaciones');
            const noLeidas = totalSinLeer || 0;

            if (noLeidas > 0) {
                badge.innerText = noLeidas;
                badge.classList.remove('hidden');
            } else {
                badge.classList.add('hidden');
            }

            if (!notis || notis.length === 0) {
                lista.innerHTML = `<p class="text-xs text-gray-500 p-4 text-center">Sin notificaciones</p>`;
                return;
            }

            lista.innerHTML = notis.map(n => `
                <button type="button" onclick="abrirNotificacion('${n.id}', '${n.tarea_id || ''}')" class="w-full text-left p-3 cursor-pointer hover:bg-[#1c1c21] transition ${n.leida ? 'opacity-50' : ''}">
                    <p class="text-xs text-gray-200">${n.tipo === 'comentario' ? `💬 Nuevo comentario en: <span class="font-semibold">${escaparHTML(n.tarea_titulo)}</span>` : n.tarea_id ? `Se te asignó: <span class="font-semibold">${escaparHTML(n.tarea_titulo)}</span>` : `<span class="font-semibold">${escaparHTML(n.tarea_titulo)}</span>`}</p>
                    <p class="text-[10px] text-gray-500 mt-1">${new Date(n.created_at).toLocaleString('es-HN', { dateStyle: 'short', timeStyle: 'short' })}</p>
                </button>`).join('');
        }

        function alternarSidebarMobile() {
            document.getElementById('sidebar-app').classList.toggle('-translate-x-full');
            document.getElementById('sidebar-backdrop').classList.toggle('hidden');
        }

        function cerrarSidebarMobile() {
            document.getElementById('sidebar-app').classList.add('-translate-x-full');
            document.getElementById('sidebar-backdrop').classList.add('hidden');
        }

        function alternarPanelNotificaciones() {
            const panel = document.getElementById('panel-notificaciones');
            const boton = document.getElementById('btn-notificaciones');
            panel.classList.toggle('hidden');
            const abierto = !panel.classList.contains('hidden');
            if (boton) boton.setAttribute('aria-expanded', String(abierto));
            if (abierto) {
                posicionarPanelNotificaciones();
                cargarNotificaciones();
            }
        }

        function cerrarPanelNotificaciones() {
            const panel = document.getElementById('panel-notificaciones');
            const boton = document.getElementById('btn-notificaciones');
            if (panel) panel.classList.add('hidden');
            if (boton) boton.setAttribute('aria-expanded', 'false');
        }

        // Calcula la posición del panel en base al botón de la campana, usando position:fixed
        // (relativo a la ventana, no a contenedores ancestros) para que nunca quede recortado
        // ni desalineado en pantallas pequeñas, sin importar cómo se acomode el encabezado.
        function posicionarPanelNotificaciones() {
            const boton = document.getElementById('btn-notificaciones');
            const panel = document.getElementById('panel-notificaciones');
            if (!boton || !panel) return;
            const rectBoton = boton.getBoundingClientRect();
            const anchoPanel = panel.offsetWidth;
            const margen = 12;

            let izquierda = rectBoton.right - anchoPanel;
            izquierda = Math.min(izquierda, window.innerWidth - anchoPanel - margen);
            izquierda = Math.max(izquierda, margen);

            panel.style.top = `${rectBoton.bottom + 8}px`;
            panel.style.left = `${izquierda}px`;
        }

        window.addEventListener('resize', () => {
            const panel = document.getElementById('panel-notificaciones');
            if (panel && !panel.classList.contains('hidden')) posicionarPanelNotificaciones();
        });

        document.addEventListener('keydown', (e) => {
            if (e.key !== 'Escape') return;
            const panel = document.getElementById('panel-notificaciones');
            if (!panel || panel.classList.contains('hidden')) return;
            cerrarPanelNotificaciones();
            document.getElementById('btn-notificaciones')?.focus();
        });

        async function marcarNotificacionLeida(id) {
            try {
                const { error } = await supabaseClient.from('notificaciones').update({ leida: true }).eq('id', id);
                if (error) throw error;
                await cargarNotificaciones();
            } catch (err) {
                console.error(err);
                mostrarToast('No se pudo marcar la notificación.', 'error');
            }
        }

        // Al tocar una notificación: la marca leída y, si tiene tarea, la abre.
        async function abrirNotificacion(id, tareaId) {
            await marcarNotificacionLeida(id);
            if (!tareaId) return;
            cerrarPanelNotificaciones();
            await abrirTareaDesdeNotificacion(tareaId);
        }

        async function abrirTareaDesdeNotificacion(tareaId) {
            try {
                const { data: tarea, error } = await supabaseClient.from('tareas')
                    .select('id, segmento_id, eliminada').eq('id', tareaId).maybeSingle();
                if (error) throw error;
                if (!tarea || tarea.eliminada) {
                    mostrarToast('Esa tarea ya no está disponible.', 'info');
                    return;
                }

                const { data: segmento } = await supabaseClient.from('segmentos')
                    .select('tablero_id').eq('id', tarea.segmento_id).maybeSingle();
                if (segmento && segmento.tablero_id && segmento.tablero_id !== tableroActualId) {
                    await cambiarTablero(segmento.tablero_id);
                }

                if (!document.getElementById(`tarea-${tareaId}`)) {
                    mostrarToast('Abre el área para ver la tarea.', 'info');
                    return;
                }
                abrirModalEditarTarea({ stopPropagation() {} }, tareaId);
            } catch (err) {
                console.error(err);
                mostrarToast('No se pudo abrir la tarea.', 'error');
            }
        }

        async function marcarTodasLeidas() {
            const { data: session } = await supabaseClient.auth.getSession();
            const userId = session?.session?.user?.id;
            if (!userId) return;
            await supabaseClient.from('notificaciones').update({ leida: true }).eq('miembro_user_id', userId).eq('leida', false);
            await cargarNotificaciones();
        }

        // Borra las notificaciones ya leídas del usuario actual.
        async function borrarNotificacionesLeidas() {
            const { data: session } = await supabaseClient.auth.getSession();
            const userId = session?.session?.user?.id;
            if (!userId) return;
            if (!await confirmarAccion('¿Borrar las notificaciones ya leídas?', 'Borrar')) return;

            const { error } = await supabaseClient.from('notificaciones')
                .delete().eq('miembro_user_id', userId).eq('leida', true);
            if (error) { mostrarToast('No se pudieron borrar las notificaciones.', 'error'); return; }
            mostrarToast('Notificaciones leídas borradas.', 'exito');
            await cargarNotificaciones();
        }

        // --- Notificaciones push (funcionan aunque el celular esté bloqueado o la app cerrada) ---

        // Convierte la llave pública VAPID (texto base64url) al formato binario que pide pushManager.subscribe().
        function urlBase64ToUint8Array(base64String) {
            const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
            const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
            const rawData = atob(base64);
            const outputArray = new Uint8Array(rawData.length);
            for (let i = 0; i < rawData.length; i++) outputArray[i] = rawData.charCodeAt(i);
            return outputArray;
        }

        // Registra el Service Worker (sw.js) apenas carga la app. No pide permiso todavía;
        // eso solo ocurre cuando la persona toca "Activar notificaciones push".
        async function registrarServiceWorker() {
            if (!('serviceWorker' in navigator)) return null;
            try {
                return await navigator.serviceWorker.register('sw.js');
            } catch (err) {
                console.warn('No se pudo registrar el service worker:', err);
                return null;
            }
        }

        function actualizarEstadoTextoPush() {
            const texto = document.getElementById('texto-estado-push');
            const boton = document.getElementById('boton-activar-push');
            if (!texto || !boton) return;
            if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) {
                texto.innerText = 'Tu navegador no soporta notificaciones push.';
                boton.disabled = true;
                boton.classList.add('opacity-50', 'cursor-not-allowed');
                return;
            }
            if (Notification.permission === 'granted') {
                texto.innerText = '✅ Notificaciones activadas en este dispositivo.';
                boton.innerText = '🔔 Notificaciones activadas';
            } else if (Notification.permission === 'denied') {
                texto.innerText = 'Bloqueaste las notificaciones. Actívalas desde los ajustes del navegador.';
            } else {
                texto.innerText = 'Recibe un aviso aunque tengas la app cerrada.';
                boton.innerText = '🔔 Activar notificaciones push';
            }
        }

        // Pide permiso, se suscribe al push del navegador y guarda esa suscripción en Supabase
        // para que el servidor pueda enviarle avisos a esta persona en este dispositivo.
        async function activarNotificacionesPush() {
            if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) {
                mostrarToast('Este navegador no soporta notificaciones push.', 'error');
                return;
            }

            const permiso = await Notification.requestPermission();
            if (permiso !== 'granted') {
                actualizarEstadoTextoPush();
                return;
            }

            const registro = await registrarServiceWorker();
            if (!registro) { mostrarToast('No se pudo activar. Intenta de nuevo.', 'error'); return; }

            try {
                let suscripcion = await registro.pushManager.getSubscription();
                if (!suscripcion) {
                    suscripcion = await registro.pushManager.subscribe({
                        userVisibleOnly: true,
                        applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY)
                    });
                }

                const { data: session } = await supabaseClient.auth.getSession();
                const userId = session?.session?.user?.id;
                if (!userId) return;

                const suscJSON = suscripcion.toJSON();
                await supabaseClient.from('push_subscriptions').upsert({
                    user_id: userId,
                    endpoint: suscJSON.endpoint,
                    p256dh: suscJSON.keys.p256dh,
                    auth: suscJSON.keys.auth
                }, { onConflict: 'endpoint' });

                actualizarEstadoTextoPush();
            } catch (err) {
                console.error('Error activando push:', err);
                mostrarToast('No se pudo activar la notificación push. Revisa que el sitio esté en HTTPS.', 'error');
            }
        }

        // Pide al servidor (Supabase Edge Function) que envíe un push a un usuario específico.
        // Si la función no está desplegada todavía, simplemente no pasa nada (no rompe el flujo normal).
        async function enviarPushANotificacion(userId, titulo, cuerpo) {
            try {
                await supabaseClient.functions.invoke('enviar-push', {
                    body: { user_id: userId, titulo, cuerpo }
                });
            } catch (err) {
                console.warn('Push no disponible todavía:', err);
            }
        }

        // Cierra el panel de notificaciones al hacer clic afuera
        document.addEventListener('click', (e) => {
            const panel = document.getElementById('panel-notificaciones');
            const boton = e.target.closest('button[onclick="alternarPanelNotificaciones()"]');
            if (panel && !panel.contains(e.target) && !boton && !panel.classList.contains('hidden')) {
                cerrarPanelNotificaciones();
            }
        });
