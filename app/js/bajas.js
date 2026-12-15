import * as api from './api.js';
import { $, esc, opciones, pedir, intentar, avisar } from './ui.js';

// Pestaña Bajas: solicitud → dictamen → revisión → autorizada / no procede, con historial de cada paso.
// Piden la baja la unidad dueña, su regional o Coordinación; dictaminan la regional o Coordinación;
// solo Coordinación autoriza, rechaza o regresa. El formato único del dictamen aún se define: mientras,
// se capturan los campos comunes a las tres propuestas y la base los guarda como un objeto.
export const ESTADOS_BAJA = {
  solicitada: 'Solicitada', en_dictamen: 'En dictamen', en_revision: 'En revisión',
  autorizada: 'Autorizada', no_procede: 'No procede', cancelada: 'Cancelada',
};
const ABIERTAS = ['solicitada', 'en_dictamen', 'en_revision'];
export const CAUSAS_BAJA = {
  irreparable: 'Daño irreparable', incosteable: 'Reparación incosteable', sin_refacciones: 'Sin refacciones o descontinuado',
  obsolescencia: 'Obsolescencia tecnológica', vida_util: 'Vida útil cumplida', riesgo: 'Riesgo para el paciente o el operador',
};
const RESULTADOS = { procede: 'Procede la baja', no_procede: 'No procede' };
const fecha = (v) => v ? new Date(v).toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: 'numeric' }) : '';
const fechaHora = (v) => v ? new Date(v).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' }) : '';
const dias = (s) => Math.floor(((s.cerrada_en ? new Date(s.cerrada_en) : new Date()) - new Date(s.solicitada_en)) / 86400000);
const equipoTxt = (e) => e ? `${e.folio} · ${e.nombre_original}${[e.marca, e.modelo].some(Boolean) ? ' · ' + [e.marca, e.modelo].filter(Boolean).join(' ') : ''}${e.serie ? ' · S/N ' + e.serie : ''}` : '';

export async function montarBajas(raiz, ctx) {
  const { perfil, central } = ctx;
  const unidades = Object.fromEntries(ctx.unidades.map(u => [u.clues, u.nombre]));
  const regional = perfil.nivel === 'oficina_regional';
  const dictamina = central || regional;
  raiz.innerHTML = `
    <h2>Solicitudes de baja</h2>
    <div class="filtros">
      ${perfil.nivel === 'unidad' ? '' : `<label>Unidad <select id="b-unidad">${opciones(unidades, '', 'Todas')}</select></label>`}
      <label>Estado <select id="b-estado">${opciones({ abiertas: 'En proceso', ...ESTADOS_BAJA, todas: 'Todas' }, 'abiertas')}</select></label>
      <label>Sustitución <select id="b-sustitucion">${opciones({ si: 'En un proyecto', no: 'Sin proyecto' }, '', 'Todas')}</select></label>
      <label>Buscar <input id="b-texto" type="search" placeholder="Folio, equipo, serie o motivo"></label>
      <button type="button" id="b-nueva">Solicitar baja</button>
      <button type="button" id="b-excel" class="secundario">Descargar Excel</button>
    </div>
    <p class="sutil">El formato único del dictamen está en definición; mientras, se registran los datos comunes a las propuestas.</p>
    <div class="desplazable"><table id="tabla-bajas"></table></div>`;

  let solicitudes = [], proyectoDe = {}, proyectos = [];
  const proyectoTxt = (s) => { const p = proyectoDe[s.equipo_id]; return p ? `${p.folio} · ${p.nombre}` : ''; };
  const visibles = () => {
    const u = $('#b-unidad', raiz)?.value, est = $('#b-estado', raiz).value, sus = $('#b-sustitucion', raiz).value;
    const t = $('#b-texto', raiz).value.toLowerCase();
    return solicitudes.filter(s => (!u || s.clues === u)
      && (est === 'todas' || (est === 'abiertas' ? ABIERTAS.includes(s.estado) : s.estado === est))
      && (!sus || (sus === 'si') === !!proyectoDe[s.equipo_id])
      && (!t || [s.folio, s.motivo, equipoTxt(s.equipos)].some(v => String(v ?? '').toLowerCase().includes(t))));
  };
  const pintar = () => {
    const v = visibles();
    $('#tabla-bajas', raiz).innerHTML = v.length === 0 ? '<tr><td class="sutil">Sin solicitudes.</td></tr>' :
      '<thead><tr><th>Folio</th><th>Solicitada</th><th>Unidad</th><th>Equipo</th><th>Motivo</th><th>Estado</th><th>Proyecto de sustitución</th><th>Días</th><th></th></tr></thead><tbody>' +
      v.map(s => `<tr data-id="${s.id}"><td>${esc(s.folio)}</td><td>${esc(fecha(s.solicitada_en))}</td><td>${esc(unidades[s.clues] || s.clues)}</td>
        <td class="equipo">${esc(equipoTxt(s.equipos))}</td><td class="motivo">${esc(s.motivo)}</td>
        <td><span class="etiqueta baja-${esc(s.estado)}">${esc(ESTADOS_BAJA[s.estado])}</span></td>
        <td>${proyectoDe[s.equipo_id] ? `<span class="etiqueta">${esc(proyectoTxt(s))}</span>` : '<span class="sutil">—</span>'}</td>
        <td>${dias(s)}</td><td><button data-accion="ver" class="secundario">Seguimiento</button></td></tr>`).join('') + '</tbody>';
  };
  const cargar = async () => {
    const [sol, enProy, proy] = await intentar(() => Promise.all([api.listarBajas(), api.equiposEnProyectos(), api.listarProyectos()]));
    solicitudes = sol; proyectos = proy;
    const porId = Object.fromEntries(proy.map(p => [p.id, p]));
    proyectoDe = Object.fromEntries(enProy.filter(x => porId[x.proyecto_id] && porId[x.proyecto_id].estado !== 'cancelado')
      .map(x => [x.equipo_id, porId[x.proyecto_id]]));
    pintar();
  };

  async function nueva() {
    let clues = perfil.clues;
    if (perfil.nivel !== 'unidad') {
      const d = await pedir('Solicitar baja', `<label>Unidad <select name="clues" required>${opciones(unidades, '', 'Elegir…')}</select></label>`, 'Siguiente');
      if (!d) return;
      clues = d.clues;
    }
    const abiertas = new Set(solicitudes.filter(s => ABIERTAS.includes(s.estado)).map(s => s.equipo_id));
    const equipos = (await intentar(() => api.todosLosEquipos({ clues }))).filter(e => !abiertas.has(e.id));
    if (!equipos.length) return avisar('La unidad no tiene equipos disponibles para solicitar baja');
    const lista = Object.fromEntries(equipos.map(e => [e.id, equipoTxt(e)]));
    const d = await pedir('Solicitar baja', `
      <label>Equipo <select name="equipo_id" required>${opciones(lista, '', 'Elegir…')}</select></label>
      <label>Motivo de la baja <textarea name="motivo" required placeholder="Qué le pasa al equipo y por qué ya no debe seguir en uso"></textarea></label>
      <p class="sutil">El equipo pasará a "En espera de baja" mientras se dictamina.</p>`, 'Enviar solicitud');
    if (!d) return;
    const folio = await intentar(() => api.solicitarBaja(Number(d.equipo_id), d.motivo));
    avisar(`Solicitud ${folio} registrada`);
    await cargar();
  }

  // Campos del dictamen mientras se define el formato único (comunes a las propuestas A, B y C).
  const camposDictamen = (dic = {}) => `
    <fieldset><legend>Dictamen técnico</legend>
      <div>${Object.entries(CAUSAS_BAJA).map(([k, t]) => `<label class="opcion"><input type="checkbox" name="causa_${k}"${(dic.causas || []).includes(k) ? ' checked' : ''}> ${esc(t)}</label>`).join('')}</div>
      <label>Diagnóstico técnico <textarea name="diagnostico">${esc(dic.diagnostico ?? '')}</textarea></label>
      <label>Resultado <select name="resultado">${opciones(RESULTADOS, dic.resultado ?? 'procede')}</select></label>
      <label>Recomendación (sustitución, destino del equipo) <textarea name="recomendacion">${esc(dic.recomendacion ?? '')}</textarea></label>
    </fieldset>`;
  const leerDictamen = (d) => ({
    causas: Object.keys(CAUSAS_BAJA).filter(k => d['causa_' + k]),
    diagnostico: (d.diagnostico || '').trim(), resultado: d.resultado, recomendacion: (d.recomendacion || '').trim(),
  });
  const verDictamen = (dic) => !dic || !Object.keys(dic).length ? '<p class="sutil">Sin dictamen todavía.</p>' : `
    <p>${(dic.causas || []).map(c => `<span class="etiqueta">${esc(CAUSAS_BAJA[c] || c)}</span>`).join(' ')}</p>
    ${dic.diagnostico ? `<p><strong>Diagnóstico:</strong> ${esc(dic.diagnostico)}</p>` : ''}
    ${dic.resultado ? `<p><strong>Resultado:</strong> ${esc(RESULTADOS[dic.resultado] || dic.resultado)}</p>` : ''}
    ${dic.recomendacion ? `<p><strong>Recomendación:</strong> ${esc(dic.recomendacion)}</p>` : ''}`;

  async function seguimiento(s) {
    const pasos = await intentar(() => api.pasosBaja(s.id));
    const historial = `<ul class="notas">${pasos.map(p => `<li><span class="etiqueta baja-${esc(p.estado)}">${esc(ESTADOS_BAJA[p.estado])}</span>
      <span class="sutil">${esc(fechaHora(p.hecho_en))} · ${esc(p.autor_nombre)}</span>${p.nota ? `<br>${esc(p.nota)}` : ''}</li>`).join('')}</ul>`;
    const abierta = ABIERTAS.includes(s.estado);
    const cabecera = `<p><strong>${esc(s.folio)}</strong> · <span class="etiqueta baja-${esc(s.estado)}">${esc(ESTADOS_BAJA[s.estado])}</span><br>
      ${esc(unidades[s.clues] || s.clues)}<br>${esc(equipoTxt(s.equipos))}</p>
      <p class="motivo">${esc(s.motivo)}<br><span class="sutil">Pidió ${esc(s.solicitada_por_nombre)} el ${esc(fechaHora(s.solicitada_en))}</span></p>
      <p>Proyecto de sustitución: ${proyectoDe[s.equipo_id] ? esc(proyectoTxt(s)) : '<span class="sutil">ninguno</span>'}</p>
      <h3>Historial</h3>${historial}`;

    // Qué puede hacer cada quien en cada paso (la base lo vuelve a revisar).
    const acciones = {};
    if (abierta && dictamina && s.estado !== 'en_revision') {
      acciones.guardar = 'Guardar dictamen';
      acciones.revision = 'Guardar y enviar a revisión de Coordinación';
    }
    if (central && s.estado === 'en_revision') {
      acciones.autorizada = 'Autorizar la baja (el equipo se elimina del inventario)';
      acciones.no_procede = 'No procede (el equipo regresa a su estado anterior)';
      acciones.en_dictamen = 'Regresar a dictamen';
    }
    if (abierta && (dictamina || s.estado === 'solicitada')) acciones.cancelada = 'Cancelar la solicitud';
    const proyectosAbiertos = Object.fromEntries(proyectos.filter(p => !['concluido', 'cancelado'].includes(p.estado)).map(p => [p.id, `${p.folio} · ${p.nombre}`]));
    const conDictamen = abierta && dictamina && s.estado !== 'en_revision';

    if (!Object.keys(acciones).length && !central) {
      await pedir(`Seguimiento ${s.folio}`, cabecera + '<h3>Dictamen</h3>' + verDictamen(s.dictamen), 'Cerrar');
      return;
    }
    const d = await pedir(`Seguimiento ${s.folio}`, `${cabecera}
      ${conDictamen ? camposDictamen(s.dictamen) : '<h3>Dictamen</h3>' + verDictamen(s.dictamen)}
      ${Object.keys(acciones).length ? `<label>Acción <select name="accion">${opciones(acciones, Object.keys(acciones)[0])}</select></label>
      <label>Nota <textarea name="nota" placeholder="Obligatoria al regresar, rechazar o cancelar"></textarea></label>` : ''}
      ${central && !proyectoDe[s.equipo_id] && Object.keys(proyectosAbiertos).length ? `<label>Agregar a proyecto de sustitución
        <select name="proyecto">${opciones(proyectosAbiertos, '', 'No agregar')}</select></label>` : ''}`, 'Guardar');
    if (!d) return;
    if (conDictamen && ['guardar', 'revision'].includes(d.accion)) {
      await intentar(() => api.guardarDictamen(s.id, leerDictamen(d)));
      if (d.accion === 'revision') await intentar(() => api.avanzarBaja(s.id, 'en_revision', d.nota));
      avisar(d.accion === 'revision' ? 'Dictamen enviado a revisión' : 'Dictamen guardado');
    } else if (d.accion) {
      await intentar(() => api.avanzarBaja(s.id, d.accion, d.nota), 'Solicitud actualizada');
    }
    if (d.proyecto) await intentar(() => api.agregarEquipoProyecto(Number(d.proyecto), s.equipo_id), 'Equipo agregado al proyecto');
    await cargar();
  }

  $('#b-nueva', raiz).onclick = () => nueva();
  $('#tabla-bajas', raiz).onclick = (ev) => {
    if (ev.target.dataset.accion === 'ver') seguimiento(solicitudes.find(s => s.id === Number(ev.target.closest('tr').dataset.id)));
  };
  raiz.querySelectorAll('.filtros select, .filtros input').forEach(el => { el.oninput = pintar; });
  $('#b-excel', raiz).onclick = () => api.descargarExcel(visibles().map(s => ({
    Folio: s.folio, Solicitada: fechaHora(s.solicitada_en), CLUES: s.clues, Unidad: unidades[s.clues], 'Folio equipo': s.equipos?.folio,
    Equipo: s.equipos?.nombre_original, Marca: s.equipos?.marca, Modelo: s.equipos?.modelo, Serie: s.equipos?.serie,
    Inventario: s.equipos?.num_inventario, Motivo: s.motivo, Estado: ESTADOS_BAJA[s.estado],
    Causas: (s.dictamen?.causas || []).map(c => CAUSAS_BAJA[c] || c).join(', '), Diagnóstico: s.dictamen?.diagnostico || '',
    Resultado: RESULTADOS[s.dictamen?.resultado] || '', 'Proyecto de sustitución': proyectoTxt(s),
    'Pidió': s.solicitada_por_nombre, Cerrada: fechaHora(s.cerrada_en), Días: dias(s) })),
    `solicitudes_baja_${new Date().toISOString().slice(0, 10)}.xlsx`, 'Bajas');
  await cargar();
}
