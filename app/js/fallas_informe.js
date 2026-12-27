import * as api from './api.js';
import { $, esc, opciones, intentar, hoy, fechaLocal } from './ui.js';
import { imprimirHoja } from './impresion.js';
import { equipoTxt, etiquetaRiesgo, pasoFalla, fecha, dias, RIESGOS } from './fallas.js';

// Informe semanal de los reportes de falla, por área: cada quien abre el suyo (Daniel, 26 dic 2026: a quién llega y qué trae).
// Se calcula al abrirlo con lo que la base deja ver a cada persona; nada sale por correo.
const MS_DIA = 86400000;
const lunes = (n) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7) - 7 * n); return d; };
const promedio = (l) => l.length ? (l.reduce((a, b) => a + b, 0) / l.length).toLocaleString('es-MX', { maximumFractionDigits: 1 }) : '—';
const agrupar = (l, f) => l.reduce((g, x) => { const k = f(x); (g[k] = g[k] || []).push(x); return g; }, {});
const tabla = (cols, filas) => filas.length === 0 ? '<p class="sutil">Nada en esta semana.</p>' :
  `<div class="a-lo-ancho"><table class="historial"><thead><tr>${cols.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${filas.map(f => `<tr>${f.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;

export async function montarInformeFallas(raiz, ctx) {
  const { nivel } = ctx.perfil;
  const departamentos = Object.fromEntries(ctx.departamentos.map(d => [d.id, d.nombre]));
  const activos = ctx.departamentos.filter(d => d.activo);
  const propio = activos.find(d => d.id === ctx.perfil.departamento_id) || activos.find(d => d.funcion === 'recibe') || activos[0];
  const semanas = Object.fromEntries([...Array(8)].map((_, i) => { const a = lunes(i), b = new Date(a); b.setDate(b.getDate() + 6);
    return [i, `${i === 0 ? 'Esta semana: ' : ''}${fecha(fechaLocal(a))} al ${fecha(fechaLocal(b))}`]; }));
  raiz.innerHTML = `<div class="filtros">
      <label>Semana <select id="i-semana">${Object.entries(semanas).map(([k, t]) => `<option value="${k}">${esc(t)}</option>`).join('')}</select></label>
      ${ctx.central ? `<label>Informe de <select id="i-depto">${opciones(Object.fromEntries(activos.map(d => [d.id, d.nombre])), propio?.id)}</select></label>` : ''}
      <button type="button" id="i-pdf" class="secundario">Imprimir o guardar PDF</button>
      <button type="button" id="i-excel" class="secundario">Descargar Excel</button></div>
    <div id="informe-fallas"><p class="sutil">Preparando el informe…</p></div>`;
  const [fallas, atrasadas, contratos, equiposContrato] = await intentar(() => Promise.all([api.listarFallas(), api.fallasAtrasadas().catch(() => []),
    ctx.central ? api.listarContratos().catch(() => []) : [], ctx.central ? api.equiposDeContratos().catch(() => []) : []]));
  const unidad = Object.fromEntries(ctx.unidades.map(u => [u.clues, u])), region = Object.fromEntries(ctx.oficinas.map(o => [o.id, o.nombre]));
  const nombreUnidad = (r) => unidad[r.clues]?.nombre || r.clues, nombreRegion = (r) => region[unidad[r.clues]?.oficina_id] || 'Sin región';
  const contratoDe = (r) => equiposContrato.filter(x => x.equipo_id === r.equipo_id).map(x => contratos.find(c => c.id === x.contrato_id)?.numero).filter(Boolean).join(', ');
  const retraso = new Map(atrasadas.map(a => [a.id, a.dias_sin_movimiento]));
  let actual = null;

  function calcular() {
    const n = Number($('#i-semana', raiz).value), desde = lunes(n), hasta = new Date(desde); hasta.setDate(hasta.getDate() + 7);
    const en = (v) => v && new Date(v) >= desde && new Date(v) < hasta;
    // Lo abierto se toma al cierre de la semana elegida (o a este momento, si es la actual).
    const abiertos = (l) => l.filter(r => new Date(r.reportado_en) < hasta && (!r.resuelto_en || new Date(r.resuelto_en) >= hasta));
    const resueltos = (l) => l.filter(r => en(r.resuelto_en)), nuevos = (l) => l.filter(r => en(r.reportado_en));
    const dep = ctx.central ? activos.find(d => d.id === Number($('#i-depto', raiz).value)) : null;
    const atrasados = (l) => n === 0 ? l.filter(r => retraso.has(r.id)) : []; // solo se conoce el atraso de hoy
    const cifras = (pares) => `<div class="cifras">${pares.map(([t, v, alerta]) => `<div class="cifra${alerta && v ? ' alerta' : ''}"><span class="sutil">${esc(t)}</span><strong>${v}</strong></div>`).join('')}</div>`;
    const generales = (l) => [['Abiertos', abiertos(l).length], ['Nuevos en la semana', nuevos(l).length], ['Resueltos en la semana', resueltos(l).length],
      ['Fuera de servicio', abiertos(l).filter(r => r.fuera_servicio).length, true], ...(n === 0 ? [['Atrasados', atrasados(l).length, true]] : [])];
    const lista = (l, conUnidad = true) => tabla(['Folio', ...(conUnidad ? ['Unidad'] : []), 'Equipo', 'Riesgo', 'En qué va', 'Días'], l.map(r => [esc(r.folio), ...(conUnidad ? [esc(nombreUnidad(r))] : []),
      esc(equipoTxt(r.equipos)), etiquetaRiesgo(r.riesgo), esc(pasoFalla(r, departamentos)) + (r.espera_refaccion ? ' · esperando refacción' : ''), dias(r)]));
    const por = (l, titulo, f) => {
      const g = agrupar([...new Set([...abiertos(l), ...nuevos(l), ...resueltos(l)])], f);
      return tabla([titulo, 'Abiertos', 'Nuevos', 'Resueltos', 'Días de atención', ...(n === 0 ? ['Atrasados'] : [])], Object.entries(g).sort(([, a], [, b]) => abiertos(b).length - abiertos(a).length)
        .map(([k, x]) => [esc(k), abiertos(x).length, nuevos(x).length, resueltos(x).length, promedio(resueltos(x).map(r => (new Date(r.resuelto_en) - new Date(r.reportado_en)) / MS_DIA)), ...(n === 0 ? [atrasados(x).length] : [])]));
    };

    if (nivel === 'unidad') {
      const ab = abiertos(fallas), conf = fallas.filter(r => r.etapa === 'confirmar');
      return { titulo: ctx.unidadPropia?.nombre || 'Mi unidad', filas: [...ab, ...resueltos(fallas)], semana: semanas[n],
        html: cifras(generales(fallas).filter(([t]) => t !== 'Atrasados')) + `<h3>Reportes abiertos</h3>${lista(ab, false)}<h3>Esperan que confirme si ya funcionan</h3>${lista(conf, false)}` };
    }
    if (nivel === 'oficina_regional') return { titulo: region[ctx.perfil.oficina_id] || 'Mi región', filas: [...abiertos(fallas), ...resueltos(fallas)], semana: semanas[n],
      html: cifras(generales(fallas)) + `<h3>Por unidad</h3>${por(fallas, 'Unidad', nombreUnidad)}<h3>Faltan por revisar en la región</h3>${lista(abiertos(fallas).filter(r => r.etapa === 'region' && r.estado === 'abierto'))}` };

    if (dep?.funcion === 'consulta') return { titulo: dep.nombre, filas: abiertos(fallas), semana: semanas[n],
      html: cifras(generales(fallas)) + `<h3>Por región</h3>${por(fallas, 'Región', nombreRegion)}${n === 0 ? `<h3>Riesgo alto atrasado</h3>${lista(atrasados(fallas).filter(r => r.riesgo === 'alto'))}` : ''}` };
    if (!dep || dep.funcion === 'recibe') {
      const anio = Date.now() - 365 * MS_DIA;
      const repetidos = Object.values(agrupar(fallas.filter(r => new Date(r.reportado_en) >= anio), r => r.equipo_id)).filter(l => l.length > 1).sort((a, b) => b.length - a.length).slice(0, 20);
      return { titulo: dep?.nombre || 'Coordinación', filas: [...abiertos(fallas), ...resueltos(fallas)], semana: semanas[n],
        html: cifras(generales(fallas)) + `<h3>Por región</h3>${por(fallas, 'Región', nombreRegion)}
          <h3>Por departamento</h3>${por(fallas.filter(r => r.etapa === 'coordinacion' || r.departamento_id), 'Departamento', r => departamentos[r.departamento_id] || 'Sin turnar')}
          ${n === 0 ? `<h3>Atrasados</h3>${lista(atrasados(fallas))}` : ''}
          <h3>Equipos con más de una falla en 12 meses</h3>${tabla(['Equipo', 'Unidad', 'Fallas', 'Última'], repetidos.map(l => [esc(equipoTxt(l[0].equipos)), esc(nombreUnidad(l[0])), l.length, esc(fecha(l[0].reportado_en))]))}` };
    }
    const suyos = fallas.filter(r => r.departamento_id === dep.id), ab = abiertos(suyos);
    const sinReparar = resueltos(suyos).filter(r => ['baja', 'proyecto'].includes(r.salida));
    const g = agrupar(ab, r => `${r.proveedor || 'Sin proveedor'}|${contratoDe(r) || 'Sin contrato'}`);
    return { titulo: dep.nombre, filas: [...ab, ...resueltos(suyos)], semana: semanas[n],
      html: cifras([...generales(suyos), ['Esperan refacción', ab.filter(r => r.espera_refaccion).length]]) + `<h3>Pendientes por proveedor y contrato</h3>
        ${tabla(['Proveedor', 'Contrato', 'Pendientes', 'Días abiertos (promedio)'], Object.entries(g).map(([k, l]) => [...k.split('|').map(esc), l.length, promedio(l.map(dias))]))}
        <h3>Pendientes</h3>${lista(ab)}<h3>Pasaron a baja o a proyecto en la semana</h3>${lista(sinReparar)}` };
  }
  const pintar = () => { actual = calcular(); $('#informe-fallas', raiz).innerHTML = `<h2>${esc(actual.titulo)}</h2>${actual.html}`; };
  raiz.querySelectorAll('.filtros select').forEach(s => { s.onchange = pintar; });
  $('#i-pdf', raiz).onclick = () => imprimirHoja('Informe semanal de reportes de falla', `informe_fallas_${hoy()}`, actual.html, [actual.titulo, actual.semana]);
  $('#i-excel', raiz).onclick = () => api.descargarExcel(actual.filas.map(r => ({ Folio: r.folio, Región: nombreRegion(r), Unidad: nombreUnidad(r), Equipo: equipoTxt(r.equipos), Falla: r.descripcion,
    Riesgo: RIESGOS[r.riesgo] || '', 'Fuera de servicio': r.fuera_servicio ? 'Sí' : 'No', 'En qué va': pasoFalla(r, departamentos), 'Esperando refacción': r.espera_refaccion ? 'Sí' : 'No',
    Proveedor: r.proveedor, ...(ctx.central ? { Contrato: contratoDe(r) } : {}), Reportado: fecha(r.reportado_en), Resuelto: fecha(r.resuelto_en), Días: dias(r) })), `informe_fallas_${hoy()}.xlsx`, 'Informe');
  pintar();
}
