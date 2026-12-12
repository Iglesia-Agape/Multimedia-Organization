        let promesaJsPDF = null;
        function cargarJsPDF() {
            if (window.jspdf && window.jspdf.jsPDF) return Promise.resolve(window.jspdf);
            if (promesaJsPDF) return promesaJsPDF;
            promesaJsPDF = new Promise((resolver, rechazar) => {
                const s = document.createElement('script');
                s.src = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js';
                s.onload = () => window.jspdf && window.jspdf.jsPDF
                    ? resolver(window.jspdf)
                    : rechazar(new Error('jsPDF no está disponible.'));
                s.onerror = () => { promesaJsPDF = null; rechazar(new Error('No se pudo descargar jsPDF.')); };
                document.head.appendChild(s);
            });
            return promesaJsPDF;
        }

        async function descargarReportePDF() {
            if (!esLider()) return;
            const restaurarBoton = botonCargando(document.getElementById('boton-descargar-reporte'), 'Generando...');
            try {

            const { data: tareasActivas } = await supabaseClient.from('tareas').select('*').eq('eliminada', false).eq('archivada', false);
            const { data: tareasEliminadas } = await supabaseClient.from('tareas').select('*').eq('eliminada', true).eq('archivada', false);
            const { data: segmentos } = await supabaseClient.from('segmentos').select('id, nombre, tablero_id');
            const { data: tableros } = await supabaseClient.from('tableros').select('id, titulo');

            const mapaSeg = {}; (segmentos || []).forEach(s => mapaSeg[s.id] = s);
            const mapaTab = {}; (tableros || []).forEach(t => mapaTab[t.id] = t.titulo);

            // Las tareas borradas solo se incluyen en el reporte si ya estaban Finalizadas (conservan su crédito).
            const tareasEliminadasFinalizadas = (tareasEliminadas || []).filter(t => {
                const seg = mapaSeg[t.segmento_id];
                return esColumnaFinal(seg);
            });
            const tareas = [...(tareasActivas || []), ...tareasEliminadasFinalizadas];

            const porArea = {};
            const porMiembro = {};
            let totalFinalizado = 0;

            (tareas || []).forEach(t => {
                const seg = mapaSeg[t.segmento_id];
                const nombreArea = seg ? (mapaTab[seg.tablero_id] || 'Sin área') : 'Sin área';
                const esFin = esColumnaFinal(seg);
                if (esFin) totalFinalizado++;

                if (!porArea[nombreArea]) porArea[nombreArea] = { total: 0, finalizado: 0 };
                porArea[nombreArea].total++;
                if (esFin) porArea[nombreArea].finalizado++;

                const listaResp = listaResponsablesDe(t);
                const respsParaConteo = listaResp.length ? listaResp : ['Sin asignar'];
                respsParaConteo.forEach(resp => {
                    if (!porMiembro[resp]) porMiembro[resp] = { total: 0, finalizado: 0 };
                    porMiembro[resp].total++;
                    if (esFin) porMiembro[resp].finalizado++;
                });
            });

            let jsPDF;
            try {
                ({ jsPDF } = await cargarJsPDF());
            } catch (err) {
                mostrarToast('No se pudo cargar el generador de PDF. Revisa tu conexión.', 'error');
                return;
            }
            const doc = new jsPDF();
            let y = 20;
            const indigo = [79, 70, 229];
            const verde = [16, 185, 129];
            const gris = [100, 100, 100];

            // Franja de color superior
            doc.setFillColor(...indigo);
            doc.rect(0, 0, 210, 14, 'F');
            doc.setTextColor(255, 255, 255);
            doc.setFontSize(13);
            doc.text('MINISTERIO MEDIA', 14, 9.5);
            y = 26;

            doc.setTextColor(20, 20, 20);
            doc.setFontSize(17);
            doc.text('Reporte de Actividad', 14, y); y += 7;
            doc.setFontSize(9);
            doc.setTextColor(...gris);
            doc.text(`Generado el ${new Date().toLocaleDateString('es-HN', { dateStyle: 'long' })} por ${OPERADOR_ACTUAL}`, 14, y); y += 12;

            doc.setTextColor(...indigo);
            doc.setFontSize(13);
            doc.text('Resumen General', 14, y); y += 2;
            doc.setDrawColor(...indigo);
            doc.line(14, y, 70, y); y += 6;
            doc.setFontSize(10);
            doc.setTextColor(20, 20, 20);
            doc.text(`Total de tareas activas: ${tareas.length}`, 14, y); y += 6;
            doc.setTextColor(...verde);
            doc.text(`Finalizadas: ${totalFinalizado}`, 14, y); y += 6;
            const efGeneral = tareas.length > 0 ? Math.round((totalFinalizado / tareas.length) * 100) : 100;
            doc.setTextColor(...indigo);
            doc.text(`Eficiencia general: ${efGeneral}%`, 14, y); y += 4;
            doc.setFillColor(230, 230, 235);
            doc.roundedRect(14, y, 100, 3, 1.5, 1.5, 'F');
            doc.setFillColor(...indigo);
            doc.roundedRect(14, y, Math.max(efGeneral, 3), 3, 1.5, 1.5, 'F');
            y += 12;

            doc.setTextColor(...indigo);
            doc.setFontSize(13);
            doc.text('Por Espacio de Trabajo', 14, y); y += 2;
            doc.line(14, y, 70, y); y += 7;
            doc.setFontSize(9);
            Object.entries(porArea).forEach(([area, d]) => {
                const pct = d.total > 0 ? Math.round((d.finalizado / d.total) * 100) : 0;
                doc.setTextColor(20, 20, 20);
                doc.text(`${area}: ${d.finalizado}/${d.total} finalizadas`, 14, y);
                doc.setFillColor(230, 230, 235);
                doc.roundedRect(140, y - 2.6, 40, 3, 1.5, 1.5, 'F');
                doc.setFillColor(...verde);
                doc.roundedRect(140, y - 2.6, Math.max((pct / 100) * 40, 1), 3, 1.5, 1.5, 'F');
                doc.setTextColor(...gris);
                doc.text(`${pct}%`, 183, y);
                y += 7;
                if (y > 270) { doc.addPage(); y = 20; }
            });
            y += 6;

            doc.setTextColor(...indigo);
            doc.setFontSize(13);
            doc.text('Por Miembro del Equipo', 14, y); y += 2;
            doc.line(14, y, 70, y); y += 7;
            doc.setFontSize(9);
            Object.entries(porMiembro).forEach(([nombre, d]) => {
                const pct = d.total > 0 ? Math.round((d.finalizado / d.total) * 100) : 0;
                doc.setTextColor(20, 20, 20);
                doc.text(`${nombre}: ${d.finalizado}/${d.total} finalizadas`, 14, y);
                doc.setFillColor(230, 230, 235);
                doc.roundedRect(140, y - 2.6, 40, 3, 1.5, 1.5, 'F');
                doc.setFillColor(...indigo);
                doc.roundedRect(140, y - 2.6, Math.max((pct / 100) * 40, 1), 3, 1.5, 1.5, 'F');
                doc.setTextColor(...gris);
                doc.text(`${pct}%`, 183, y);
                y += 7;
                if (y > 270) { doc.addPage(); y = 20; }
            });

            doc.save(`reporte-multimedia-${fechaLocalISO(new Date())}.pdf`);
            } finally {
                restaurarBoton();
            }
        }

        async function reiniciarMetricas() {
            if (!esLider()) return;
            if (!await confirmarAccion('Esto archivará TODAS las tareas activas actuales de todos los espacios (no se borran, solo dejan de contar en las métricas). Recomendamos descargar el reporte PDF antes de continuar. ¿Continuar?', 'Reiniciar métricas')) return;
            await conManejoDeErrores(async () => {
                await sb(supabaseClient.from('tareas').update({ archivada: true }).eq('archivada', false).eq('eliminada', false));
                await cargarMetricaGeneralEquipo();
                if (tableroActualId) await cargarColumnasYTasks();
                mostrarToast('Métricas reiniciadas. Las tareas anteriores quedaron archivadas, no se perdieron.', 'exito');
            }, 'No se pudieron reiniciar las métricas.');
        }

        async function cargarMetricaGeneralEquipo() {
            const { data: todosLosSegmentos } = await supabaseClient.from('segmentos').select('id, nombre');
            const { data: todasLasTareas } = await supabaseClient.from('tareas').select('segmento_id, fecha_entrega').eq('eliminada', false).eq('archivada', false);
            const { data: eliminadasCredito } = await supabaseClient.from('tareas').select('segmento_id').eq('eliminada', true).eq('archivada', false);

            if (!todosLosSegmentos || !todasLasTareas) return;

            const mapaSegmentos = {};
            todosLosSegmentos.forEach(s => { mapaSegmentos[s.id] = (s.nombre || '').toLowerCase(); });

            let porHacer = 0, enProceso = 0, finalizado = 0, vencidas = 0;
            const hoy = new Date();

            todasLasTareas.forEach(t => {
                const nombreCol = mapaSegmentos[t.segmento_id] || '';
                const esFin = esNombreFinal(nombreCol);
                const esPro = nombreCol.match(/(proceso|haciendo)/);
                const esHac = nombreCol.match(/(hacer|pendiente)/);

                if (esFin) finalizado++;
                else if (esPro) enProceso++;
                else if (esHac) porHacer++;

                if (t.fecha_entrega && !esFin) {
                    const limite = new Date(t.fecha_entrega + 'T23:59:59');
                    if (limite < hoy) vencidas++;
                }
            });

            // El trabajo finalizado conserva su crédito en las métricas aunque después se haya borrado la tarea.
            let finalizadasYaBorradas = 0;
            (eliminadasCredito || []).forEach(t => {
                const nombreCol = mapaSegmentos[t.segmento_id] || '';
                if (esNombreFinal(nombreCol)) finalizadasYaBorradas++;
            });
            finalizado += finalizadasYaBorradas;

            const total = todasLasTareas.length + finalizadasYaBorradas;
            const eficiencia = total > 0 ? Math.round((finalizado / total) * 100) : 100;

            document.getElementById('mg-por-hacer').innerText = porHacer;
            document.getElementById('mg-en-proceso').innerText = enProceso;
            document.getElementById('mg-finalizado').innerText = finalizado;
            document.getElementById('mg-vencidas').innerText = vencidas;
            document.getElementById('mg-total').innerText = total;
            document.getElementById('mg-eficiencia').innerText = eficiencia + '%';
        }
        function cerrarModalConfiguracion() { cerrarModal('modal-configuracion'); }

        async function agregarMiembroEquipo() {
            if (!esLider()) return;
            const nombre = document.getElementById('config-nombre-miembro').value.trim();
            const correo = document.getElementById('config-correo-miembro').value.trim();
            const rol = document.getElementById('config-rol-miembro').value;

            if(!nombre || !correo) return mostrarToast('Completa los datos necesarios.', 'error');
            if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo)) return mostrarToast('El correo no es válido.', 'error');
            if (cacheMiembros.some(m => (m.correo || '').toLowerCase() === correo.toLowerCase())) {
                return mostrarToast('Ese correo ya está en el equipo.', 'error');
            }
            if (cacheMiembros.some(m => (m.nombre || '').trim().toLowerCase() === nombre.toLowerCase())) {
                return mostrarToast('Ya existe un miembro con ese nombre.', 'error');
            }

            const restaurarBoton = botonCargando(document.getElementById('boton-agregar-miembro'), 'Agregando...');
            try {
                await conManejoDeErrores(async () => {
                    await sb(supabaseClient.from('miembros').insert([{ nombre, correo, rol }]));
                    document.getElementById('config-nombre-miembro').value = '';
                    document.getElementById('config-correo-miembro').value = '';
                    await sincronizarMiembrosYSelects();
                    renderizarListaConfigMiembros();
                    mostrarToast('Miembro agregado.', 'exito');
                }, 'No se pudo agregar el miembro.');
            } finally {
                restaurarBoton();
            }
        }

        async function removerMiembroEquipo(id) {
            if (!esLider()) return;
            if(!await confirmarAccion("¿Remover el acceso de este miembro? Podrás reactivarlo después si fue un error.", 'Remover')) return;
            await conManejoDeErrores(async () => {
                await sb(supabaseClient.from('miembros').update({ activo: false }).eq('id', id));
                await sincronizarMiembrosYSelects();
                renderizarListaConfigMiembros();
            }, 'No se pudo remover el acceso.');
        }

        async function reactivarMiembroEquipo(id) {
            if (!esLider()) return;
            await conManejoDeErrores(async () => {
                await sb(supabaseClient.from('miembros').update({ activo: true }).eq('id', id));
                await sincronizarMiembrosYSelects();
                renderizarListaConfigMiembros();
                mostrarToast('Acceso reactivado.', 'exito');
            }, 'No se pudo reactivar el acceso.');
        }

