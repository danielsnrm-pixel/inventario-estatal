import * as api from './api.js';
import { $, esc, opciones, pedir, intentar, avisar, hoy } from './ui.js';

// Reportes de falla de equipos de alta tecnología.
// La unidad reporta y agrega notas; la región consulta; Coordinación y administrador dan seguimiento.
export const ESTADOS_FALLA = { abierto: 'Abierto', en_atencion: 'En atención', resuelto: 'Resuelto' };
// Riesgo automático (v1.7.0): alto = fuera de servicio y (soporte de vida o área crítica); medio = fuera de servicio,
// o soporte de vida con falla; bajo = lo demás. Coordinación puede ajustarlo con nota.
export const RIESGOS = { alto: 'Alto', medio: 'Medio', bajo: 'Bajo' };
const etiquetaRiesgo = (r) => r ? `<span class="etiqueta riesgo-${esc(r)}">${esc(RIESGOS[r])}</span>` : '';
const fecha = (v) => v ? new Date(v).toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: 'numeric' }) : '';
const fechaHora = (v) => v ? new Date(v).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' }) : '';
const dias = (r) => Math.floor(((r.resuelto_en ? new Date(r.resuelto_en) : new Date()) - new Date(r.reportado_en)) / 86400000);
const equipoTxt = (e) => e ? `${e.folio} · ${e.nombre_original}${[e.marca, e.modelo].some(Boolean) ? ' · ' + [e.marca, e.modelo].filter(Boolean).join(' ') : ''}${e.serie ? ' · S/N ' + e.serie : ''}` : '';

export async function montarFallas(raiz, ctx) {
  const unidades = Object.fromEntries(ctx.unidades.map(u => [u.clues, u.nombre]));
  const departamentos = Object.fromEntries(ctx.departamentos.map(d => [d.id, d.nombre]));
  const vigentes = (actual) => Object.fromEntries(ctx.departamentos.filter(d => d.activo || d.id === actual).map(d => [d.id, d.nombre]));
  const puedeReportar = ctx.central || ctx.perfil.nivel === 'unidad';
  raiz.innerHTML = `
    <h2>Reportes de falla de equipos de alta tecnología</h2>
    <div class="filtros">
      ${ctx.perfil.nivel === 'unidad' ? '' : `<label>Unidad <select id="f-unidad">${opciones(unidades, '', 'Todas')}</select></label>`}
      <label>Estado <select id="f-estado">${opciones({ pendientes: 'Abiertos y en atención', ...ESTADOS_FALLA, todos: 'Todos' }, 'pendientes')}</select></label>
      <label>Riesgo <select id="f-riesgo">${opciones(RIESGOS, '', 'Todos')}</select></label>
      ${ctx.central ? `<label>Departamento <select id="f-depto">${opciones({ ...departamentos, ninguno: 'Sin turnar' }, '', 'Todos')}</select></label>` : ''}
      <label>Buscar <input id="f-texto" type="search" placeholder="Folio, equipo, serie o falla"></label>
      ${puedeReportar ? '<button type="button" id="f-nuevo">Reportar falla</button>' : ''}
      <button type="button" id="f-excel" class="secundario">Descargar Excel</button>
    </div>
    <div class="desplazable"><table id="tabla-fallas"></table></div>`;

  let reportes = [];
  const visibles = () => {
    const u = $('#f-unidad', raiz)?.value, est = $('#f-estado', raiz).value, t = $('#f-texto', raiz).value.toLowerCase();
    const rg = $('#f-riesgo', raiz).value, dep = $('#f-depto', raiz)?.value;
    return reportes.filter(r => (!u || r.clues === u) && (!rg || r.riesgo === rg)
      && (!dep || (dep === 'ninguno' ? !r.departamento_id : r.departamento_id === Number(dep)))
      && (est === 'todos' || (est === 'pendientes' ? r.estado !== 'resuelto' : r.estado === est))
      && (!t || [r.folio, r.descripcion, r.proveedor, equipoTxt(r.equipos)].some(v => String(v ?? '').toLowerCase().includes(t))));
  };
  const pintar = () => {
    const v = visibles();
    $('#tabla-fallas', raiz).innerHTML = v.length === 0 ? '<tr><td class="sutil">Sin reportes.</td></tr>' :
      `<thead><tr><th>Folio</th><th>Reportado</th><th>Unidad</th><th>Equipo</th><th>Falla</th><th>Riesgo</th><th>Fuera de servicio</th><th>Estado</th>${ctx.central ? '<th>Departamento</th>' : ''}<th>Proveedor</th><th>Días</th><th></th></tr></thead><tbody>` +
      v.map(r => `<tr data-id="${r.id}"><td>${esc(r.folio)}</td><td>${esc(fecha(r.reportado_en))}</td><td>${esc(unidades[r.clues] || r.clues)}</td>
        <td class="equipo">${esc(equipoTxt(r.equipos))}</td><td class="motivo">${esc(r.descripcion)}</td><td>${etiquetaRiesgo(r.riesgo)}</td>
        <td>${r.fuera_servicio ? '<span class="etiqueta alerta">Sí</span>' : 'No'}</td>
        <td><span class="etiqueta estado-${esc(r.estado)}">${esc(ESTADOS_FALLA[r.estado])}</span></td>${ctx.central ? `<td>${r.departamento_id ? esc(departamentos[r.departamento_id]) : '<span class="sutil">Sin turnar</span>'}</td>` : ''}<td>${esc(r.proveedor)}</td>
        <td>${dias(r)}</td><td><button data-accion="ver" class="secundario">Seguimiento</button></td></tr>`).join('') + '</tbody>';
  };
  const cargar = async () => { reportes = await intentar(() => api.listarFallas()); pintar(); };

  async function reportar() {
    let clues = ctx.perfil.clues;
    if (ctx.central) {
      const d = await pedir('Reportar falla', `<label>Unidad <select name="clues" required>${opciones(unidades, '', 'Elegir…')}</select></label>`, 'Siguiente');
      if (!d) return;
      clues = d.clues;
    }
    const equipos = await intentar(() => api.todosLosEquipos({ clues, nivel_tecnologico: 'alta' }));
    if (!equipos.length) return avisar('La unidad no tiene equipos de alta tecnología registrados');
    const lista = Object.fromEntries(equipos.map(e => [e.id, equipoTxt(e)]));
    const d = await pedir('Reportar falla', `
      <label>Equipo <select name="equipo_id" required>${opciones(lista, '', 'Elegir…')}</select></label>
      <label>¿Qué falla presenta? <textarea name="descripcion" required></textarea></label>
      <label>¿Quedó fuera de servicio? <select name="fuera_servicio">${opciones({ true: 'Sí', false: 'No, sigue en uso' }, 'true')}</select></label>
      <p class="sutil">Si el equipo ya no funciona, cambie también su estado en el inventario.</p>`, 'Enviar reporte');
    if (!d) return;
    const folio = await intentar(() => api.reportarFalla(Number(d.equipo_id), d.descripcion, d.fuera_servicio === 'true'));
    await cargar();
    const nuevo = reportes.find(r => r.folio === folio);
    avisar(nuevo?.riesgo === 'alto' ? `Reporte ${folio} registrado con riesgo ALTO: se avisó a su oficina regional y a Coordinación` : `Reporte ${folio} registrado`);
  }

  async function seguimiento(r) {
    const notas = await intentar(() => api.notasFalla(r.id));
    const historial = notas.length === 0 ? '<p class="sutil">Sin notas todavía.</p>' :
      `<ul class="notas">${notas.map(n => `<li><span class="sutil">${esc(fechaHora(n.escrita_en))} · ${esc(n.autor_nombre)}</span><br>${esc(n.texto)}</li>`).join('')}</ul>`;
    const abierto = r.estado !== 'resuelto';
    const cabecera = `<p><strong>${esc(r.folio)}</strong> · Riesgo ${etiquetaRiesgo(r.riesgo)} · ${esc(unidades[r.clues] || r.clues)}<br>${esc(equipoTxt(r.equipos))}</p>
      <p class="motivo">${esc(r.descripcion)}<br><span class="sutil">Reportó ${esc(r.reportado_por_nombre)} el ${esc(fechaHora(r.reportado_en))}${r.resuelto_en ? ' · resuelto el ' + esc(fechaHora(r.resuelto_en)) : ''}</span></p>
      <h3>Notas de seguimiento</h3>${historial}`;
    if (ctx.central) {
      const d = await pedir(`Seguimiento ${r.folio}`, `${cabecera}
        <label>Estado <select name="estado">${opciones(ESTADOS_FALLA, r.estado)}</select></label>
        ${abierto ? `<label>Departamento que lo atiende <select name="departamento">${opciones(vigentes(r.departamento_id), r.departamento_id, 'Sin turnar')}</select></label>` : ''}
        <label>Proveedor que atiende <input name="proveedor" value="${esc(r.proveedor ?? '')}" placeholder="Texto libre"></label>
        <label>Nota <textarea name="nota" placeholder="Obligatoria al marcar como resuelto: cómo se resolvió"></textarea></label>
        <fieldset><legend>Riesgo</legend>
          <label>Riesgo <select name="riesgo">${opciones(RIESGOS, r.riesgo)}</select></label>
          <label>Por qué cambia el riesgo <input name="nota_riesgo" placeholder="Solo si lo cambia"></label></fieldset>`);
      if (!d) return;
      if (abierto && Number(d.departamento || 0) !== (r.departamento_id || 0)) await intentar(() => api.turnarFalla(r.id, Number(d.departamento)));
      if (d.riesgo !== r.riesgo) await intentar(() => api.ajustarRiesgoFalla(r.id, d.riesgo, d.nota_riesgo));
      if (d.estado !== r.estado || (d.proveedor || '') !== (r.proveedor || '') || d.nota?.trim())
        await intentar(() => api.seguimientoFalla(r.id, d.estado, d.proveedor, d.nota));
      avisar('Seguimiento guardado');
      return cargar();
    }
    const puedeNota = abierto && ctx.perfil.nivel === 'unidad';
    const d = await pedir(`Seguimiento ${r.folio}`, cabecera + (puedeNota ? '<label>Agregar nota <textarea name="nota" required></textarea></label>' : ''),
      puedeNota ? 'Agregar nota' : 'Cerrar');
    if (!d || !puedeNota) return;
    await intentar(() => api.notaFalla(r.id, d.nota), 'Nota agregada');
    await cargar();
  }

  if (puedeReportar) $('#f-nuevo', raiz).onclick = () => reportar();
  $('#tabla-fallas', raiz).onclick = (ev) => {
    if (ev.target.dataset.accion === 'ver') seguimiento(reportes.find(r => r.id === Number(ev.target.closest('tr').dataset.id)));
  };
  raiz.querySelectorAll('.filtros select, .filtros input').forEach(el => { el.oninput = pintar; });
  $('#f-excel', raiz).onclick = () => api.descargarExcel(visibles().map(r => ({
    Folio: r.folio, Reportado: fechaHora(r.reportado_en), CLUES: r.clues, Unidad: unidades[r.clues], 'Folio equipo': r.equipos?.folio,
    Equipo: r.equipos?.nombre_original, Marca: r.equipos?.marca, Modelo: r.equipos?.modelo, Serie: r.equipos?.serie,
    Falla: r.descripcion, Riesgo: RIESGOS[r.riesgo] || '', 'Fuera de servicio': r.fuera_servicio ? 'Sí' : 'No', Estado: ESTADOS_FALLA[r.estado], ...(ctx.central ? { Departamento: departamentos[r.departamento_id] || '' } : {}), Proveedor: r.proveedor,
    'Reportó': r.reportado_por_nombre, Resuelto: fechaHora(r.resuelto_en), Días: dias(r) })),
    `reportes_falla_${hoy()}.xlsx`);
  await cargar();
}
