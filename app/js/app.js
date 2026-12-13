import * as api from './api.js';
import { $, avisar } from './ui.js';
import { montarInventario } from './inventario.js';
import { montarSolicitudes } from './solicitudes.js';
import { montarPrestamos } from './prestamos.js';
import { montarAdmin } from './admin.js';
import { montarUnidades } from './unidades.js';
import { montarDirectorios } from './directorios.js';

const NOMBRES = { unidad: 'Unidad', oficina_regional: 'Oficina regional', coordinacion: 'Coordinación', admin: 'Administrador' };

async function iniciar() {
  if (!(await api.sesionActiva())) return mostrarLogin();
  let perfil;
  try { perfil = await api.miPerfil(); } catch (e) { await api.logout(); return mostrarLogin(e.message); }
  const ctx = {
    perfil, ...(await api.catalogos()),
    central: ['coordinacion', 'admin'].includes(perfil.nivel),
    admin: perfil.nivel === 'admin',
    unidadPropia: null,
  };
  ctx.unidadPropia = ctx.unidades.find(u => u.clues === perfil.clues) || null;
  $('#login').hidden = true; $('#app').hidden = false;
  $('#usuario').textContent = `${perfil.nombre} · ${NOMBRES[perfil.nivel]}${ctx.unidadPropia ? ' · ' + ctx.unidadPropia.nombre : ''}`;
  document.querySelectorAll('[data-solo="central"]').forEach(b => { b.hidden = !ctx.central; });
  document.querySelectorAll('[data-solo="region"]').forEach(b => { b.hidden = perfil.nivel === 'unidad'; });
  const vistas = {
    inventario: () => montarInventario($('#vista-inventario'), ctx),
    solicitudes: () => montarSolicitudes($('#vista-solicitudes'), ctx),
    prestamos: () => montarPrestamos($('#vista-prestamos'), ctx),
    unidades: () => montarUnidades($('#vista-unidades'), ctx),
    directorios: () => montarDirectorios($('#vista-directorios'), ctx),
    admin: () => montarAdmin($('#vista-admin'), ctx),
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
  $('#app').hidden = true; $('#login').hidden = false; $('#login-error').textContent = mensaje;
}

$('#form-login').onsubmit = async (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  try { await api.login(f.get('email'), f.get('password')); await iniciar(); }
  catch (err) { $('#login-error').textContent = err.message; }
};
$('#salir').onclick = async () => { await api.logout(); location.reload(); };

iniciar().catch(e => avisar(e.message));
