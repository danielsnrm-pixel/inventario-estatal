import * as api from './api.js';
import { $, esc, ESTADOS, opciones, pedir, intentar, avisar } from './ui.js';
import { abrirExpediente } from './expediente.js';

// Sub-pestañas de Mantenimiento (v1.8.0): indicadores, prioridad de sustitución, insumos y alertas sanitarias.
// Todo se calcula con lo que cada quien puede ver (la base filtra por unidad o región).
const MS_DIA = 86400000;
const fecha = (v) => v ? new Date(String(v).length === 10 ? v + 'T12:00:00' : v).toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: 'numeric' }) : '';
const hoy = () => new Date().toLocaleDateString('en-CA');
const num = (n, d = 0) => n == null || Number.isNaN(n) ? '—' : Number(n).toLocaleString('es-MX', { maximumFractionDigits: d });
const pct = (a, b) => b ? `${Math.round(a * 100 / b)}%` : '—';
const promedio = (l) => l.length ? l.reduce((s, x) => s + x, 0) / l.length : null;
const cifra = (titulo, valor, nota, alerta) =>
  `<div class="cifra${alerta ? ' alerta' : ''}"><span class="sutil">${esc(titulo)}</span><strong>${esc(valor)}</strong>${nota ? `<span class="sutil">${esc(nota)}</span>` : ''}</div>`;
const diasFuera = (f, desde) => {
  if (!f.fuera_servicio) return 0;
  const ini = Math.max(new Date(f.reportado_en).getTime(), desde), fin = f.resuelto_en ? new Date(f.resuelto_en).getTime() : Date.now();
  return Math.max(0, Math.round((fin - ini) / MS_DIA));
};

// ---- Indicadores ---------------------------------------------------------------------------------
export async function montarIndicadores(raiz, ctx) {
  raiz.innerHTML = `<div class="filtros">
      <label>Periodo <select id="i-periodo">${opciones({ 3: 'Últimos 3 meses', 6: 'Últimos 6 meses', 12: 'Últimos 12 meses', 24: 'Últimos 24 meses' }, 12)}</select></label>
      <button type="button" id="i-excel" class="secundario">Descargar Excel</button></div>
    <div id="i-cifras" class="cifras"></div>
    <p class="sutil">Tiempo de reparación: días desde el reporte hasta que se marcó resuelto. Tiempo entre fallas: días promedio entre
      dos reportes del mismo equipo. Cumplimiento de preventivo: equipos al corriente entre los que tienen frecuencia definida.</p>
    <h3>Por unidad</h3><div class="desplazable"><table id="i-unidades"></table></div>
    <h3>Equipos con más días fuera de servicio</h3><div class="desplazable"><table id="i-fuera"></table></div>`;
  const [fallas, cal] = await intentar(() => Promise.all([api.listarFallas(), api.calendarioPreventivo()]));
  let porUnidad = [];
  const pintar = () => {
    const meses = Number($('#i-periodo', raiz).value), desde = Date.now() - meses * 30.4 * MS_DIA;
    const enPeriodo = fallas.filter(f => new Date(f.reportado_en).getTime() >= desde || (f.fuera_servicio && (!f.resuelto_en || new Date(f.resuelto_en).getTime() >= desde)));
    const nuevas = fallas.filter(f => new Date(f.reportado_en).getTime() >= desde);
    const resueltas = fallas.filter(f => f.resuelto_en && new Date(f.resuelto_en).getTime() >= desde);
    const mttr = promedio(resueltas.map(f => (new Date(f.resuelto_en) - new Date(f.reportado_en)) / MS_DIA));
    const gaps = [];
    const porEquipo = {};
    for (const f of nuevas) (porEquipo[f.equipo_id] ||= []).push(new Date(f.reportado_en).getTime());
    for (const l of Object.values(porEquipo)) { l.sort(); for (let i = 1; i < l.length; i++) gaps.push((l[i] - l[i - 1]) / MS_DIA); }
    const fuera = enPeriodo.reduce((s, f) => s + diasFuera(f, desde), 0);
    const conFrec = cal.filter(c => c.frecuencia), alDia = conFrec.filter(c => ['al_corriente', 'proximo'].includes(c.estado_preventivo));
    const funcionando = cal.filter(c => c.estado === 'funcional').length;
    $('#i-cifras', raiz).innerHTML = cifra('Fallas reportadas', num(nuevas.length)) + cifra('Fallas resueltas', num(resueltas.length))
      + cifra('Tiempo promedio de reparación', mttr == null ? '—' : `${num(mttr, 1)} días`)
      + cifra('Tiempo promedio entre fallas', gaps.length ? `${num(promedio(gaps), 0)} días` : '—', gaps.length ? `${Object.values(porEquipo).filter(l => l.length > 1).length} equipo(s) con más de una falla` : 'ningún equipo con dos fallas')
      + cifra('Días fuera de servicio', num(fuera), 'suma de equipos de alta tecnología', fuera > 0)
      + cifra('Equipos funcionando', pct(funcionando, cal.length), `${num(funcionando)} de ${num(cal.length)}`)
      + cifra('Cumplimiento de preventivo', pct(alDia.length, conFrec.length), `${num(conFrec.length)} con frecuencia definida`);
    const unidades = [...new Set(cal.map(c => c.clues))];
    porUnidad = unidades.map(cl => {
      const eq = cal.filter(c => c.clues === cl), fu = nuevas.filter(f => f.clues === cl), re = resueltas.filter(f => f.clues === cl);
      const cf = eq.filter(c => c.frecuencia);
      return { clues: cl, unidad: eq[0].unidad, equipos: eq.length, funcionando: eq.filter(c => c.estado === 'funcional').length,
        fallas: fu.length, mttr: promedio(re.map(f => (new Date(f.resuelto_en) - new Date(f.reportado_en)) / MS_DIA)),
        fuera: enPeriodo.filter(f => f.clues === cl).reduce((s, f) => s + diasFuera(f, desde), 0),
        vencidos: eq.filter(c => c.estado_preventivo === 'vencido').length,
        cumplimiento: cf.length ? cf.filter(c => ['al_corriente', 'proximo'].includes(c.estado_preventivo)).length / cf.length : null };
    }).sort((a, b) => b.fuera - a.fuera || b.fallas - a.fallas);
    $('#i-unidades', raiz).innerHTML = porUnidad.length === 0 ? '<tr><td class="sutil">Sin datos.</td></tr>' :
      `<thead><tr><th>Unidad</th><th class="num">Equipos</th><th class="num">% funcionando</th><th class="num">Fallas</th><th class="num">Reparación (días)</th>
        <th class="num">Días fuera de servicio</th><th class="num">Preventivos vencidos</th><th class="num">Cumplimiento preventivo</th></tr></thead><tbody>` +
      porUnidad.map(u => `<tr><td>${esc(u.unidad)}</td><td class="num">${num(u.equipos)}</td><td class="num">${pct(u.funcionando, u.equipos)}</td>
        <td class="num">${num(u.fallas)}</td><td class="num">${num(u.mttr, 1)}</td><td class="num">${num(u.fuera)}</td><td class="num">${num(u.vencidos)}</td>
        <td class="num">${u.cumplimiento == null ? '—' : pct(u.cumplimiento, 1)}</td></tr>`).join('') + '</tbody>';
    const porDias = Object.values(enPeriodo.reduce((m, f) => {
      const d = diasFuera(f, desde); if (!d) return m;
      m[f.equipo_id] ||= { f, dias: 0, n: 0 }; m[f.equipo_id].dias += d; m[f.equipo_id].n++; return m;
    }, {})).sort((a, b) => b.dias - a.dias).slice(0, 15);
    $('#i-fuera', raiz).innerHTML = porDias.length === 0 ? '<tr><td class="sutil">Ningún equipo fuera de servicio en el periodo.</td></tr>' :
      `<thead><tr><th>Equipo</th><th>Unidad</th><th class="num">Días fuera</th><th class="num">Reportes</th></tr></thead><tbody>` +
      porDias.map(x => `<tr><td class="equipo">${esc(x.f.equipos?.folio)} · ${esc(x.f.equipos?.nombre_original)}</td>
        <td>${esc(cal.find(c => c.clues === x.f.clues)?.unidad ?? x.f.clues)}</td><td class="num">${num(x.dias)}</td><td class="num">${x.n}</td></tr>`).join('') + '</tbody>';
  };
  $('#i-periodo', raiz).oninput = pintar;
  $('#i-excel', raiz).onclick = () => api.descargarExcel(porUnidad.map(u => ({ CLUES: u.clues, Unidad: u.unidad, Equipos: u.equipos,
    '% funcionando': u.equipos ? Math.round(u.funcionando * 100 / u.equipos) : null, Fallas: u.fallas,
    'Reparación promedio (días)': u.mttr == null ? null : Math.round(u.mttr * 10) / 10, 'Días fuera de servicio': u.fuera,
    'Preventivos vencidos': u.vencidos, '% cumplimiento preventivo': u.cumplimiento == null ? null : Math.round(u.cumplimiento * 100) })),
    `indicadores_${hoy()}.xlsx`, 'Indicadores');
  pintar();
}

// ---- Prioridad de sustitución --------------------------------------------------------------------
// Puntaje de 0 a 100 (propuesta, se revisa en la reunión): antigüedad hasta 30, criticidad hasta 25,
// fallas en 24 meses hasta 20, días fuera de servicio en 24 meses hasta 15 y no funcional 10.
export function puntaje(e, fallas, anioActual = new Date().getFullYear()) {
  const desde = Date.now() - 730 * MS_DIA;
  const propias = fallas.filter(f => f.equipo_id === e.id);
  const recientes = propias.filter(f => new Date(f.reportado_en).getTime() >= desde);
  const dias = propias.reduce((s, f) => s + diasFuera(f, desde), 0);
  const edad = e.anio_adquisicion ? anioActual - e.anio_adquisicion : null;
  const p = {
    edad: edad == null ? 0 : edad >= 15 ? 30 : edad >= 10 ? 20 : edad >= 5 ? 10 : 0,
    criticidad: { 1: 25, 2: 15, 3: 5 }[e.criticidad] ?? 0,
    fallas: Math.min(recientes.length, 5) * 4,
    fuera: Math.min(Math.round(dias / 30), 5) * 3,
    estado: ['no_funcional', 'espera_baja'].includes(e.estado) ? 10 : 0,
  };
  return { ...p, total: p.edad + p.criticidad + p.fallas + p.fuera + p.estado, edad_anios: edad, num_fallas: recientes.length, dias_fuera: dias };
}

export async function montarSustitucion(raiz, ctx) {
  const unidades = Object.fromEntries(ctx.unidades.map(u => [u.clues, u.nombre]));
  raiz.innerHTML = `<div class="filtros">
      ${ctx.perfil.nivel === 'unidad' ? '' : `<label>Unidad <select id="s-unidad">${opciones(unidades, '', 'Todas')}</select></label>`}
      <label>Puntaje mínimo <input id="s-min" type="number" min="0" max="100" value="40"></label>
      <label>Proyecto <select id="s-proyecto">${opciones({ sin: 'Sin proyecto de sustitución', con: 'Ya en un proyecto' }, 'sin', 'Todos')}</select></label>
      <label>Buscar <input id="s-texto" type="search" placeholder="Folio, equipo, serie"></label>
      <button type="button" id="s-excel" class="secundario">Descargar Excel</button></div>
    <p class="sutil">Puntaje de 0 a 100 (propuesta): antigüedad (5–9 años 10, 10–14 años 20, 15 o más 30), criticidad (1: 25, 2: 15, 3: 5),
      fallas en 24 meses (4 por falla, hasta 20), días fuera de servicio en 24 meses (3 por cada 30 días, hasta 15) y 10 si no funciona.
      Sin año de adquisición la antigüedad cuenta 0.</p>
    <div class="desplazable"><table id="tabla-sustitucion"></table></div>`;
  const [equipos, fallas, enProy, proyectos] = await intentar(() => Promise.all([api.todosLosEquipos({}), api.listarFallas(), api.equiposEnProyectos(), api.listarProyectos()]));
  const proyPorId = Object.fromEntries(proyectos.filter(p => p.estado !== 'cancelado').map(p => [p.id, p]));
  const proyDe = Object.fromEntries(enProy.filter(x => proyPorId[x.proyecto_id]).map(x => [x.equipo_id, proyPorId[x.proyecto_id]]));
  const filas = equipos.map(e => ({ e, p: puntaje(e, fallas), proy: proyDe[e.id] })).sort((a, b) => b.p.total - a.p.total);
  const visibles = () => {
    const u = $('#s-unidad', raiz)?.value, min = Number($('#s-min', raiz).value || 0), pr = $('#s-proyecto', raiz).value, t = $('#s-texto', raiz).value.toLowerCase();
    return filas.filter(x => (!u || x.e.clues === u) && x.p.total >= min && (!pr || (pr === 'con') === !!x.proy)
      && (!t || [x.e.folio, x.e.nombre_original, x.e.serie, x.e.cat_cnis?.nombre].some(v => String(v ?? '').toLowerCase().includes(t))));
  };
  const pintar = () => {
    const v = visibles();
    $('#tabla-sustitucion', raiz).innerHTML = v.length === 0 ? '<tr><td class="sutil">Ningún equipo con ese filtro.</td></tr>' :
      `<thead><tr><th class="num">Puntaje</th><th>Folio</th><th></th><th>Unidad</th><th>Equipo</th><th>Estado</th><th class="num">Antigüedad</th>
        <th class="num">Criticidad</th><th class="num">Fallas 24 m</th><th class="num">Días fuera 24 m</th><th>Proyecto</th></tr></thead><tbody>` +
      v.slice(0, 500).map(x => `<tr data-id="${x.e.id}"><td class="num"><strong>${x.p.total}</strong></td><td>${esc(x.e.folio)}</td>
        <td><button data-accion="expediente" class="secundario">Expediente</button></td>
        <td>${esc(x.e.unidades?.nombre ?? unidades[x.e.clues])}</td><td class="equipo">${esc(x.e.cat_cnis?.nombre || x.e.nombre_original)}${x.e.serie ? ' · S/N ' + esc(x.e.serie) : ''}</td>
        <td>${esc(ESTADOS[x.e.estado])}</td><td class="num">${x.p.edad_anios == null ? '<span class="sutil">sin año</span>' : `${x.p.edad_anios} años`}</td>
        <td class="num">${esc(x.e.criticidad)}</td><td class="num">${x.p.num_fallas}</td><td class="num">${x.p.dias_fuera}</td>
        <td>${x.proy ? `<span class="etiqueta">${esc(x.proy.folio)}</span>` : ''}</td></tr>`).join('') + '</tbody>';
  };
  raiz.querySelectorAll('.filtros select, .filtros input').forEach(el => { el.oninput = pintar; });
  $('#tabla-sustitucion', raiz).onclick = (ev) => {
    if (ev.target.dataset.accion === 'expediente') abrirExpediente(ctx, Number(ev.target.closest('tr').dataset.id));
  };
  $('#s-excel', raiz).onclick = () => api.descargarExcel(visibles().map(x => ({ Puntaje: x.p.total, Folio: x.e.folio, CLUES: x.e.clues,
    Unidad: x.e.unidades?.nombre, Equipo: x.e.cat_cnis?.nombre || x.e.nombre_original, 'Clave CNIS': x.e.cnis_clave, Marca: x.e.marca, Modelo: x.e.modelo,
    Serie: x.e.serie, Estado: ESTADOS[x.e.estado], 'Año de adquisición': x.e.anio_adquisicion, Criticidad: x.e.criticidad,
    'Fallas 24 meses': x.p.num_fallas, 'Días fuera 24 meses': x.p.dias_fuera,
    'Pts antigüedad': x.p.edad, 'Pts criticidad': x.p.criticidad, 'Pts fallas': x.p.fallas, 'Pts fuera de servicio': x.p.fuera, 'Pts estado': x.p.estado,
    'Proyecto de sustitución': x.proy ? `${x.proy.folio} · ${x.proy.nombre}` : '' })), `prioridad_sustitucion_${hoy()}.xlsx`, 'Sustitución');
  pintar();
}

// ---- Insumos -------------------------------------------------------------------------------------
export const TIPOS_INSUMO = { consumible: 'Consumible', accesorio: 'Accesorio', refaccion: 'Refacción' };

export async function montarInsumos(raiz, ctx) {
  const { central } = ctx;
  const unidades = Object.fromEntries(ctx.unidades.map(u => [u.clues, u.nombre]));
  raiz.innerHTML = `<div class="filtros">
      ${ctx.perfil.nivel === 'unidad' ? '' : `<label>Unidad <select id="n-unidad">${opciones(unidades, '', 'Todas (consolidado)')}</select></label>`}
      <label>Tipo <select id="n-tipo">${opciones(TIPOS_INSUMO, '', 'Todos')}</select></label>
      <button type="button" id="n-excel" class="secundario">Descargar Excel</button>
      ${central ? '<button type="button" id="n-nuevo">Nuevo insumo</button>' : ''}</div>
    <p class="sutil">Necesidad anual estimada = equipos activos que funcionan × consumo anual por equipo. El catálogo de insumos por clave CNIS lo lleva Coordinación.</p>
    <h3>Necesidad anual</h3><div class="desplazable"><table id="tabla-necesidades"></table></div>
    <h3>Catálogo de insumos por clave CNIS</h3><div class="desplazable"><table id="tabla-insumos"></table></div>`;
  let insumos = [], necesidades = [];
  const filas = () => {
    const u = $('#n-unidad', raiz)?.value, t = $('#n-tipo', raiz).value;
    const l = necesidades.filter(n => (!u || n.clues === u) && (!t || n.tipo === t));
    if (u || ctx.perfil.nivel === 'unidad') return l;
    // Consolidado: suma por insumo.
    return Object.values(l.reduce((m, n) => {
      m[n.insumo_id] ||= { ...n, unidad: `${0} unidad(es)`, equipos: 0, necesidad_anual: 0, _u: new Set() };
      m[n.insumo_id].equipos += n.equipos; m[n.insumo_id].necesidad_anual += Number(n.necesidad_anual); m[n.insumo_id]._u.add(n.clues);
      m[n.insumo_id].unidad = `${m[n.insumo_id]._u.size} unidad(es)`; return m;
    }, {}));
  };
  const pintar = () => {
    const l = filas();
    $('#tabla-necesidades', raiz).innerHTML = l.length === 0 ? '<tr><td class="sutil">Sin necesidades: falta registrar insumos para las claves de sus equipos.</td></tr>' :
      `<thead><tr><th>Unidad</th><th>Insumo</th><th>Tipo</th><th>Clave CNIS</th><th class="num">Equipos</th><th class="num">Consumo por equipo</th><th class="num">Necesidad anual</th><th>Medida</th></tr></thead><tbody>` +
      l.map(n => `<tr><td>${esc(n.unidad)}</td><td>${esc(n.insumo)}</td><td>${esc(TIPOS_INSUMO[n.tipo])}</td><td>${esc(n.cnis_clave)} ${esc(n.nombre_cnis)}</td>
        <td class="num">${num(n.equipos)}</td><td class="num">${num(n.consumo_anual, 2)}</td><td class="num"><strong>${num(n.necesidad_anual, 2)}</strong></td><td>${esc(n.unidad_medida)}</td></tr>`).join('') + '</tbody>';
    $('#tabla-insumos', raiz).innerHTML = insumos.length === 0 ? '<tr><td class="sutil">Sin insumos registrados.</td></tr>' :
      `<thead><tr><th>Clave CNIS</th><th>Insumo</th><th>Tipo</th><th class="num">Consumo anual por equipo</th><th>Medida</th><th>Activo</th>${central ? '<th></th>' : ''}</tr></thead><tbody>` +
      insumos.map(i => `<tr data-id="${i.id}"><td>${esc(i.cnis_clave)}</td><td>${esc(i.nombre)}</td><td>${esc(TIPOS_INSUMO[i.tipo])}</td>
        <td class="num">${num(i.consumo_anual, 2)}</td><td>${esc(i.unidad_medida)}</td><td>${i.activo ? 'Sí' : 'No'}</td>
        ${central ? '<td><button data-accion="editar" class="secundario">Editar</button></td>' : ''}</tr>`).join('') + '</tbody>';
  };
  const cargar = async () => { [insumos, necesidades] = await intentar(() => Promise.all([api.listarInsumos(), api.necesidadesInsumos()])); pintar(); };
  const formulario = async (i = {}) => {
    const claves = Object.fromEntries((await intentar(() => api.frecuenciasCnis())).map(c => [c.clave, `${c.clave} · ${c.nombre}`]));
    const d = await pedir(i.id ? 'Editar insumo' : 'Nuevo insumo', `
      <label>Clave CNIS del equipo que lo usa <select name="cnis_clave" required>${opciones(claves, i.cnis_clave ?? '', 'Elegir…')}</select></label>
      <label>Nombre del insumo <input name="nombre" required value="${esc(i.nombre ?? '')}"></label>
      <label>Tipo <select name="tipo">${opciones(TIPOS_INSUMO, i.tipo ?? 'consumible')}</select></label>
      <label>Unidad de medida <input name="unidad_medida" value="${esc(i.unidad_medida ?? 'pieza')}"></label>
      <label>Consumo anual por equipo <input name="consumo_anual" type="number" min="0" step="0.01" required value="${esc(i.consumo_anual ?? '')}"></label>
      ${i.id ? `<label class="opcion"><input type="checkbox" name="activo"${i.activo ? ' checked' : ''}> Activo</label>` : ''}`);
    if (!d) return;
    await intentar(() => api.guardarInsumo(i.id, { ...d, activo: i.id ? !!d.activo : true }), 'Insumo guardado');
    await cargar();
  };
  if (central) {
    $('#n-nuevo', raiz).onclick = () => formulario();
    $('#tabla-insumos', raiz).onclick = (ev) => {
      if (ev.target.dataset.accion === 'editar') formulario(insumos.find(i => i.id === Number(ev.target.closest('tr').dataset.id)));
    };
  }
  raiz.querySelectorAll('.filtros select').forEach(el => { el.oninput = pintar; });
  $('#n-excel', raiz).onclick = () => api.descargarExcel(filas().map(n => ({ Unidad: n.unidad, CLUES: n._u ? '' : n.clues, Insumo: n.insumo, Tipo: TIPOS_INSUMO[n.tipo],
    'Clave CNIS': n.cnis_clave, Equipo: n.nombre_cnis, Equipos: n.equipos, 'Consumo por equipo': Number(n.consumo_anual),
    'Necesidad anual': Number(n.necesidad_anual), Medida: n.unidad_medida })), `necesidades_insumos_${hoy()}.xlsx`, 'Insumos');
  await cargar();
}

// ---- Alertas sanitarias --------------------------------------------------------------------------
export async function montarAlertas(raiz, ctx) {
  const { central, perfil } = ctx;
  const propias = new Set(ctx.unidades.map(u => u.clues));
  const puede = (clues) => central || (perfil.nivel === 'unidad' ? clues === perfil.clues : propias.has(clues));
  raiz.innerHTML = `<div class="filtros">
      <label>Mostrar <select id="a-vigente">${opciones({ si: 'Vigentes', no: 'Cerradas' }, 'si', 'Todas')}</select></label>
      <label>Equipos <select id="a-atendidos">${opciones({ pendientes: 'Sin atender', atendidos: 'Atendidos' }, 'pendientes', 'Todos')}</select></label>
      ${central ? '<button type="button" id="a-nueva">Nueva alerta sanitaria</button>' : ''}
      <button type="button" id="a-excel" class="secundario">Descargar Excel</button></div>
    <p class="sutil">Coordinación registra las alertas (COFEPRIS, fabricante) por marca y modelo; la plataforma ubica los equipos que coinciden y
      avisa a cada unidad afectada. Cada unidad registra qué hizo con su equipo.</p>
    <h3>Alertas</h3><div class="desplazable"><table id="tabla-alertas"></table></div>
    <h3>Equipos afectados</h3><div class="desplazable"><table id="tabla-afectados"></table></div>`;
  let alertas = [], afectados = [];
  const pintar = () => {
    const vig = $('#a-vigente', raiz).value, at = $('#a-atendidos', raiz).value;
    const la = alertas.filter(a => !vig || (vig === 'si') === a.vigente);
    const ids = new Set(la.map(a => a.id));
    $('#tabla-alertas', raiz).innerHTML = la.length === 0 ? '<tr><td class="sutil">Sin alertas.</td></tr>' :
      `<thead><tr><th>Folio</th><th>Fecha</th><th>Fuente</th><th>Alerta</th><th>Marca / modelo</th><th>Acción requerida</th><th class="num">Equipos</th><th class="num">Atendidos</th>${central ? '<th></th>' : ''}</tr></thead><tbody>` +
      la.map(a => {
        const eq = afectados.filter(x => x.alerta_id === a.id);
        return `<tr data-id="${a.id}"><td>${esc(a.folio)}${a.vigente ? '' : ' <span class="etiqueta">Cerrada</span>'}</td><td>${esc(fecha(a.fecha))}</td>
          <td>${esc(a.fuente)}${a.referencia ? ' · ' + esc(a.referencia) : ''}</td><td class="motivo"><strong>${esc(a.titulo)}</strong>${a.descripcion ? '<br>' + esc(a.descripcion) : ''}</td>
          <td>${esc(a.marca)} ${esc(a.modelo || '(todos los modelos)')}</td><td class="motivo">${esc(a.accion)}</td>
          <td class="num">${eq.length}</td><td class="num">${eq.filter(x => x.atendida_en).length}</td>
          ${central ? `<td>${a.vigente ? '<button data-accion="cerrar" class="secundario">Cerrar alerta</button>' : ''}</td>` : ''}</tr>`;
      }).join('') + '</tbody>';
    const le = afectados.filter(x => ids.has(x.alerta_id) && (!at || (at === 'atendidos') === !!x.atendida_en));
    $('#tabla-afectados', raiz).innerHTML = le.length === 0 ? '<tr><td class="sutil">Sin equipos afectados con ese filtro.</td></tr>' :
      `<thead><tr><th>Alerta</th><th>Folio</th><th>Unidad</th><th>Equipo</th><th>Serie</th><th>Atención</th><th></th></tr></thead><tbody>` +
      le.map(x => `<tr data-alerta="${x.alerta_id}" data-equipo="${x.equipo_id}"><td>${esc(x.alerta)}</td><td>${esc(x.folio)}</td><td>${esc(x.unidad)}</td>
        <td class="equipo">${esc(x.nombre_original)} · ${esc(x.marca)} ${esc(x.modelo)}</td><td>${esc(x.serie)}</td>
        <td class="motivo">${x.atendida_en ? `${esc(x.nota)}<br><span class="sutil">${esc(x.atendida_por_nombre)} · ${esc(fecha(x.atendida_en))}</span>` : '<span class="etiqueta alerta">Sin atender</span>'}</td>
        <td>${puede(x.clues) && alertas.find(a => a.id === x.alerta_id)?.vigente ? `<button data-accion="atender" class="secundario">${x.atendida_en ? 'Actualizar' : 'Registrar atención'}</button>` : ''}</td></tr>`).join('') + '</tbody>';
  };
  const cargar = async () => { [alertas, afectados] = await intentar(() => Promise.all([api.listarAlertasSanitarias(), api.alertasEquipos()])); pintar(); };
  raiz.querySelectorAll('.filtros select').forEach(el => { el.oninput = pintar; });
  if (central) {
    $('#a-nueva', raiz).onclick = async () => {
      const d = await pedir('Nueva alerta sanitaria', `
        <label>Fuente <input name="fuente" required placeholder="COFEPRIS, fabricante, FDA…"></label>
        <label>Referencia o número de la alerta <input name="referencia"></label>
        <label>Fecha <input name="fecha" type="date" value="${hoy()}"></label>
        <label>Título <input name="titulo" required></label>
        <label>Descripción <textarea name="descripcion"></textarea></label>
        <label>Marca afectada <input name="marca" required></label>
        <label>Modelo afectado <input name="modelo" placeholder="Vacío = todos los modelos de la marca"></label>
        <label>Acción requerida <textarea name="accion" placeholder="Revisar, retirar de uso, actualizar software…"></textarea></label>
        <p class="sutil">La marca y el modelo se comparan sin distinguir mayúsculas, espacios ni guiones. Se avisa a cada unidad con equipos que coinciden.</p>`, 'Registrar alerta');
      if (!d) return;
      const folio = await intentar(() => api.registrarAlertaSanitaria(d));
      await cargar();
      const n = afectados.filter(x => x.alerta === folio).length;
      avisar(`Alerta ${folio} registrada: ${n} equipo(s) coinciden`);
    };
  }
  $('#tabla-alertas', raiz).onclick = async (ev) => {
    if (ev.target.dataset.accion !== 'cerrar') return;
    await intentar(() => api.cerrarAlertaSanitaria(Number(ev.target.closest('tr').dataset.id)), 'Alerta cerrada');
    await cargar();
  };
  $('#tabla-afectados', raiz).onclick = async (ev) => {
    if (ev.target.dataset.accion !== 'atender') return;
    const tr = ev.target.closest('tr'), x = afectados.find(y => y.alerta_id === Number(tr.dataset.alerta) && y.equipo_id === Number(tr.dataset.equipo));
    const d = await pedir(`Atención a la alerta ${x.alerta} · ${x.folio}`, `
      <label>Qué se hizo con el equipo <textarea name="nota" required>${esc(x.nota ?? '')}</textarea></label>`, 'Guardar');
    if (!d) return;
    await intentar(() => api.atenderAlerta(x.alerta_id, x.equipo_id, d.nota), 'Atención registrada');
    await cargar();
  };
  $('#a-excel', raiz).onclick = () => api.descargarExcel(afectados.map(x => ({ Alerta: x.alerta, Folio: x.folio, CLUES: x.clues, Unidad: x.unidad,
    Equipo: x.nombre_original, Marca: x.marca, Modelo: x.modelo, Serie: x.serie, Atendida: x.atendida_en ? 'Sí' : 'No', Nota: x.nota ?? '',
    'Atendió': x.atendida_por_nombre ?? '' })), `alertas_sanitarias_${hoy()}.xlsx`, 'Alertas');
  await cargar();
}
