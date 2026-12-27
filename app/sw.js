// Service worker: guarda los archivos de la app en el equipo para poder abrirla sin internet
// (visitas de validación en unidades con mala señal). Los datos NO pasan por aquí: Supabase siempre va directo.
// Estrategia: primero la red (así siempre se usa la versión publicada) y, si no hay o tarda, la copia guardada.
// Al agregar un archivo a app/ hay que sumarlo a ARCHIVOS (una prueba lo revisa).
// Excepción: datos/cnis (el compendio, varios MB) no se baja por adelantado; cada categoría queda guardada al abrirla.
const VERSION = '1.17.0';
const CACHE = `inventario-app-${VERSION}`;
const ARCHIVOS = [
  './', 'index.html', 'css/app.css', 'vendor/supabase.js',
  'js/admin.js', 'js/api.js', 'js/app.js', 'js/avisos.js', 'js/ayuda.js', 'js/ayuda_textos.js', 'js/bajas.js', 'js/bitacora.js', 'js/catalogos.js', 'js/cnis.js', 'js/config.js', 'js/dictamen.js', 'js/directorios.js', 'js/expediente.js',
  'js/fallas.js', 'js/fallas_informe.js', 'js/gestion.js', 'js/herramientas.js', 'js/impresion.js', 'js/inventario.js', 'js/mantenimiento.js', 'js/necesidades.js', 'js/pendientes.js', 'js/prestamos.js', 'js/proyectos.js', 'js/ratificacion.js', 'js/resumen.js', 'js/seguridad.js', 'js/sinconexion.js',
  'js/solicitudes.js', 'js/tablero.js', 'js/ui.js', 'js/unidades.js', 'js/usuarios.js', 'js/vales.js', 'js/validacion.js', 'js/version.js',
  'plantillas/plantilla_inventario_unidad.xlsx',
];
const ESPERA_MS = 6000;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ARCHIVOS.map(a => new Request(a, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k.startsWith('inventario-app-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    // El enlace de invitación o recuperación trae datos en la dirección: la copia se busca sin ellos.
    const guardada = () => cache.match(req, { ignoreSearch: true })
      .then(r => r || (req.mode === 'navigate' ? cache.match('index.html') : undefined));
    const red = fetch(req).then(r => {
      if (r.ok && r.type === 'basic') cache.put(req, r.clone()).catch(() => {});
      return r;
    });
    // Si la red tarda (señal débil), se usa la copia guardada; la red sigue y actualiza la copia.
    const tarde = new Promise(ok => setTimeout(() => guardada().then(r => r && ok(r)), ESPERA_MS));
    try { return await Promise.race([red, tarde]); }
    catch { return (await guardada()) || Response.error(); }
  })());
});
