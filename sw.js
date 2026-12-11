// Service Worker para notificaciones push del tablero "Ministerio Media".
// Se encarga de dos cosas: mostrar la notificación cuando llega un push,
// y abrir/enfocar la app cuando alguien toca esa notificación.

self.addEventListener('install', (event) => {
    self.skipWaiting();
});

self.addEventListener('activate', (event) => {
    event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
    let datos = { titulo: 'Ministerio Media', cuerpo: 'Tienes una nueva notificación.' };
    try {
        if (event.data) datos = event.data.json();
    } catch (err) {
        if (event.data) datos.cuerpo = event.data.text();
    }

    // El icono es el logo de la app, guardado junto a ella (no depende de internet).
    const logo = new URL('icon-08ea7d18.jpg', self.registration.scope).href;

    const opciones = {
        body: datos.cuerpo || '',
        icon: logo,
        badge: logo,
        tag: datos.tag || ('mm-' + Date.now()),
        data: { url: datos.url || './' }
    };

    event.waitUntil(self.registration.showNotification(datos.titulo || 'Ministerio Media', opciones));
});

self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    const urlDestino = (event.notification.data && event.notification.data.url) || './';

    event.waitUntil(
        self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((listaClientes) => {
            for (const cliente of listaClientes) {
                if ('focus' in cliente) {
                    const enfocado = cliente.focus();
                    return (urlDestino !== './' && 'navigate' in cliente) ? enfocado.then((c) => c && c.navigate(urlDestino)) : enfocado;
                }
            }
            if (self.clients.openWindow) return self.clients.openWindow(urlDestino);
        })
    );
});
