import * as api from './api.js';
import { $, esc, pedir } from './ui.js';

// Avisos dentro de la plataforma (v1.7.0). Por decisión de Daniel no salen por correo ni Telegram: se ven en el
// botón "Avisos" de la barra (oficina regional y Coordinación), con el número de los que no ha leído.
const fechaHora = (v) => v ? new Date(v).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' }) : '';
const CADA_MS = 120000;
let lista = [], reloj = null;

async function actualizar() {
  try { lista = await api.avisos(); } catch { return; } // sin conexión o sesión cerrada: se reintenta luego
  const n = lista.filter(a => !a.leido).length, c = $('#avisos-n');
  c.textContent = n; c.hidden = n === 0;
  $('#avisos').classList.toggle('con-avisos', n > 0);
}

async function abrir() {
  await actualizar();
  const nuevos = lista.filter(a => !a.leido).map(a => a.id);
  const html = lista.length === 0 ? '<p class="sutil">No hay avisos.</p>' : `<ul class="avisos">${lista.map(a => `
    <li class="${a.leido ? 'leido' : 'nuevo'}"><strong>${esc(a.titulo)}</strong>${a.referencia ? ` <span class="etiqueta riesgo-alto">${esc(a.referencia)}</span>` : ''}
      <br>${esc(a.detalle)}<br><span class="sutil">${esc(fechaHora(a.creado_en))}</span></li>`).join('')}</ul>
    <p class="sutil">El seguimiento de cada reporte está en Herramientas › Reportes de falla.</p>`;
  const d = await pedir('Avisos', html, nuevos.length ? 'Marcar como leídos' : 'Cerrar');
  if (d && nuevos.length) { await api.marcarAvisosLeidos(nuevos).catch(() => {}); await actualizar(); }
}

export function vigilarAvisos() {
  const b = $('#avisos');
  b.hidden = false;
  b.onclick = abrir;
  clearInterval(reloj);
  actualizar();
  reloj = setInterval(actualizar, CADA_MS);
}
