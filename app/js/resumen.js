import * as api from './api.js';
import { $, esc } from './ui.js';
import { imprimirHoja } from './impresion.js';

// Resumen semanal (v1.8.0), dentro de la plataforma (nada sale por correo): lo que pasó en los últimos 7 días y lo
// que está pendiente, con lo que cada quien puede ver. Se calcula al abrir el Tablero y se puede imprimir.
const MS_DIA = 86400000;
const fecha = (v) => v ? new Date(String(v).length === 10 ? v + 'T12:00:00' : v).toLocaleDateString('es-MX', { day: '2-digit', month: 'short' }) : '';

export async function montarResumen(raiz, ctx) {
  raiz.innerHTML = '<p class="sutil">Calculando el resumen de la semana…</p>';
  const nada = () => [];
  const [fallas, cal, venc, bajas, afectados] = await Promise.all([
    api.listarFallas().catch(nada), api.calendarioPreventivo().catch(nada), api.vencimientos().catch(nada),
    api.listarBajas().catch(nada), api.alertasEquipos().catch(nada)]);
  const desde = Date.now() - 7 * MS_DIA, en7 = new Date(Date.now() + 7 * MS_DIA).toLocaleDateString('en-CA');
  const reciente = (v) => v && new Date(v).getTime() >= desde;
  const nuevas = fallas.filter(f => reciente(f.reportado_en));
  const altasAbiertas = fallas.filter(f => f.riesgo === 'alto' && f.estado !== 'resuelto');
  const resueltas = fallas.filter(f => reciente(f.resuelto_en));
  const vencidos = cal.filter(c => c.estado_preventivo === 'vencido');
  const tocan = cal.filter(c => c.proximo && c.proximo >= new Date().toLocaleDateString('en-CA') && c.proximo <= en7);
  const bajasNuevas = bajas.filter(b => reciente(b.solicitada_en)), bajasCerradas = bajas.filter(b => reciente(b.cerrada_en));
  const sinAtender = afectados.filter(x => !x.atendida_en);
  const li = (l, f) => l.length ? `<ul>${l.slice(0, 10).map(f).join('')}${l.length > 10 ? `<li class="sutil">y ${l.length - 10} más</li>` : ''}</ul>` : '';
  const html = `
    <div class="cifras">
      <div class="cifra"><span class="sutil">Fallas nuevas (7 días)</span><strong>${nuevas.length}</strong><span class="sutil">${nuevas.filter(f => f.riesgo === 'alto').length} de riesgo alto</span></div>
      <div class="cifra${altasAbiertas.length ? ' alerta' : ''}"><span class="sutil">Riesgo alto sin resolver</span><strong>${altasAbiertas.length}</strong></div>
      <div class="cifra"><span class="sutil">Fallas resueltas (7 días)</span><strong>${resueltas.length}</strong></div>
      <div class="cifra${vencidos.length ? ' alerta' : ''}"><span class="sutil">Preventivos vencidos</span><strong>${vencidos.length}</strong></div>
      <div class="cifra"><span class="sutil">Preventivos esta semana</span><strong>${tocan.length}</strong></div>
      <div class="cifra"><span class="sutil">Contratos y garantías por vencer</span><strong>${venc.filter(v => v.vence >= new Date().toLocaleDateString('en-CA')).length}</strong><span class="sutil">60 días</span></div>
      <div class="cifra"><span class="sutil">Bajas (7 días)</span><strong>${bajasNuevas.length}</strong><span class="sutil">${bajasCerradas.length} cerradas</span></div>
      <div class="cifra${sinAtender.length ? ' alerta' : ''}"><span class="sutil">Equipos con alerta sanitaria sin atender</span><strong>${sinAtender.length}</strong></div>
    </div>
    ${altasAbiertas.length ? `<h3>Fallas de riesgo alto sin resolver</h3>${li(altasAbiertas, f => `<li>${esc(f.folio)} · ${esc(f.equipos?.folio)} ${esc(f.equipos?.nombre_original)} · desde ${esc(fecha(f.reportado_en))}</li>`)}` : ''}
    ${tocan.length ? `<h3>Preventivos que tocan esta semana</h3>${li(tocan, c => `<li>${esc(fecha(c.proximo))} · ${esc(c.folio)} ${esc(c.nombre_cnis || c.nombre_original)} · ${esc(c.unidad)}</li>`)}` : ''}
    ${venc.length ? `<h3>Vencimientos</h3>${li(venc, v => `<li>${esc(fecha(v.vence))} · ${v.tipo === 'contrato' ? 'Contrato' : 'Garantía'} ${esc(v.referencia)} · ${esc(v.detalle)}</li>`)}` : ''}`;
  raiz.innerHTML = `<div class="filtros"><button type="button" id="r-imprimir" class="secundario">Imprimir resumen</button></div>${html}`;
  $('#r-imprimir', raiz).onclick = () => imprimirHoja('Resumen semanal', `resumen_semanal_${new Date().toLocaleDateString('en-CA')}`, html,
    [`Del ${fecha(new Date(desde).toISOString())} al ${fecha(new Date().toISOString())}`]);
}
