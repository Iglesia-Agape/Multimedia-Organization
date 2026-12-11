        // Antes de que alguien se registre, revisamos si ya existe un Líder en el equipo.
        // Esta consulta funciona sin sesión gracias a la política de lectura pública en "miembros".
        async function verificarLiderEnRegistro() {
            const opt = document.getElementById('opt-lider-auth');
            if (!opt) return;

            // Consulta la función SQL public.existe_lider(), que se puede llamar sin sesión.
            // Antes se leía la tabla "miembros" sin sesión, y eso exponía los correos del equipo.
            let hayLider = false;
            const { data, error } = await supabaseClient.rpc('existe_lider');
            if (error) {
                // Respaldo para cuando el SQL de seguridad todavía no está aplicado.
                const { data: filas } = await supabaseClient.from('miembros').select('id').eq('rol', 'Líder').limit(1);
                hayLider = !!(filas && filas.length);
            } else {
                hayLider = data === true;
            }
            if (hayLider) opt.remove();
        }

        supabaseClient.auth.onAuthStateChange((event, session) => {
            if (event === 'SIGNED_OUT') {
                tableroActualId = null; tableroActualTitulo = ''; OPERADOR_ACTUAL = null;
                cacheMiembros = []; cacheEventos = []; responsablesSeleccionados = []; textoBusquedaActual = '';
                if (canalRealtime) { supabaseClient.removeChannel(canalRealtime); canalRealtime = null; }
                if (canalPresencia) { supabaseClient.removeChannel(canalPresencia); canalPresencia = null; }
                document.getElementById('app-screen').classList.add('hidden');
                document.getElementById('auth-screen').classList.remove('hidden');
            }
            if (event === 'PASSWORD_RECOVERY') {
                document.getElementById('auth-screen').classList.add('hidden');
                document.getElementById('app-screen').classList.add('hidden');
                document.getElementById('recovery-screen').classList.remove('hidden');
            }
        });

        function alternarModoAuth() {
            MODO_REGISTRO = !MODO_REGISTRO;
            document.getElementById('auth-error').classList.add('hidden');
            document.getElementById('auth-campos-registro').classList.toggle('hidden', !MODO_REGISTRO);
            document.getElementById('auth-titulo').innerText = MODO_REGISTRO ? 'Crear Cuenta' : 'Iniciar Sesión';
            document.getElementById('auth-boton-principal').innerText = MODO_REGISTRO ? 'Registrarme' : 'Entrar';
            document.getElementById('auth-texto-toggle').innerText = MODO_REGISTRO ? '¿Ya tienes cuenta?' : '¿No tienes cuenta?';
            document.getElementById('auth-boton-toggle').innerText = MODO_REGISTRO ? 'Inicia sesión' : 'Regístrate';
            document.getElementById('auth-olvide-contrasena').classList.toggle('hidden', MODO_REGISTRO);
        }

        function mostrarErrorAuth(msg) {
            const el = document.getElementById('auth-error');
            el.innerText = msg;
            el.classList.remove('hidden');
        }

        const SVG_OJO_ABIERTO = `<path stroke-linecap="round" stroke-linejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"/><path stroke-linecap="round" stroke-linejoin="round" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"/>`;
        const SVG_OJO_CERRADO = `<path stroke-linecap="round" stroke-linejoin="round" d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858 3.03a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 5.411m0 0L21 21"/>`;

        window.togglePassword = function togglePassword(inputId = 'auth-password', iconoId = 'icono-ojo-password') {
            const input = document.getElementById(inputId);
            const icono = document.getElementById(iconoId);
            if (!input) return;
            const mostrar = input.type === 'password';
            input.type = mostrar ? 'text' : 'password';
            if (icono) icono.innerHTML = mostrar ? SVG_OJO_CERRADO : SVG_OJO_ABIERTO;
        };

        async function manejarLogin() {
            const correo = document.getElementById('auth-correo').value.trim();
            const password = document.getElementById('auth-password').value;
            if (!correo || !password) return mostrarErrorAuth('Completa correo y contraseña.');

            document.getElementById('auth-error').classList.add('hidden');

            // Evita doble envío si se pulsa dos veces (doble cuenta o doble intento).
            const restaurarBoton = botonCargando(
                document.getElementById('auth-boton-principal'),
                MODO_REGISTRO ? 'Creando cuenta...' : 'Entrando...'
            );

            try {
                if (MODO_REGISTRO) {
                    const nombre = document.getElementById('auth-nombre').value.trim();
                    const rol = document.getElementById('auth-rol').value;
                    if (!nombre) { mostrarErrorAuth('Escribe tu nombre completo.'); return; }
                    if (password.length < 8) { mostrarErrorAuth('La contraseña debe tener al menos 8 caracteres.'); return; }

                    const { data, error } = await supabaseClient.auth.signUp({
                        email: correo,
                        password,
                        options: {
                            data: { nombre, rol },
                            emailRedirectTo: window.location.origin + window.location.pathname
                        }
                    });
                    if (error) { mostrarErrorAuth(error.message); return; }

                    if (!data.session) {
                        mostrarErrorAuth('Cuenta creada. Revisa tu correo para confirmar antes de entrar.');
                        return;
                    }
                    await iniciarAppConSesion(data.session);
                } else {
                    const { data, error } = await supabaseClient.auth.signInWithPassword({ email: correo, password });
                    if (error) { mostrarErrorAuth('Correo o contraseña incorrectos.'); return; }
                    await iniciarAppConSesion(data.session);
                }
            } finally {
                restaurarBoton();
            }
        }

        async function solicitarRecuperarContrasena() {
            const correo = document.getElementById('auth-correo').value.trim();
            if (!correo) return mostrarErrorAuth('Escribe tu correo arriba primero, luego haz clic en "¿Olvidaste tu contraseña?".');
            document.getElementById('auth-error').classList.add('hidden');

                            const { error } = await supabaseClient.auth.resetPasswordForEmail(correo, {
                    redirectTo: window.location.origin + window.location.pathname
                });
                if (error) return mostrarErrorAuth(error.message);
                // Antes salía en el cuadro rojo de error. Es un mensaje de éxito.
                document.getElementById('auth-error').classList.add('hidden');
                mostrarToast('Te enviamos un correo con un link para crear una nueva contraseña. Revisa tu bandeja (y spam).', 'exito');
        }

        async function guardarNuevaContrasena() {
            const nueva = document.getElementById('recovery-password').value;
            const elError = document.getElementById('recovery-error');
            elError.classList.add('hidden');
            if (!nueva || nueva.length < 8) {
                elError.innerText = 'La contraseña debe tener al menos 8 caracteres.';
                elError.classList.remove('hidden');
                return;
            }
            const { error } = await supabaseClient.auth.updateUser({ password: nueva });
            if (error) {
                elError.innerText = error.message;
                elError.classList.remove('hidden');
                return;
            }
            document.getElementById('recovery-screen').classList.add('hidden');
            const { data } = await supabaseClient.auth.getSession();
            await iniciarAppConSesion(data.session);
        }

        async function cerrarSesion() {
            if (!await confirmarAccion('¿Cerrar sesión?', 'Cerrar sesión')) return;
            await supabaseClient.auth.signOut();
        }

        async function iniciarAppConSesion(session) {
            document.getElementById('auth-screen').classList.add('hidden');
            document.getElementById('app-screen').classList.remove('hidden');
            document.getElementById('tablero-columnas').innerHTML = '';
            registrarServiceWorker();
            await sincronizarMiembrosYSelects(session);
            if (accesoRemovido) { accesoRemovido = false; return; }
            await cargarAnunciosDesdeSupabase();
            mostrarVistaTablero();
            await cargarEspaciosDeTrabajo({ seleccionarPrimero: true });
            if (tableroActualId) await cargarColumnasYTasks();
            await cargarNotificaciones();
            suprimirRealtimeTareasHasta = Date.now() + 1500;
            configurarRealtime(session);
            verificarTareasPorVencer();
        }

        // Al abrir la app, revisa si el usuario tiene tareas asignadas que vencen hoy o mañana
        // y muestra un aviso. No requiere que nadie recuerde avisar manualmente.
        async function verificarTareasPorVencer() {
            if (!OPERADOR_ACTUAL) return;
            try {
                const hoy = new Date();
                const hoyStr = fechaLocalISO(hoy);
                const mañana = new Date(hoy); mañana.setDate(mañana.getDate() + 1);
                const mañanaStr = fechaLocalISO(mañana);

                const { data: segmentos } = await supabaseClient.from('segmentos').select('id, nombre');
                const idsNoFinalizados = (segmentos || [])
                    .filter(s => !esColumnaFinal(s))
                    .map(s => s.id);
                if (!idsNoFinalizados.length) return;

                const { data: tareas } = await supabaseClient.from('tareas').select('titulo, fecha_entrega, responsables, responsable, segmento_id')
                    .eq('eliminada', false).eq('archivada', false)
                    .in('fecha_entrega', [hoyStr, mañanaStr])
                    .in('segmento_id', idsNoFinalizados);

                const mias = (tareas || []).filter(t => listaResponsablesDe(t).includes(OPERADOR_ACTUAL));
                if (!mias.length) return;

                const vencenHoy = mias.filter(t => t.fecha_entrega === hoyStr).length;
                const vencenMañana = mias.length - vencenHoy;
                const partes = [];
                if (vencenHoy) partes.push(`${vencenHoy} vence${vencenHoy === 1 ? '' : 'n'} hoy`);
                if (vencenMañana) partes.push(`${vencenMañana} vence${vencenMañana === 1 ? '' : 'n'} mañana`);
                mostrarToast(`Tienes tareas por vencer: ${partes.join(' y ')}.`, 'info');
            } catch (err) {
                console.warn('No se pudo revisar tareas por vencer:', err); // silencioso: no interrumpe el inicio de la app
            }
        }

        // Avisa a todos los miembros conectados cuando algo cambia (tareas, espacios, anuncios)
        // para que vean los cambios sin tener que recargar la página manualmente.
