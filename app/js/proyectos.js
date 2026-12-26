import * as api from './api.js';
import { ESTADOS_BAJA } from './bajas.js';
import { TIPOS_NECESIDAD } from './necesidades.js';
import { $, esc, ESTADOS, opciones, pedir, intentar, avisar, hoy } from './ui.js';

// Pestaña Proyectos: proyectos de sustitución de equipo. Coordinación los crea y les agrega equipos;
// la región y la unidad ven los proyectos que incluyen equipo suyo (y solo ese equipo). El costo, solo Coordinación.
export const ESTADOS_PROYECTO = {
  planeacion: 'En planeación', en_gestion: 'En gestión', autorizado: 'Autorizado',
  en_adquisicion: 'En adquisición', concluido: 'Concluido', cancelado: 'Cancelado',
};
const pesos = (n) => Number(n).toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });
const equipoTxt = (e) => e ? `${e.folio} · ${e.nombre_original}${[e.marca, e.modelo].some(Boolean) ? ' · ' + [e.marca, e.modelo].filter(Boolean).join(' ') : ''}${e.serie ? ' · S/N ' + e.serie : ''}` : '';

export async function montarProyectos(raiz, ctx) {
  const { central } = ctx;
  const unidades = Object.fromEntries(ctx.directorio.map(u => [u.clues, u.nombre]));
  raiz.innerHTML = `
    <h2>Proyectos de sustitución</h2>
    <div class="filtros">
      <label>Estado <select id="p-estado">${opciones({ vigentes: 'Vigentes', ...ESTADOS_PROYECTO, todos: 'Todos' }, 'vigentes')}</select></label>
      <label>Buscar <input id="p-texto" type="search" placeholder="Folio, nombre o fuente"></label>
      ${central ? '<button type="button" id="p-nuevo">Nuevo proyecto</button>' : ''}
      <button type="button" id="p-excel" class="secundario">Descargar Excel</button>
    </div>
    ${central ? '' : '<p class="sutil">Aquí aparecen los proyectos que incluyen equipo de sus unidades o que atienden sus peticiones.</p>'}
    <div class="desplazable"><table id="tabla-proyectos"></table></div>`;

  let proyectos = [], enProyecto = [], costos = {}, peticiones = [], seguimiento = {};
  // Ampliaciones y nueva tecnología que atiende el proyecto (las sustituciones van por equipo).
  const peticionesDe = (p) => peticiones.filter(n => n.proyecto_id === p.id);
  const porAdquirir = (p) => peticionesDe(p).reduce((t, n) => t + n.cantidad, 0);
  const equiposDe = (p) => enProyecto.filter(x => x.proyecto_id === p.id);
  const costoDe = (p) => equiposDe(p).reduce((t, x) => t + Number(costos[x.equipo_id] ?? 0), 0);
  const visibles = () => {
    const est = $('#p-estado', raiz).value, t = $('#p-texto', raiz).value.toLowerCase();
    return proyectos.filter(p => (est === 'todos' || (est === 'vigentes' ? !['concluido', 'cancelado'].includes(p.estado) : p.estado === est))
      && (!t || [p.folio, p.nombre, p.fuente_financiamiento, p.descripcion].some(v => String(v ?? '').toLowerCase().includes(t))));
  };
  const pintar = () => {
    const v = visibles();
    $('#tabla-proyectos', raiz).innerHTML = v.length === 0 ? '<tr><td class="sutil">Sin proyectos.</td></tr>' :
      `<thead><tr><th>Folio</th><th>Proyecto</th><th>Ejercicio</th><th>Fuente de financiamiento</th><th>Estado</th><th class="num">Equipos</th>
        ${central ? '<th class="num">Costo de los equipos</th>' : ''}<th></th></tr></thead><tbody>` +
      v.map(p => `<tr data-id="${p.id}"><td>${esc(p.folio)}</td><td class="motivo"><strong>${esc(p.nombre)}</strong>${p.descripcion ? `<br><span class="sutil">${esc(p.descripcion)}</span>` : ''}</td>
        <td>${esc(p.ejercicio)}</td><td>${esc(p.fuente_financiamiento)}</td><td><span class="etiqueta proyecto-${esc(p.estado)}">${esc(ESTADOS_PROYECTO[p.estado])}</span></td>
        <td class="num">${equiposDe(p).length}${porAdquirir(p) ? `<br><span class="sutil">+ ${porAdquirir(p)} por ampliación o nuevos</span>` : ''}</td>${central ? `<td class="num">${esc(pesos(costoDe(p)))}</td>` : ''}
        <td><button data-accion="ver" class="secundario">${central ? 'Ver y editar' : 'Ver equipos'}</button></td></tr>`).join('') + '</tbody>';
  };
  const cargar = async () => {
    let seg;
    [proyectos, enProyecto, peticiones, seg] = await intentar(() => Promise.all([api.listarProyectos(), api.equiposEnProyectos(), api.listarNecesidades(), api.seguimientoSustitucion()]));
    seguimiento = Object.fromEntries(seg.map(r => [r.equipo_id, r]));
    costos = central ? await api.costos(enProyecto.map(x => x.equipo_id)) : {};
    pintar();
  };

  const camposProyecto = (p = {}) => `
    <label>Nombre <input name="nombre" required value="${esc(p.nombre ?? '')}"></label>
    <label>Descripción <textarea name="descripcion">${esc(p.descripcion ?? '')}</textarea></label>
    <label>Ejercicio (año) <input name="ejercicio" type="number" min="2000" max="2100" value="${esc(p.ejercicio ?? new Date().getFullYear() + 1)}"></label>
    <label>Fuente de financiamiento <input name="fuente_financiamiento" value="${esc(p.fuente_financiamiento ?? '')}" placeholder="Texto libre"></label>`;

  async function nuevo() {
    const d = await pedir('Nuevo proyecto de sustitución', camposProyecto(), 'Crear proyecto');
    if (!d) return;
    const folio = await intentar(() => api.crearProyecto(d));
    avisar(`Proyecto ${folio} creado; ahora agréguele equipos`);
    await cargar();
  }

  async function ver(p) {
    const eqs = equiposDe(p);
    const tabla = eqs.length === 0 ? '<p class="sutil">Sin equipos todavía.</p>' :
      `<div class="a-lo-ancho"><table><thead><tr>${central ? '<th>Quitar</th>' : ''}<th>Equipo</th><th>Unidad</th><th>Estado</th><th>Petición</th><th>Dictamen</th>${central ? '<th class="num">Costo</th>' : ''}</tr></thead><tbody>` +
      eqs.map(x => `<tr>${central ? `<td><input type="checkbox" name="quitar_${x.equipo_id}" aria-label="Quitar ${esc(x.equipos?.folio)}"></td>` : ''}
        <td class="equipo">${esc(equipoTxt(x.equipos))}</td><td>${esc(unidades[x.equipos?.clues] || x.equipos?.clues)}</td>
        <td>${x.equipos?.estado_registro === 'baja' ? 'Eliminado' : esc(ESTADOS[x.equipos?.estado])}</td>
        <td>${esc(seguimiento[x.equipo_id]?.necesidad_folio) || '<span class="sutil">Sin petición</span>'}</td>
        <td>${seguimiento[x.equipo_id]?.baja_folio ? `${esc(seguimiento[x.equipo_id].baja_folio)}<br><span class="etiqueta baja-${esc(seguimiento[x.equipo_id].baja_estado)}">${esc(ESTADOS_BAJA[seguimiento[x.equipo_id].baja_estado])}</span>` : '<span class="sutil">Sin dictamen</span>'}</td>
        ${central ? `<td class="num">${costos[x.equipo_id] != null ? esc(pesos(costos[x.equipo_id])) : ''}</td>` : ''}</tr>`).join('') + '</tbody></table></div>';
    const pets = peticionesDe(p);
    const tablaPeticiones = pets.length === 0 ? '' : `<h3>Ampliación y nueva tecnología (${pets.length})</h3>
      <div class="a-lo-ancho"><table><thead><tr>${central ? '<th>Quitar</th>' : ''}<th>Petición</th><th>Equipo</th><th class="num">Cantidad</th><th>Unidad</th><th>Servicio</th></tr></thead><tbody>${pets.map(n => `<tr>
        ${central ? `<td><input type="checkbox" name="quitar_peticion_${n.id}" aria-label="Quitar ${esc(n.folio)}"></td>` : ''}
        <td>${esc(n.folio)}<br><span class="sutil">${esc(TIPOS_NECESIDAD[n.tipo])}</span></td><td class="equipo">${esc(n.equipo_requerido)}</td><td class="num">${n.cantidad}</td>
        <td>${esc(unidades[n.clues] || n.clues)}</td><td>${esc(n.areas?.nombre)}</td></tr>`).join('')}</tbody></table></div>`;
    if (!central) { await pedir(`${p.folio} · ${p.nombre}`, `<p>Estado: ${esc(ESTADOS_PROYECTO[p.estado])}</p>${eqs.length || !pets.length ? tabla : ''}${tablaPeticiones}`, 'Cerrar'); return; }
    const abierto = !['concluido', 'cancelado'].includes(p.estado);
    const d = await pedir(`${p.folio} · ${p.nombre}`, `${camposProyecto(p)}
      <label>Estado <select name="estado">${opciones(ESTADOS_PROYECTO, p.estado)}</select></label>
      <h3>Equipos (${eqs.length})</h3>${tabla}${tablaPeticiones}
      ${abierto ? `<label>Agregar equipos por folio <textarea name="folios" placeholder="EM-000123, EM-000456"></textarea></label>
      <p class="sutil">Escriba los folios de inventario separados por coma o en renglones distintos. También puede agregarlos desde las pestañas Bajas y Necesidades.</p>` : ''}`);
    if (!d) return;
    await intentar(() => api.editarProyecto(p.id, d));
    for (const x of eqs) if (d['quitar_' + x.equipo_id]) await intentar(() => api.quitarEquipoProyecto(p.id, x.equipo_id));
    for (const n of pets) if (d['quitar_peticion_' + n.id]) await intentar(() => api.proyectoDeNecesidad(n.id, null));
    const folios = [...new Set((d.folios || '').toUpperCase().split(/[\s,;]+/).filter(Boolean))];
    if (folios.length) {
      const encontrados = await intentar(() => api.equiposPorFolio(folios));
      const faltan = folios.filter(f => !encontrados.some(e => e.folio === f));
      const errores = [];
      for (const e of encontrados) {
        try { await api.agregarEquipoProyecto(p.id, e.id); } catch (err) { errores.push(`${e.folio}: ${err.message}`); }
      }
      if (faltan.length) errores.push(`No se encontraron: ${faltan.join(', ')}`);
      avisar(errores.length ? errores.join(' · ') : `Se agregaron ${encontrados.length} equipo(s)`);
    } else avisar('Proyecto guardado');
    await cargar();
  }

  if (central) $('#p-nuevo', raiz).onclick = () => nuevo();
  $('#tabla-proyectos', raiz).onclick = (ev) => {
    if (ev.target.dataset.accion === 'ver') ver(proyectos.find(p => p.id === Number(ev.target.closest('tr').dataset.id)));
  };
  raiz.querySelectorAll('.filtros select, .filtros input').forEach(el => { el.oninput = pintar; });
  $('#p-excel', raiz).onclick = () => {
    const filas = visibles().flatMap(p => equiposDe(p).map(x => ({
      Proyecto: p.folio, Nombre: p.nombre, Ejercicio: p.ejercicio, Fuente: p.fuente_financiamiento, 'Estado del proyecto': ESTADOS_PROYECTO[p.estado],
      'Folio equipo': x.equipos?.folio, Equipo: x.equipos?.nombre_original, Marca: x.equipos?.marca, Modelo: x.equipos?.modelo, Serie: x.equipos?.serie,
      CLUES: x.equipos?.clues, Unidad: unidades[x.equipos?.clues], Tipo: 'Sustitución', Cantidad: 1, Petición: seguimiento[x.equipo_id]?.necesidad_folio ?? '',
      Dictamen: seguimiento[x.equipo_id]?.baja_folio ?? '', 'Estado del dictamen': ESTADOS_BAJA[seguimiento[x.equipo_id]?.baja_estado] ?? '', ...(central ? { Costo: costos[x.equipo_id] ?? '' } : {}) }))
      .concat(peticionesDe(p).map(n => ({ Proyecto: p.folio, Nombre: p.nombre, Ejercicio: p.ejercicio, Fuente: p.fuente_financiamiento, 'Estado del proyecto': ESTADOS_PROYECTO[p.estado],
        Equipo: n.equipo_requerido, CLUES: n.clues, Unidad: unidades[n.clues], Tipo: TIPOS_NECESIDAD[n.tipo], Cantidad: n.cantidad, Petición: n.folio }))));
    if (!filas.length) return avisar('No hay equipos en los proyectos mostrados');
    api.descargarExcel(filas, `proyectos_sustitucion_${hoy()}.xlsx`, 'Proyectos');
  };
  await cargar();
}
