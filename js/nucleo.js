        const SUPABASE_URL = "https://cpyueytgzapjguyoigsg.supabase.co";
        const SUPABASE_KEY = "sb_publishable_vXcdkr57ii27XkLuJHIK3A_rP2qYkrL";
        const HASH_INICIAL = window.location.hash || '';
        const supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

        let tableroActualId = null;
        let tableroActualTitulo = '';
        let filtroActual = 'todo';
        let OPERADOR_ACTUAL = null;
        let MODO_REGISTRO = false;
        let cacheMiembros = [];
        let responsablesSeleccionados = [];
        const PALETA_AVATARES = ['bg-indigo-500','bg-emerald-500','bg-amber-500','bg-rose-500','bg-sky-500','bg-fuchsia-500','bg-teal-500','bg-orange-500','bg-violet-500','bg-lime-600'];
        // Llave pública VAPID para notificaciones push del navegador. La llave privada correspondiente
        // vive solo en el servidor (Supabase Edge Function), nunca en este archivo.
        const VAPID_PUBLIC_KEY = "BPOfzUmxLB1HhtM1OIhiyrQpkd6VeGOCP-ir5QPgqyGJO_35sZA4TzXWDlSvIAsZ0JJp-120x6_4APL-eu8KdHA";
        let canalRealtime = null;
        let canalPresencia = null;
        let usuariosEnLinea = new Set();
        let mesCalendarioActual = new Date();
        let cacheEventos = [];
        let cacheSegmentosActuales = [];
        // Copia de las tareas cargadas del tablero, por id. Sirve para mover una
        // tarjeta sin perder datos (creado_por, fecha de creación, etc.).
        const cacheTareasPorId = new Map();
        let _resolverConfirmacion = null;
        let accesoRemovido = false;

        // Escapa texto para insertarlo de forma segura en HTML (contenido y atributos).
        function escaparHTML(v) {
            return String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
                .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
        }
        // Solo permite URLs http(s) (evita javascript:, data:, etc. en src/href).
        function urlSegura(u) {
            if (!u) return '';
            try {
                const x = new URL(u, window.location.href);
                return (x.protocol === 'https:' || x.protocol === 'http:') ? x.href : '';
            } catch (err) { return ''; }
        }
        let textoBusquedaActual = '';

        // supabase-js NO lanza excepciones: devuelve { error }. Este helper lo convierte en excepción
        // para que conManejoDeErrores muestre el toast de error y no el de éxito.
        async function sb(promesa) {
            const r = await promesa;
            if (r && r.error) throw r.error;
            return r;
        }

        // Al cambiar de nombre, actualiza las tareas donde aparecía el nombre anterior
        // (los responsables se guardan por nombre).
        async function renombrarMiembroEnTareas(viejo, nuevo) {
            try {
                const { data: tareas } = await supabaseClient.from('tareas').select('id, responsables').contains('responsables', [viejo]);
                for (const t of (tareas || [])) {
                    const lista = (t.responsables || []).map(n => n === viejo ? nuevo : n);
                    await supabaseClient.from('tareas').update({ responsables: lista, responsable: lista.join(', ') }).eq('id', t.id);
                }
                await supabaseClient.from('tareas').update({ creado_por: nuevo }).eq('creado_por', viejo);
            } catch (err) { console.warn('No se pudo actualizar el nombre en tareas:', err); }
        }

        // Fecha YYYY-MM-DD en zona horaria local. toISOString() usa UTC y en Honduras
        // (UTC-6) el calendario y los avisos de vencimiento saltaban al día anterior.
        function fechaLocalISO(d) {
            const fecha = d instanceof Date ? d : new Date(d);
            const y = fecha.getFullYear();
            const m = String(fecha.getMonth() + 1).padStart(2, '0');
            const dia = String(fecha.getDate()).padStart(2, '0');
            return `${y}-${m}-${dia}`;
        }

        // =========================================================================
        // FASE 2 + FASE 4: Helpers centralizados de modal
        // Reemplazan el patrón directo `classList.add/remove('hidden')` para dar:
        // - Transición de entrada/salida (Fase 2)
        // - Devolución de foco al elemento que abrió el modal, y foco inicial
        //   dentro del modal al abrirlo (Fase 4 - accesibilidad de teclado)
        // =========================================================================
        let _elementoConFocoPrevio = null;

        function abrirModal(id) {
            const overlay = document.getElementById(id);
            if (!overlay) return;
            overlay._focoPrevio = document.activeElement;

            clearTimeout(overlay._timerCierre);
            overlay.classList.remove('hidden', 'cerrando');
            requestAnimationFrame(() => {
                overlay.classList.add('modal-visible');
                const primerCampo = overlay.querySelector('input, textarea, select, button');
                if (primerCampo) primerCampo.focus();
            });
        }

        function cerrarModal(id) {
            const overlay = document.getElementById(id);
            if (!overlay) return;
            overlay.classList.add('cerrando');
            overlay.classList.remove('modal-visible');

            const finalizar = () => {
                overlay.classList.add('hidden');
                overlay.classList.remove('cerrando');
                const fp = overlay._focoPrevio;
                if (fp && document.body.contains(fp) && !document.querySelector('.modal-overlay.modal-visible')) {
                    fp.focus();
                }
            };
            overlay._timerCierre = setTimeout(finalizar, 180);
        }

        // Cierra el modal visible, o el sidebar mobile si está abierto, con la tecla Escape
        document.addEventListener('keydown', (e) => {
            if (e.key !== 'Escape') return;
            const visible = document.querySelector('.modal-overlay.modal-visible');
            if (visible) {
                if (visible.id === 'modal-confirmar' && typeof _resolverConfirmacion === 'function') {
                    _resolverConfirmacion(false);
                    return;
                }
                cerrarModal(visible.id);
                return;
            }
            const sidebar = document.getElementById('sidebar-app');
            if (sidebar && !sidebar.classList.contains('-translate-x-full')) cerrarSidebarMobile();
        });

        // Mantiene el foco dentro del modal abierto: con Tab no se escapa a la página de atrás.
        document.addEventListener('keydown', (e) => {
            if (e.key !== 'Tab') return;
            const modal = document.querySelector('.modal-overlay.modal-visible');
            if (!modal) return;
            const enfocables = Array.from(modal.querySelectorAll(
                'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
            )).filter(el => el.offsetParent !== null);
            if (!enfocables.length) return;

            const primero = enfocables[0];
            const ultimo = enfocables[enfocables.length - 1];
            if (e.shiftKey && (document.activeElement === primero || !modal.contains(document.activeElement))) {
                e.preventDefault();
                ultimo.focus();
            } else if (!e.shiftKey && (document.activeElement === ultimo || !modal.contains(document.activeElement))) {
                e.preventDefault();
                primero.focus();
            }
        });

        // FASE 2: pone un botón en estado "cargando" para evitar doble clic / doble insert
        // en acciones async. Devuelve una función para restaurarlo a su estado original.
        function botonCargando(btn, textoCargando) {
            if (!btn) return () => {};
            const textoOriginal = btn.innerHTML;
            const disabledOriginal = btn.disabled;
            btn.disabled = true;
            btn.innerHTML = `<span class="btn-spinner"></span>${textoCargando || 'Guardando...'}`;
            return () => {
                btn.disabled = disabledOriginal;
                btn.innerHTML = textoOriginal;
            };
        }

        // =========================================================================
        // MEJORAS: Toasts, confirmaciones, manejo de errores y modo claro/oscuro
        // =========================================================================

        // Muestra un aviso pequeño y no intrusivo en la esquina, en vez de un alert() nativo.
        function mostrarToast(mensaje, tipo) {
            const cont = document.getElementById('contenedor-toasts');
            if (!cont) return;
            const icono = tipo === 'exito' ? '✅' : tipo === 'error' ? '⚠️' : 'ℹ️';
            const el = document.createElement('div');
            el.className = `toast-item toast-${tipo || 'info'}`;
            const ico = document.createElement('span');
            ico.textContent = icono;
            const txt = document.createElement('span');
            txt.className = 'flex-1';
            txt.textContent = String(mensaje || '');
            el.append(ico, txt);
            cont.appendChild(el);
            setTimeout(() => {
                el.classList.add('toast-saliendo');
                setTimeout(() => el.remove(), 200);
            }, 4000);
        }

        // Reemplaza confirm() nativo con un modal propio. Uso: if (await confirmarAccion('¿Seguro?')) { ... }
        function confirmarAccion(mensaje, textoBoton) {
            return new Promise((resolve) => {
                const overlay = document.getElementById('modal-confirmar');
                const msj = document.getElementById('modal-confirmar-mensaje');
                const btnAceptar = document.getElementById('modal-confirmar-aceptar');
                const btnCancelar = document.getElementById('modal-confirmar-cancelar');
                if (!overlay || !msj || !btnAceptar || !btnCancelar) {
                    resolve(false);
                    return;
                }

                if (typeof _resolverConfirmacion === 'function') _resolverConfirmacion(false);

                msj.innerText = mensaje;
                btnAceptar.innerText = textoBoton || 'Confirmar';

                const onAceptar = () => finalizar(true);
                const onCancelar = () => finalizar(false);
                const onOverlay = (ev) => { if (ev.target === overlay) finalizar(false); };

                function finalizar(resultado) {
                    if (_resolverConfirmacion !== finalizar) return;
                    _resolverConfirmacion = null;
                    btnAceptar.removeEventListener('click', onAceptar);
                    btnCancelar.removeEventListener('click', onCancelar);
                    overlay.removeEventListener('click', onOverlay);
                    cerrarModal('modal-confirmar');
                    resolve(resultado);
                }

                _resolverConfirmacion = finalizar;
                btnAceptar.addEventListener('click', onAceptar);
                btnCancelar.addEventListener('click', onCancelar);
                overlay.addEventListener('click', onOverlay);
                abrirModal('modal-confirmar');
            });
        }

        // Envuelve una operación de Supabase (o cualquier promesa) mostrando un toast de error
        // amigable si algo falla, en vez de dejar la acción morir en silencio.
        async function conManejoDeErrores(fn, mensajeError) {
            try {
                return await fn();
            } catch (err) {
                console.error(err);
                const sinConexion = !navigator.onLine || /network|fetch/i.test(err?.message || '');
                mostrarToast(
                    sinConexion
                        ? 'No se pudo guardar: revisa tu conexión a internet.'
                        : (mensajeError || 'Ocurrió un error. Intenta de nuevo.'),
                    'error'
                );
                return null;
            }
        }

        // --- Modo claro / oscuro ---
        function aplicarTema(tema) {
            document.documentElement.setAttribute('data-theme', tema);
            document.getElementById('icono-tema-luna')?.classList.toggle('hidden', tema === 'light');
            document.getElementById('icono-tema-sol')?.classList.toggle('hidden', tema !== 'light');
            localStorage.setItem('mm-tema', tema);
        }
        function alternarTema() {
            const actual = document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
            aplicarTema(actual === 'light' ? 'dark' : 'light');
        }
        (function inicializarTema() {
            const guardado = localStorage.getItem('mm-tema');
            if (guardado === 'light') aplicarTema('light');
        })();

        window.addEventListener('DOMContentLoaded', async () => {
            verificarLiderEnRegistro();
            const { data } = await supabaseClient.auth.getSession();
            const hash = HASH_INICIAL || window.location.hash || '';
            // "recovery" = olvidé mi contraseña. "invite" = el Líder me invitó desde Supabase.
            const esRecuperacion = /type=(recovery|password_recovery|invite)/.test(hash);
            if (esRecuperacion) {
                document.getElementById('auth-screen').classList.add('hidden');
                document.getElementById('app-screen').classList.add('hidden');
                document.getElementById('recovery-screen').classList.remove('hidden');
            } else if (data.session) {
                await iniciarAppConSesion(data.session);
            } else {
                document.getElementById('auth-screen').classList.remove('hidden');
            }
            document.getElementById('cargando-inicial')?.remove();
        });

