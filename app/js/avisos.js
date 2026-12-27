import * as api from './api.js';
import { $, esc, pedir } from './ui.js';

// Avisos dentro de la plataforma (v1.7.0). Por decisión de Daniel no salen por correo ni Telegram: se ven en el
// botón "Avisos" de la barra, con el número de los que no ha leído. Fallas de riesgo alto: oficina regional y
// Coordinación (si el reporte ya se turnó, solo al departamento que lo atiende). Alertas sanitarias (v1.8.0): también la unidad afectada. Además se listan los contratos y garantías
// que vencen en 60 días (o vencieron hace menos de 30); esos no cuentan en el número porque no se "leen".
const fechaHora = (v) => v ? new Date(v).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' }) : '';
const CADA_MS = 120000;
let lista = [], reloj = null;

async function actualizar() {
  try { lista = await api.avisos(); } catch { return; } // sin conexión o sesión cerrada: se reintenta luego
  const n = lista.filter(a => !a.leido).length, c = $('#avisos-n');
  c.textContent = n; c.hidden = n === 0;
  $('#avisos').classList.toggle('con-avisos', n > 0);
}

const fecha = (v) => v ? new Date(v + 'T12:00:00').toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: 'numeric' }) : '';
const dias = (v) => Math.round((new Date(v + 'T12:00:00') - new Date()) / 86400000);

async function abrir() {
  await actualizar();
  const venc = await api.vencimientos().catch(() => []);
  const atrasos = (await api.fallasAtrasadas().catch(() => [])).filter(a => a.me_toca).sort((a, b) => b.dias_sin_movimiento - a.dias_sin_movimiento);
  const htmlAtrasos = atrasos.length === 0 ? '' : `<h3>Reportes de falla atrasados</h3><ul class="avisos">${atrasos.slice(0, 20).map(a => `<li class="nuevo"><strong>${esc(a.folio)}</strong>
    <span class="etiqueta riesgo-${esc(a.riesgo)}">Riesgo ${esc(a.riesgo)}</span> ${esc(a.dias_sin_movimiento)} días sin movimiento</li>`).join('')}
    ${atrasos.length > 20 ? `<li class="sutil">y ${atrasos.length - 20} más en Reportes de falla</li>` : ''}</ul>`;
  const nuevos = lista.filter(a => !a.leido).map(a => a.id);
  const html = lista.length === 0 ? '<p class="sutil">No hay avisos nuevos.</p>' : `<ul class="avisos">${lista.map(a => `
    <li class="${a.leido ? 'leido' : 'nuevo'}"><strong>${esc(a.titulo)}</strong>${a.referencia ? ` <span class="etiqueta ${a.tipo === 'falla_riesgo_alto' ? 'riesgo-alto' : 'prev-proximo'}">${esc(a.referencia)}</span>` : ''}
      <br>${esc(a.detalle)}<br><span class="sutil">${esc(fechaHora(a.creado_en))}</span></li>`).join('')}</ul>
    <p class="sutil">Fallas: Herramientas › Reportes de falla. Alertas sanitarias: Mantenimiento › Alertas sanitarias.</p>`;
  const htmlVenc = venc.length === 0 ? '' : `<h3>Vencimientos</h3><ul class="avisos">${venc.map(v => {
    const n = dias(v.vence);
    return `<li class="${n < 0 ? 'nuevo' : ''}"><strong>${v.tipo === 'contrato' ? 'Contrato' : 'Garantía'} ${esc(v.referencia)}</strong> · ${esc(v.detalle)}
      ${v.tipo === 'contrato' ? `<span class="sutil">(${v.equipos} equipo(s))</span>` : ''}<br>
      <span class="${n < 0 ? 'error' : 'sutil'}">${n < 0 ? `Venció el ${esc(fecha(v.vence))}` : `Vence el ${esc(fecha(v.vence))} (en ${n} días)`}</span></li>`;
  }).join('')}</ul>`;
  const d = await pedir('Avisos', html + htmlAtrasos + htmlVenc, nuevos.length ? 'Marcar como leídos' : 'Cerrar');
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
