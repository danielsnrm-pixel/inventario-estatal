import * as api from './api.js';
import { $, esc, opciones, pedir, intentar, avisar } from './ui.js';
import { abrirExpediente } from './expediente.js';
import { montarIndicadores, montarSustitucion, montarInsumos, montarAlertas } from './gestion.js';

// Pestaña Mantenimiento (v1.7.0): calendario de mantenimiento preventivo.
// Frecuencia en meses por clave CNIS (la fija Coordinación; un equipo puede tener la suya). El próximo preventivo
// se calcula desde el último servicio preventivo registrado en el Expediente. Cada quien ve lo de su alcance.
export const ESTADOS_PREVENTIVO = {
  vencido: 'Vencido', proximo: 'Próximos 30 días', al_corriente: 'Al corriente',
  sin_registro: 'Sin preventivo registrado', sin_frecuencia: 'Sin frecuencia definida',
};
const fecha = (v) => v ? new Date(v + 'T12:00:00').toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: 'numeric' }) : '';
const mesDe = (v) => v ? v.slice(0, 7) : '';
const nombreMes = (m) => new Date(m + '-15T12:00:00').toLocaleDateString('es-MX', { month: 'long', year: 'numeric' });
const hoy = () => new Date().toLocaleDateString('en-CA');

const SUBS = [
  ['calendario', 'Calendario de preventivos', montarCalendario], ['indicadores', 'Indicadores', montarIndicadores],
  ['sustitucion', 'Prioridad de sustitución', montarSustitucion], ['insumos', 'Insumos', montarInsumos],
  ['alertas', 'Alertas sanitarias', montarAlertas],
];
export async function montarMantenimiento(raiz, ctx, sub = 'calendario') {
  raiz.innerHTML = `<nav id="sub-mantenimiento" class="subnav">${SUBS.map(([id, t]) => `<button data-sub="${id}">${esc(t)}</button>`).join('')}</nav><div id="sub-mant"></div>`;
  const abrir = (id) => {
    raiz.querySelectorAll('#sub-mantenimiento button').forEach(b => b.classList.toggle('activa', b.dataset.sub === id));
    return SUBS.find(x => x[0] === id)[2]($('#sub-mant', raiz), ctx);
  };
  $('#sub-mantenimiento', raiz).onclick = (e) => { if (e.target.dataset.sub) abrir(e.target.dataset.sub); };
  await abrir(sub);
}

async function montarCalendario(raiz, ctx) {
  const { perfil, central } = ctx;
  const unidades = Object.fromEntries(ctx.unidades.map(u => [u.clues, u.nombre]));
  const meses = Array.from({ length: 12 }, (_, i) => { const d = new Date(); d.setDate(15); d.setMonth(d.getMonth() + i); return d.toLocaleDateString('en-CA').slice(0, 7); });
  raiz.innerHTML = `
    <h2>Calendario de mantenimiento preventivo</h2>
    <div id="m-cifras" class="cifras"></div>
    <div class="filtros">
      ${perfil.nivel === 'unidad' ? '' : `<label>Unidad <select id="m-unidad">${opciones(unidades, '', 'Todas')}</select></label>`}
      <label>Situación <select id="m-estado">${opciones({ pendientes: 'Vencidos y próximos', ...ESTADOS_PREVENTIVO }, 'pendientes', 'Todos')}</select></label>
      <label>Mes del próximo <select id="m-mes">${opciones(Object.fromEntries(meses.map(m => [m, nombreMes(m)])), '', 'Cualquiera')}</select></label>
      <label>Criticidad <select id="m-criticidad">${opciones({ 1: '1 · soporte de vida', 2: '2 · diagnóstico o tratamiento', 3: '3 · apoyo' }, '', 'Todas')}</select></label>
      <label>Buscar <input id="m-texto" type="search" placeholder="Folio, equipo, serie o clave"></label>
      <button type="button" id="m-excel" class="secundario">Descargar Excel</button>
      ${central ? '<button type="button" id="m-frecuencias" class="secundario">Frecuencias por clave CNIS</button><button type="button" id="m-areas" class="secundario">Áreas críticas</button>' : ''}
    </div>
    <p class="sutil">El próximo preventivo se calcula con el último servicio preventivo registrado en el Expediente del equipo.
      ${central ? '' : 'Las frecuencias las define Coordinación.'}</p>
    <h3>Próximos 12 meses</h3><div class="desplazable meses"><table id="m-meses"></table></div>
    <h3>Equipos</h3><div class="desplazable"><table id="tabla-preventivos"></table></div>`;

  let filas = [];
  const visibles = () => {
    const u = $('#m-unidad', raiz)?.value, est = $('#m-estado', raiz).value, mes = $('#m-mes', raiz).value;
    const cr = $('#m-criticidad', raiz).value, t = $('#m-texto', raiz).value.toLowerCase();
    return filas.filter(f => (!u || f.clues === u)
      && (!est || (est === 'pendientes' ? ['vencido', 'proximo'].includes(f.estado_preventivo) : f.estado_preventivo === est))
      && (!mes || mesDe(f.proximo) === mes) && (!cr || String(f.criticidad) === cr)
      && (!t || [f.folio, f.nombre_original, f.nombre_cnis, f.serie, f.cnis_clave, f.marca, f.modelo].some(v => String(v ?? '').toLowerCase().includes(t))));
  };
  const cifra = (titulo, valor, alerta) => `<div class="cifra${alerta ? ' alerta' : ''}"><span class="sutil">${esc(titulo)}</span><strong>${valor.toLocaleString('es-MX')}</strong></div>`;
  const contar = (e) => filas.filter(f => f.estado_preventivo === e).length;
  const pintar = () => {
    const v = visibles();
    $('#tabla-preventivos', raiz).innerHTML = v.length === 0 ? '<tr><td class="sutil">Sin equipos con ese filtro.</td></tr>' :
      `<thead><tr><th>Folio</th><th></th><th>Unidad</th><th>Equipo</th><th>Clave CNIS</th><th>Área</th><th>Criticidad</th>
        <th class="num">Cada (meses)</th><th>Último preventivo</th><th>Próximo</th><th>Situación</th></tr></thead><tbody>` +
      v.map(f => `<tr data-id="${f.equipo_id}"><td>${esc(f.folio)}</td>
        <td class="acciones"><button data-accion="expediente" class="secundario">Expediente</button>${central ? '<button data-accion="frecuencia" class="secundario">Frecuencia</button>' : ''}</td>
        <td>${esc(f.unidad)}</td><td class="equipo">${esc(f.nombre_cnis || f.nombre_original)}${f.serie ? ` · S/N ${esc(f.serie)}` : ''}</td>
        <td>${esc(f.cnis_clave)}</td><td>${esc(f.area)}</td><td>${esc(f.criticidad)}</td>
        <td class="num">${esc(f.frecuencia ?? '—')}${f.frecuencia_propia ? ' <span class="sutil" title="Frecuencia propia del equipo">*</span>' : ''}</td>
        <td>${esc(fecha(f.ultimo)) || '<span class="sutil">—</span>'}</td><td>${esc(fecha(f.proximo))}</td>
        <td><span class="etiqueta prev-${esc(f.estado_preventivo)}">${esc(ESTADOS_PREVENTIVO[f.estado_preventivo])}</span></td></tr>`).join('') + '</tbody>';
  };
  const pintarResumen = () => {
    $('#m-cifras', raiz).innerHTML = cifra('Vencidos', contar('vencido'), contar('vencido') > 0) + cifra('Próximos 30 días', contar('proximo'))
      + cifra('Al corriente', contar('al_corriente')) + cifra('Sin preventivo registrado', contar('sin_registro'))
      + cifra('Sin frecuencia definida', contar('sin_frecuencia'));
    const porMes = Object.fromEntries(meses.map(m => [m, filas.filter(f => mesDe(f.proximo) === m)]));
    $('#m-meses', raiz).innerHTML = `<thead><tr><th>Vencidos</th>${meses.map(m => `<th class="num">${esc(nombreMes(m))}</th>`).join('')}</tr></thead>
      <tbody><tr><td class="num"><button type="button" class="enlace" data-mes="vencido">${contar('vencido')}</button></td>
      ${meses.map(m => `<td class="num"><button type="button" class="enlace" data-mes="${m}">${porMes[m].length}</button></td>`).join('')}</tr></tbody>`;
  };
  const cargar = async () => { filas = await intentar(() => api.calendarioPreventivo()); pintarResumen(); pintar(); };

  $('#m-meses', raiz).onclick = (ev) => {
    const m = ev.target.dataset.mes; if (!m) return;
    if (m === 'vencido') { $('#m-estado', raiz).value = 'vencido'; $('#m-mes', raiz).value = ''; }
    else { $('#m-estado', raiz).value = ''; $('#m-mes', raiz).value = m; }
    pintar();
  };
  $('#tabla-preventivos', raiz).onclick = async (ev) => {
    const a = ev.target.dataset.accion; if (!a) return;
    const f = filas.find(x => x.equipo_id === Number(ev.target.closest('tr').dataset.id));
    if (a === 'expediente') return abrirExpediente(ctx, f.equipo_id);
    const d = await pedir(`Frecuencia de preventivo · ${f.folio}`, `
      <p>${esc(f.nombre_cnis || f.nombre_original)} · ${esc(f.unidad)}</p>
      <label>Cada cuántos meses (vacío = la de su clave CNIS) <input name="meses" type="number" min="1" max="60" value="${f.frecuencia_propia ? esc(f.frecuencia) : ''}"></label>
      <p class="sutil">Úselo cuando el contrato o el fabricante piden otra frecuencia para este equipo.</p>`);
    if (!d) return;
    await intentar(() => api.fijarFrecuenciaEquipo(f.equipo_id, d.meses ? Number(d.meses) : null), 'Frecuencia guardada');
    await cargar();
  };
  if (central) {
    $('#m-frecuencias', raiz).onclick = async () => {
      const claves = await intentar(() => api.frecuenciasCnis());
      const usadas = new Set(filas.map(f => f.cnis_clave));
      const lista = claves.filter(c => usadas.has(c.clave) || c.frecuencia_preventivo);
      const d = await pedir('Frecuencia de preventivo por clave CNIS', `
        <p class="sutil">Meses entre mantenimientos preventivos. Vacío = sin definir. Se muestran las claves con equipos registrados.</p>
        <input type="search" id="fc-buscar" placeholder="Buscar clave o nombre…" aria-label="Buscar clave">
        <div class="lista-unidades">${lista.map(c => `<label class="opcion fila-frecuencia" data-texto="${esc((c.clave + ' ' + c.nombre).toLowerCase())}">
          <input type="number" min="1" max="60" name="f_${esc(c.clave)}" value="${esc(c.frecuencia_preventivo ?? '')}" aria-label="Meses ${esc(c.clave)}">
          ${esc(c.clave)} · ${esc(c.nombre)}</label>`).join('')}</div>`, 'Guardar', (dlg) => {
        $('#fc-buscar', dlg).oninput = (e) => dlg.querySelectorAll('.fila-frecuencia').forEach(l => { l.hidden = !l.dataset.texto.includes(e.target.value.toLowerCase()); });
      });
      if (!d) return;
      let n = 0;
      for (const c of lista) {
        const v = d['f_' + c.clave] ? Number(d['f_' + c.clave]) : null;
        if (v !== (c.frecuencia_preventivo ?? null)) { await intentar(() => api.fijarFrecuenciaCnis(c.clave, v)); n++; }
      }
      avisar(n ? `Se actualizaron ${n} clave(s)` : 'Sin cambios');
      await cargar();
    };
    $('#m-areas', raiz).onclick = async () => {
      const d = await pedir('Áreas críticas', `
        <p class="sutil">Una falla que deja fuera de servicio un equipo en un área crítica se marca como riesgo alto y avisa a la región y a Coordinación.</p>
        <div class="lista-unidades">${ctx.areas.map(a => `<label class="opcion"><input type="checkbox" name="a_${a.id}"${a.critica ? ' checked' : ''}> ${esc(a.nombre)}</label>`).join('')}</div>`);
      if (!d) return;
      let n = 0;
      for (const a of ctx.areas) {
        const v = !!d['a_' + a.id];
        if (v !== !!a.critica) { await intentar(() => api.marcarAreaCritica(a.id, v)); a.critica = v; n++; }
      }
      avisar(n ? `Se actualizaron ${n} área(s)` : 'Sin cambios');
    };
  }
  raiz.querySelectorAll('.filtros select, .filtros input').forEach(el => { el.oninput = pintar; });
  $('#m-excel', raiz).onclick = () => {
    const v = visibles();
    if (!v.length) return avisar('No hay equipos que descargar');
    api.descargarExcel(v.map(f => ({
      Folio: f.folio, CLUES: f.clues, Unidad: f.unidad, Región: f.oficina, Equipo: f.nombre_cnis || f.nombre_original, 'Clave CNIS': f.cnis_clave,
      Marca: f.marca, Modelo: f.modelo, Serie: f.serie, Área: f.area, Criticidad: f.criticidad, 'Frecuencia (meses)': f.frecuencia,
      'Último preventivo': f.ultimo, 'Próximo preventivo': f.proximo, Situación: ESTADOS_PREVENTIVO[f.estado_preventivo] })),
      `preventivos_${hoy()}.xlsx`, 'Preventivos');
  };
  await cargar();
}
