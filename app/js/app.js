import * as api from './api.js';
import { VERSION } from './version.js';
import { BUILD } from './config.js';
import { $, avisar } from './ui.js';
import { montarInventario } from './inventario.js';
import { montarTablero } from './tablero.js';
import { montarSolicitudes } from './solicitudes.js';
import { montarPrestamos } from './prestamos.js';
import { montarAdmin } from './admin.js';
import { montarUnidades } from './unidades.js';
import { montarDirectorios } from './directorios.js';
import { montarHerramientas } from './herramientas.js';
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

const NOMBRES = { unidad: 'Unidad', oficina_regional: 'Oficina regional', coordinacion: 'Coordinación', admin: 'Administrador' };

async function iniciar() {
  if (!api.configurada) return mostrarLogin('La app aún no está conectada a la base de datos (falta configurar config.js).');
  if (!(await api.sesionActiva())) {
    const porInactividad = sessionStorage.getItem('cierre_inactividad');
    sessionStorage.removeItem('cierre_inactividad');
    return mostrarLogin(porInactividad ? 'Su sesión se cerró por inactividad. Vuelva a entrar.' : '');
  }
  const enlace = window.__TIPO_ENLACE__; window.__TIPO_ENLACE__ = null;
  let perfil;
  try { perfil = await api.miPerfil(); } catch (e) { await api.logout(); return mostrarLogin(e.message); }
  // La 2FA va primero: con ella registrada, Supabase solo deja cambiar la contraseña en sesión verificada.
  if (!(await verificarDosPasos(perfil))) { await api.logout(); return mostrarLogin(); }
  // Llegó desde el correo de invitación o de recuperación: define su contraseña.
  if (enlace === 'invite' || enlace === 'recovery') {
    await pedirContrasenaNueva(enlace === 'invite' ? 'Bienvenido: defina su contraseña' : 'Defina su contraseña nueva');
  }
  const ctx = {
    perfil, ...(await api.catalogos()),
    central: ['coordinacion', 'admin'].includes(perfil.nivel),
    admin: perfil.nivel === 'admin',
    unidadPropia: null,
  };
  ctx.unidadPropia = ctx.unidades.find(u => u.clues === perfil.clues) || null;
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
    tablero: () => montarTablero($('#vista-tablero'), ctx),
    solicitudes: () => montarSolicitudes($('#vista-solicitudes'), ctx),
    prestamos: () => montarPrestamos($('#vista-prestamos'), ctx),
    unidades: () => montarUnidades($('#vista-unidades'), ctx),
    directorios: () => montarDirectorios($('#vista-directorios'), ctx),
    herramientas: () => montarHerramientas($('#vista-herramientas'), ctx),
    admin: () => montarAdmin($('#vista-admin'), ctx),
    bitacora: async () => (await import('./bitacora.js')).montarBitacora($('#vista-bitacora'), ctx),
  };
  $('#pestanas').onclick = (e) => {
    const v = e.target.dataset.vista; if (!v) return;
    document.querySelectorAll('#pestanas button').forEach(b => b.classList.toggle('activa', b === e.target));
    document.querySelectorAll('.vista').forEach(d => { d.hidden = d.id !== `vista-${v}`; });
    vistas[v]();
  };
  vistas.inventario();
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
$('#salir').onclick = async () => { await api.logout(); location.reload(); };

iniciar().catch(e => avisar(e.message));
