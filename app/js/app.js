import * as api from './api.js';
import { VERSION } from './version.js';
import { BUILD } from './config.js';
import { $, avisar, pedir } from './ui.js';
import { montarInventario } from './inventario.js';
import { montarRatificacion } from './ratificacion.js';
import { montarTablero } from './tablero.js';
import { montarSolicitudes } from './solicitudes.js';
import { montarPrestamos } from './prestamos.js';
import { montarBajas } from './bajas.js';
import { montarNecesidades } from './necesidades.js';
import { montarMantenimiento } from './mantenimiento.js';
import { vigilarAvisos } from './avisos.js';
import { iniciarAyuda } from './ayuda.js';
import { montarExpediente } from './expediente.js';
import { montarProyectos } from './proyectos.js';
import { montarAdmin } from './admin.js';
import { montarPendientes } from './pendientes.js';
import { montarUnidades } from './unidades.js';
import { montarDirectorios } from './directorios.js';
import { montarHerramientas } from './herramientas.js';
import { montarValidacion } from './validacion.js';
import * as local from './sinconexion.js';
import { pedirContrasenaNueva, pedirRecuperacion, verificarDosPasos } from './seguridad.js';

// Sin encabezados de seguridad (GitHub Pages no los permite) se impide que otra página muestre la app dentro
// de un marco para engañar al usuario (clickjacking). En GoDaddy además lo bloquea el encabezado del servidor.
if (window.top !== window.self) {
  document.body.innerHTML = '<p style="padding:24px">Abra la app directamente en su propia pestaña.</p>';
  throw new Error('La app no se muestra dentro de otra página');
}

// Versión visible en el inicio de sesión y en el encabezado.
const textoVersion = `v${VERSION}${BUILD ? ' · ' + BUILD : ''}`;
document.querySelectorAll('[data-version]').forEach(e => { e.textContent = textoVersion; });

// Cierre de sesión automático tras 30 minutos sin usar la app (protocolo de seguridad).
export const INACTIVIDAD_MS = 30 * 60 * 1000;
let ultimaActividad = Date.now();
let vigilando = false;
function vigilarInactividad() {
  ultimaActividad = Date.now();
  if (vigilando) return;
  vigilando = true;
  const marcar = () => { ultimaActividad = Date.now(); };
  ['click', 'keydown', 'mousemove', 'scroll', 'touchstart'].forEach(e => document.addEventListener(e, marcar, { passive: true }));
  // Se revisa cada 30 s comparando la hora (funciona aunque el navegador frene la pestaña en segundo plano).
  setInterval(async () => {
    if ($('#app').hidden || Date.now() - ultimaActividad < INACTIVIDAD_MS) return;
    sessionStorage.setItem('cierre_inactividad', '1');
    await api.logout();
    location.reload();
  }, 30 * 1000);
}

// Guarda la app en el equipo (service worker) para poder abrirla sin internet durante una visita de validación.
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});

const NOMBRES = { unidad: 'Unidad', oficina_regional: 'Oficina regional', coordinacion: 'Coordinación', admin: 'Administrador' };

async function iniciar() {
  if (!api.configurada) return mostrarLogin('La app aún no está conectada a la base de datos (falta configurar config.js).');
  const porInactividad = sessionStorage.getItem('cierre_inactividad');
  sessionStorage.removeItem('cierre_inactividad');
  if (!navigator.onLine) {
    if (await iniciarSinConexion()) return;
    return mostrarLogin(porInactividad ? 'Su sesión se cerró por inactividad. Para volver a entrar necesita conexión.'
      : 'No hay conexión a internet. Para entrar necesita conexión; lo capturado en este equipo se enviará al volver a entrar.');
  }
  if (!(await api.sesionActiva())) return mostrarLogin(porInactividad ? 'Su sesión se cerró por inactividad. Vuelva a entrar.' : '');
  const enlace = window.__TIPO_ENLACE__; window.__TIPO_ENLACE__ = null;
  let perfil;
  try { perfil = await api.miPerfil(); } catch (e) {
    // Con señal muy mala el teléfono dice estar conectado pero nada llega: se trabaja con lo guardado.
    if (local.esErrorDeRed(e) && await iniciarSinConexion()) return;
    await api.logout(); return mostrarLogin(e.message);
  }
  // La 2FA va primero: con ella registrada, Supabase solo deja cambiar la contraseña en sesión verificada.
  // Quien llegó desde el correo de invitación o de recuperación define después su contraseña, aunque haya
  // recargado o cerrado la página a medio camino.
  const falta = await api.faltaContrasena();
  if (!(await verificarDosPasos(perfil, falta))) {
    await api.logout();
    return mostrarLogin(falta ? 'Aún no define su contraseña. Para continuar, use «¿Olvidó su contraseña?» y le llegará un enlace nuevo.' : '');
  }
  if (falta) {
    const conVerificacion = (await api.nivelSesion()).currentLevel === 'aal2';
    await pedirContrasenaNueva({ invite: 'Bienvenido: defina su contraseña', recovery: 'Defina su contraseña nueva' }[enlace] || 'Defina su contraseña',
      conVerificacion ? 'Paso 2 de 2: contraseña. La usará para entrar de ahora en adelante.' : '');
  }
  let cat;
  try { cat = await api.catalogos(); } catch (e) { if (local.esErrorDeRed(e) && await iniciarSinConexion()) return; throw e; }
  const ctx = {
    perfil, ...cat,
    central: ['coordinacion', 'admin'].includes(perfil.nivel),
    admin: perfil.nivel === 'admin',
    unidadPropia: null,
  };
  ctx.unidadPropia = ctx.unidades.find(u => u.clues === perfil.clues) || null;
  // Coordinación y administrador hacen las visitas: se guarda lo necesario para abrir la app sin internet,
  // y se envía lo que haya quedado capturado sin conexión.
  if (ctx.central) {
    local.guardarContexto(perfil.user_id, { perfil, unidades: ctx.unidades.map(u => ({ clues: u.clues, nombre: u.nombre })), areas: ctx.areas }).catch(() => {});
    vigilarPendientes(perfil.user_id);
  }
  $('#login').hidden = true; $('#app').hidden = false;
  vigilarInactividad();
  $('#usuario').textContent = `${perfil.nombre} · ${NOMBRES[perfil.nivel]}${ctx.unidadPropia ? ' · ' + ctx.unidadPropia.nombre : ''}`;
  document.querySelectorAll('[data-solo="central"]').forEach(b => { b.hidden = !ctx.central; });
  document.querySelectorAll('[data-solo="region"]').forEach(b => { b.hidden = perfil.nivel === 'unidad'; });
  // La bitácora solo existe para el administrador: su pestaña y su código no se cargan para nadie más.
  if (ctx.admin) {
    const b = document.createElement('button'); b.dataset.vista = 'bitacora'; b.textContent = 'Bitácora';
    $('#pestanas').append(b);
    const v = document.createElement('div'); v.id = 'vista-bitacora'; v.className = 'vista'; v.hidden = true;
    $('main').append(v);
  }
  const vistas = {
    inventario: () => montarInventario($('#vista-inventario'), ctx),
    ratificacion: () => montarRatificacion($('#vista-ratificacion'), ctx),
    tablero: () => montarTablero($('#vista-tablero'), ctx),
    solicitudes: () => montarSolicitudes($('#vista-solicitudes'), ctx),
    prestamos: () => montarPrestamos($('#vista-prestamos'), ctx),
    expediente: () => montarExpediente($('#vista-expediente'), ctx),
    necesidades: () => montarNecesidades($('#vista-necesidades'), ctx),
    bajas: () => montarBajas($('#vista-bajas'), ctx),
    proyectos: () => montarProyectos($('#vista-proyectos'), ctx),
    mantenimiento: () => montarMantenimiento($('#vista-mantenimiento'), ctx),
    unidades: () => montarUnidades($('#vista-unidades'), ctx),
    directorios: () => montarDirectorios($('#vista-directorios'), ctx),
    herramientas: () => montarHerramientas($('#vista-herramientas'), ctx),
    pendientes: () => montarPendientes($('#vista-pendientes'), ctx),
    admin: () => montarAdmin($('#vista-admin'), ctx),
    bitacora: async () => (await import('./bitacora.js')).montarBitacora($('#vista-bitacora'), ctx),
  };
  $('#pestanas').onclick = (e) => {
    const v = e.target.dataset.vista; if (!v) return;
    document.querySelectorAll('#pestanas button').forEach(b => b.classList.toggle('activa', b === e.target));
    document.querySelectorAll('.vista').forEach(d => { d.hidden = d.id !== `vista-${v}`; });
    vistas[v]();
  };
  iniciarAyuda(perfil.nivel);
  vistas.inventario();
  vigilarAvisos(ctx);
}

// Sin internet: solo la validación de inventarios, con las visitas guardadas en este equipo.
// Requiere que la sesión siga abierta en este navegador (si se cerró, hay que entrar con conexión).
async function iniciarSinConexion() {
  const usuario = local.usuarioLocal();
  const guardado = usuario && await local.leerContexto(usuario).catch(() => null);
  if (!guardado) return false;
  const ctx = { ...guardado, central: true, admin: guardado.perfil.nivel === 'admin', unidadPropia: null, sinConexion: true };
  $('#login').hidden = true; $('#paso').hidden = true; $('#app').hidden = false;
  vigilarInactividad();
  $('#usuario').textContent = `${ctx.perfil.nombre} · ${NOMBRES[ctx.perfil.nivel]} · Sin conexión`;
  document.querySelectorAll('#pestanas button').forEach(b => { b.hidden = b.dataset.vista !== 'herramientas'; b.classList.toggle('activa', !b.hidden); });
  document.querySelectorAll('.vista').forEach(d => { d.hidden = d.id !== 'vista-herramientas'; });
  $('#pestanas').onclick = null;
  const raiz = $('#vista-herramientas');
  raiz.innerHTML = '<p class="pendientes-envio" id="volver-en-linea" hidden><strong>Volvió la conexión.</strong> <button type="button">Usar la plataforma completa</button></p><div id="herramienta"></div>';
  $('#volver-en-linea button').onclick = () => location.reload();
  window.addEventListener('online', () => { $('#volver-en-linea').hidden = false; });
  vigilarPendientes(usuario);
  iniciarAyuda(ctx.perfil.nivel);
  await montarValidacion($('#herramienta', raiz), ctx);
  return true;
}

// Envía lo capturado sin conexión al volver la señal (y lo reintenta cada minuto mientras quede algo).
let vigilandoPendientes = false;
function vigilarPendientes(usuario) {
  const enviar = async () => {
    if (!navigator.onLine || !(await local.pendientes(usuario).catch(() => [])).some(p => !p.error)) return;
    const r = await local.sincronizar(usuario);
    if (r.enviados) { avisar(`Se enviaron ${r.enviados} cambio(s) capturados sin conexión`); document.dispatchEvent(new Event('sincronizado')); }
  };
  enviar();
  if (vigilandoPendientes) return;
  vigilandoPendientes = true;
  window.addEventListener('online', enviar);
  setInterval(enviar, 60 * 1000);
}

function mostrarLogin(mensaje = '') {
  $('#app').hidden = true; $('#paso').hidden = true; $('#login').hidden = false;
  $('#login-error').className = 'error'; $('#login-error').textContent = mensaje;
}

$('#form-login').onsubmit = async (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  try { await api.login(f.get('email'), f.get('password')); await iniciar(); }
  catch (err) { $('#login-error').textContent = err.message; }
};
$('#olvide').onclick = async () => {
  const enviado = await pedirRecuperacion();
  mostrarLogin();
  if (enviado) { $('#login-error').textContent = 'Si el correo está registrado, recibirá un enlace en unos minutos.'; $('#login-error').className = 'aviso-ok'; }
};
$('#salir').onclick = async () => {
  // Lo capturado sin conexión no se borra al salir: se envía cuando este usuario vuelva a entrar.
  const usuario = local.usuarioLocal();
  const n = usuario ? (await local.pendientes(usuario).catch(() => [])).length : 0;
  if (n && !(await pedir('Salir', `<p>Hay ${n} cambio(s) de validación guardados en este equipo que aún no se envían.
    Se quedan guardados y se enviarán cuando vuelva a entrar con su usuario en este mismo equipo y navegador.</p>`, 'Salir de todos modos'))) return;
  await api.logout(); location.reload();
};

iniciar().catch(e => avisar(e.message));
