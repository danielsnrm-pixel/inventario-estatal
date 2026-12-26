import * as api from './api.js';
import { ESTADOS_NECESIDAD, pedirEquipo } from './necesidades.js';
import { $, esc, ESTADOS, NIVELES, opciones, pedir, intentar, avisar, hoy } from './ui.js';
import { CAUSAS_BAJA, RESULTADOS, MAX_FOTOS, datosAutomaticos, formularioB, leerB, vistaDictamen, urlsFotos, imprimirDictamen } from './dictamen.js';

// Pestaña Bajas: comenzar proceso → dictamen → revisión → autorizada / no procede, con historial de cada paso.
// Comienzan el proceso y elaboran el dictamen (formato B por formulario, o el archivo que expidió un proveedor)
// la unidad dueña, su regional o Coordinación. Solo Coordinación autoriza, rechaza o regresa. La unidad pide la
// cancelación y la confirma su regional o Coordinación. Cada quien ve solo lo suyo (la base lo filtra).
export const ESTADOS_BAJA = {
  solicitada: 'Solicitada', en_dictamen: 'En dictamen', en_revision: 'En revisión',
  autorizada: 'Autorizada', no_procede: 'No procede', cancelada: 'Cancelada',
};
export { CAUSAS_BAJA };
const ABIERTAS = ['solicitada', 'en_dictamen', 'en_revision'];
const PROPIEDAD = { propio: 'Propio', comodato: 'Comodato', arrendamiento: 'Arrendamiento' };
const fecha = (v) => v ? new Date(v).toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: 'numeric' }) : '';
const fechaHora = (v) => v ? new Date(v).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' }) : '';
const dias = (s) => Math.floor(((s.cerrada_en ? new Date(s.cerrada_en) : new Date()) - new Date(s.solicitada_en)) / 86400000);
const equipoTxt = (e) => e ? `${e.folio} · ${e.nombre_original}${[e.marca, e.modelo].some(Boolean) ? ' · ' + [e.marca, e.modelo].filter(Boolean).join(' ') : ''}${e.serie ? ' · S/N ' + e.serie : ''}` : '';
const tieneDictamen = (s) => (s.dictamen && Object.keys(s.dictamen).length > 0) || !!s.archivo_dictamen;
const tipoDictamen = (s) => s.dictamen?.formato === 'B' ? 'Formato B' : s.archivo_dictamen ? 'Archivo de proveedor' : tieneDictamen(s) ? 'Registro provisional' : '';

// Ficha y buscador de un equipo dentro de una ventana (también los usa Necesidades para pedir la sustitución).
export const vistaEquipo = (e, unidades) => `<dl class="datos">
    <dt>Folio</dt><dd>${esc(e.folio)}</dd>
    <dt>Unidad</dt><dd>${esc(e.unidades?.nombre ?? unidades[e.clues])} (${esc(e.clues)})</dd>
    <dt>Área</dt><dd>${esc(e.areas?.nombre ?? e.area_original) || '<span class="sutil">Sin área</span>'}</dd>
    <dt>Equipo</dt><dd>${esc(e.cat_cnis?.nombre || e.nombre_original)}${e.cat_cnis?.nombre && e.nombre_original !== e.cat_cnis.nombre ? ` <span class="sutil">(${esc(e.nombre_original)})</span>` : ''}</dd>
    <dt>Clave CNIS</dt><dd>${esc(e.cnis_clave) || '<span class="sutil">Pendiente</span>'}</dd>
    <dt>Marca / modelo</dt><dd>${esc([e.marca, e.modelo].filter(Boolean).join(' ')) || '—'}</dd>
    <dt>Serie</dt><dd>${esc(e.serie) || '—'}</dd>
    <dt>Número de inventario</dt><dd>${esc(e.num_inventario) || '—'}</dd>
    <dt>Año de adquisición</dt><dd>${esc(e.anio_adquisicion) || '—'}</dd>
    <dt>Estado actual</dt><dd>${esc(ESTADOS[e.estado])}</dd>
    <dt>Nivel tecnológico / criticidad</dt><dd>${esc(NIVELES[e.nivel_tecnologico]) || '—'} / ${esc(e.criticidad) || '—'}</dd>
    <dt>Propiedad</dt><dd>${esc(PROPIEDAD[e.propiedad]) || '<span class="sutil">Sin dato</span>'}</dd></dl>`;
export const BUSCADOR_EQUIPO = `<div class="buscador">
      <label>Buscar equipo <input id="cb-texto" type="search" placeholder="Folio, serie, inventario, marca, modelo o nombre"></label>
      <button type="button" id="cb-buscar" class="secundario">Buscar</button></div>
      <div id="cb-resultados"></div>`;
// ocupados: ids que no se pueden elegir, con la etiqueta que lo explica.
export function activarBuscador(dlg, unidades, ocupados, etiqueta, alElegir) {
  let encontrados = [];
  const buscar = async () => {
    const texto = $('#cb-texto', dlg).value.trim();
    if (!texto) return;
    const { data } = await intentar(() => api.listarEquipos({ texto }, { desde: 0, hasta: 19 }));
    encontrados = data;
    $('#cb-resultados', dlg).innerHTML = data.length === 0 ? '<p class="sutil">No se encontró ningún equipo activo con ese dato.</p>' :
      `<div class="a-lo-ancho"><table><thead><tr><th>Equipo</th><th>Unidad</th><th></th></tr></thead><tbody>${data.map(e => `<tr data-id="${e.id}">
        <td class="equipo">${esc(equipoTxt(e))}</td><td>${esc(e.unidades?.nombre ?? unidades[e.clues])}</td>
        <td>${ocupados.has(e.id) ? `<span class="etiqueta">${esc(etiqueta)}</span>` : '<button type="button" data-accion="elegir" class="secundario">Elegir</button>'}</td></tr>`).join('')}</tbody></table></div>`;
  };
  $('#cb-buscar', dlg).onclick = buscar;
  $('#cb-texto', dlg).onkeydown = (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); buscar(); } };
  $('#cb-resultados', dlg).onclick = (ev) => {
    if (ev.target.dataset.accion !== 'elegir') return;
    const e = encontrados.find(x => x.id === Number(ev.target.closest('tr').dataset.id));
    $('#cb-resultados', dlg).innerHTML = '';
    alElegir(e);
  };
}

// Comenzar el proceso desde la pestaña Bajas o desde el Inventario (equipo ya elegido).
export async function comenzarProceso(ctx, equipoElegido) {
  const unidades = Object.fromEntries(ctx.directorio.map(u => [u.clues, u.nombre]));
  let elegido = equipoElegido || null;
  const enProceso = new Set((await intentar(() => api.listarBajas())).filter(s => ABIERTAS.includes(s.estado)).map(s => s.equipo_id));
  const pintarElegido = (d) => {
    const caja = $('#cb-elegido', d);
    if (!elegido) { caja.innerHTML = '<p class="sutil">Busque el equipo y elíjalo para ver sus datos.</p>'; return; }
    caja.innerHTML = `<h3>Datos del equipo</h3>${vistaEquipo(elegido, unidades)}
      ${enProceso.has(elegido.id) ? '<p class="error">Este equipo ya tiene un proceso de baja abierto; búsquelo en la lista.</p>' : `
      <p class="sutil">Si algún dato está mal, cancele y pida la corrección (pestaña Inventario, "Solicitar cambio") antes de comenzar.</p>
      <label class="opcion"><input type="checkbox" name="confirmo" required> Revisé los datos y son correctos</label>
      <label>Motivo de la baja <textarea name="motivo" required placeholder="Qué le pasa al equipo y por qué ya no debe seguir en uso"></textarea></label>
      <p class="sutil">El equipo pasará a "En espera de baja" mientras se dictamina.</p>`}`;
  };
  const d = await pedir('Comenzar proceso de baja', `
    ${equipoElegido ? '' : BUSCADOR_EQUIPO}
    <div id="cb-elegido"></div>`, 'Comenzar proceso', (dlg) => {
    pintarElegido(dlg);
    if (equipoElegido) return;
    activarBuscador(dlg, unidades, enProceso, 'Ya en proceso', (e) => { elegido = e; pintarElegido(dlg); });
  });
  if (!d) return null;
  if (!elegido) { avisar('Busque y elija el equipo'); return null; }
  if (enProceso.has(elegido.id)) { avisar('Este equipo ya tiene un proceso de baja abierto'); return null; }
  const folio = await intentar(() => api.solicitarBaja(elegido.id, d.motivo));
  avisar(`Proceso de baja ${folio} iniciado${equipoElegido ? '; sígalo en la pestaña Bajas' : ''}`);
  return folio;
}

export async function montarBajas(raiz, ctx) {
  const { perfil, central } = ctx;
  const unidades = Object.fromEntries(ctx.unidades.map(u => [u.clues, u.nombre]));
  const regional = perfil.nivel === 'oficina_regional';
  const confirmaCancelacion = central || regional;
  raiz.innerHTML = `
    <h2>Equipos en proceso de baja</h2>
    <div class="filtros">
      ${perfil.nivel === 'unidad' ? '' : `<label>Unidad <select id="b-unidad">${opciones(unidades, '', 'Todas')}</select></label>`}
      <label>Estado <select id="b-estado">${opciones({ abiertas: 'En proceso', ...ESTADOS_BAJA, todas: 'Todas' }, 'abiertas')}</select></label>
      <label>Sustitución <select id="b-sustitucion">${opciones({ si: 'En un proyecto', no: 'Sin proyecto' }, '', 'Todas')}</select></label>
      <label>Buscar <input id="b-texto" type="search" placeholder="Folio, equipo, serie o motivo"></label>
      <button type="button" id="b-nueva">Comenzar proceso de baja</button>
      <button type="button" id="b-excel" class="secundario">Descargar Excel</button>
    </div>
    <p class="sutil">El dictamen se crea aquí con el formato B o se sube el que expidió un proveedor. Solo Coordinación autoriza la baja.</p>
    <div class="desplazable"><table id="tabla-bajas"></table></div>`;

  let solicitudes = [], proyectoDe = {}, proyectos = [], peticionDe = {};
  const peticionTxt = (s) => { const n = peticionDe[s.equipo_id]; return n ? `${n.folio} · ${ESTADOS_NECESIDAD[n.estado]}` : ''; };
  const propias = new Set(ctx.unidades.map(u => u.clues));
  const proyectoTxt = (s) => { const p = proyectoDe[s.equipo_id]; return p ? `${p.folio} · ${p.nombre}` : ''; };
  const visibles = () => {
    const u = $('#b-unidad', raiz)?.value, est = $('#b-estado', raiz).value, sus = $('#b-sustitucion', raiz).value;
    const t = $('#b-texto', raiz).value.toLowerCase();
    return solicitudes.filter(s => (!u || s.clues === u)
      && (est === 'todas' || (est === 'abiertas' ? ABIERTAS.includes(s.estado) : s.estado === est))
      && (!sus || (sus === 'si') === !!proyectoDe[s.equipo_id])
      && (!t || [s.folio, s.motivo, equipoTxt(s.equipos)].some(v => String(v ?? '').toLowerCase().includes(t))));
  };
  // Botones por equipo según el paso (la base vuelve a revisar cada acción).
  const botones = (s) => {
    const abierta = ABIERTAS.includes(s.estado), elabora = ['solicitada', 'en_dictamen'].includes(s.estado);
    const b = ['<button data-accion="estado" class="secundario">Ver estado</button>'];
    if (elabora) b.push(`<button data-accion="formato_b" class="secundario">${s.dictamen?.formato === 'B' ? 'Editar dictamen' : 'Crear dictamen (formato B)'}</button>`,
      '<button data-accion="subir" class="secundario">Subir dictamen</button>');
    if (s.estado === 'en_dictamen' && tieneDictamen(s)) b.push('<button data-accion="revision">Enviar a revisión</button>');
    if (s.dictamen?.formato === 'B') b.push('<button data-accion="pdf" class="secundario">PDF del dictamen</button>');
    if (s.archivo_dictamen) b.push('<button data-accion="archivo" class="secundario">Descargar dictamen</button>');
    if (central && s.estado === 'en_revision') b.push('<button data-accion="revisar">Revisar</button>');
    // Quien pide la sustitución es la unidad dueña, su regional o Coordinación (una unidad no ve bajas ajenas).
    if ((abierta || s.estado === 'autorizada') && !peticionDe[s.equipo_id] && propias.has(s.clues)) b.push('<button data-accion="pedir_sustitucion" class="secundario">Pedir sustitución</button>');
    if (abierta && confirmaCancelacion) b.push('<button data-accion="cancelar" class="peligro">Cancelar proceso</button>');
    else if (abierta && !s.cancelacion_pedida_en) b.push('<button data-accion="pedir_cancelacion" class="peligro">Pedir cancelación</button>');
    return b.join(' ');
  };
  const pintar = () => {
    const v = visibles();
    $('#tabla-bajas', raiz).innerHTML = v.length === 0 ? '<tr><td class="sutil">Sin equipos en proceso de baja.</td></tr>' :
      '<thead><tr><th>Folio</th><th>Acciones</th><th>Iniciado</th><th>Unidad</th><th>Equipo</th><th>Motivo</th><th>Estado</th><th>Dictamen</th><th>Petición de sustitución</th><th>Proyecto de sustitución</th><th>Días</th></tr></thead><tbody>' +
      v.map(s => `<tr data-id="${s.id}"><td>${esc(s.folio)}</td><td class="acciones">${botones(s)}</td><td>${esc(fecha(s.solicitada_en))}</td><td>${esc(unidades[s.clues] || s.clues)}</td>
        <td class="equipo">${esc(equipoTxt(s.equipos))}</td><td class="motivo">${esc(s.motivo)}</td>
        <td><span class="etiqueta baja-${esc(s.estado)}">${esc(ESTADOS_BAJA[s.estado])}</span>${s.cancelacion_pedida_en && ABIERTAS.includes(s.estado) ? '<span class="etiqueta baja-cancelada">Cancelación pedida</span>' : ''}</td>
        <td>${esc(tipoDictamen(s)) || '<span class="sutil">—</span>'}</td>
        <td>${esc(peticionTxt(s)) || '<span class="sutil">—</span>'}</td>
        <td>${proyectoDe[s.equipo_id] ? `<span class="etiqueta">${esc(proyectoTxt(s))}</span>` : '<span class="sutil">—</span>'}</td>
        <td>${dias(s)}</td></tr>`).join('') + '</tbody>';
  };
  const cargar = async () => {
    const [sol, enProy, proy, nec] = await intentar(() => Promise.all([api.listarBajas(), api.equiposEnProyectos(), api.listarProyectos(), api.listarNecesidades()]));
    peticionDe = Object.fromEntries(nec.filter(n => n.equipo_id && !['no_aprobada', 'cancelada'].includes(n.estado)).map(n => [n.equipo_id, n]));
    solicitudes = sol; proyectos = proy;
    const porId = Object.fromEntries(proy.map(p => [p.id, p]));
    proyectoDe = Object.fromEntries(enProy.filter(x => porId[x.proyecto_id] && porId[x.proyecto_id].estado !== 'cancelado')
      .map(x => [x.equipo_id, porId[x.proyecto_id]]));
    pintar();
  };

  async function verEstado(s) {
    const pasos = await intentar(() => api.pasosBaja(s.id));
    const urls = await urlsFotos(s.dictamen);
    const proyectosAbiertos = Object.fromEntries(proyectos.filter(p => !['concluido', 'cancelado'].includes(p.estado)).map(p => [p.id, `${p.folio} · ${p.nombre}`]));
    const conProyecto = central && !proyectoDe[s.equipo_id] && Object.keys(proyectosAbiertos).length;
    const d = await pedir(`Estado del proceso ${s.folio}`, `
      <p><strong>${esc(s.folio)}</strong> · <span class="etiqueta baja-${esc(s.estado)}">${esc(ESTADOS_BAJA[s.estado])}</span> · ${dias(s)} días<br>
        ${esc(unidades[s.clues] || s.clues)}<br>${esc(equipoTxt(s.equipos))}</p>
      <p class="motivo">${esc(s.motivo)}<br><span class="sutil">Inició ${esc(s.solicitada_por_nombre)} el ${esc(fechaHora(s.solicitada_en))}</span></p>
      ${s.cancelacion_pedida_en ? `<p class="error">Cancelación pedida por ${esc(s.cancelacion_pedida_por_nombre)} el ${esc(fechaHora(s.cancelacion_pedida_en))}: ${esc(s.cancelacion_motivo)}</p>` : ''}
      <p>Petición de sustitución: ${esc(peticionTxt(s)) || '<span class="sutil">ninguna</span>'}<br>Proyecto de sustitución: ${proyectoDe[s.equipo_id] ? esc(proyectoTxt(s)) : '<span class="sutil">ninguno</span>'}</p>
      <h3>Historial</h3><ul class="notas">${pasos.map(p => `<li><span class="etiqueta baja-${esc(p.estado)}">${esc(ESTADOS_BAJA[p.estado])}</span>
        <span class="sutil">${esc(fechaHora(p.hecho_en))} · ${esc(p.autor_nombre)}</span>${p.nota ? `<br>${esc(p.nota)}` : ''}</li>`).join('')}</ul>
      <h3>Dictamen</h3>
      ${s.archivo_dictamen ? `<p>Archivo de proveedor: <strong>${esc(s.archivo_nombre || 'dictamen')}</strong> (use "Descargar dictamen")</p>` : ''}
      ${s.dictamen && Object.keys(s.dictamen).length ? vistaDictamen(s.dictamen, urls) : s.archivo_dictamen ? '' : '<p class="sutil">Sin dictamen todavía.</p>'}
      ${conProyecto ? `<label>Agregar a proyecto de sustitución <select name="proyecto">${opciones(proyectosAbiertos, '', 'No agregar')}</select></label>` : ''}`,
    conProyecto ? 'Guardar' : 'Cerrar');
    Object.values(urls).forEach(u => URL.revokeObjectURL(u));
    if (d?.proyecto) { await intentar(() => api.agregarEquipoProyecto(Number(d.proyecto), s.equipo_id), 'Equipo agregado al proyecto'); await cargar(); }
  }

  async function formatoB(s) {
    const x = await intentar(() => api.expediente(s.equipo_id));
    const auto = datosAutomaticos(x), previo = s.dictamen?.formato === 'B' ? s.dictamen : {};
    const d = await pedir(`Dictamen de baja ${s.folio} · formato B`,
      formularioB(auto, previo, { nombre: perfil.nivel === 'admin' ? '' : perfil.nombre }), 'Guardar dictamen');
    if (!d) return;
    const fotos = (previo.fotos || []).filter((_, i) => !d['quitar_foto_' + i]);
    for (let i = 0; i < MAX_FOTOS; i++) {
      const f = d['foto_' + i];
      if (!(f instanceof File) || !f.size || fotos.length >= MAX_FOTOS) continue;
      if (f.size > 10 * 1024 * 1024) { avisar(`La foto ${f.name} pasa de 10 MB`); continue; }
      const ruta = await intentar(() => api.subirArchivoBaja(s.id, 'fotos', f));
      fotos.push({ ruta, titulo: d['foto_titulo_' + i], nombre: f.name });
    }
    await intentar(() => api.guardarDictamen(s.id, leerB(d, auto, fotos)), 'Dictamen guardado; revise el PDF y envíelo a revisión');
    await cargar();
  }

  async function subir(s) {
    const d = await pedir(`Subir dictamen · ${s.folio}`, `
      <p class="sutil">Para el dictamen que expidió un proveedor u otra instancia (PDF o imagen, hasta 10 MB).
        ${s.archivo_dictamen ? `Reemplaza a <strong>${esc(s.archivo_nombre)}</strong>.` : ''}</p>
      <label>Archivo <input type="file" name="archivo" accept="application/pdf,image/jpeg,image/png,image/webp" required></label>
      <label>Quién lo expidió <input name="emisor" placeholder="Proveedor o empresa"></label>`, 'Subir dictamen');
    if (!d) return;
    const f = d.archivo;
    if (!(f instanceof File) || !f.size) return avisar('Elija el archivo');
    if (f.size > 10 * 1024 * 1024) return avisar('El archivo pasa de 10 MB');
    const ruta = await intentar(() => api.subirArchivoBaja(s.id, 'dictamen', f));
    const nombre = d.emisor?.trim() ? `${f.name} (${d.emisor.trim()})` : f.name;
    await intentar(() => api.adjuntarDictamen(s.id, ruta, nombre), 'Dictamen subido; ahora envíelo a revisión');
    await cargar();
  }

  async function descargar(s) {
    const blob = await intentar(() => api.archivoBaja(s.archivo_dictamen));
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `${s.folio}_${(s.archivo_nombre || 'dictamen').replace(/\s*\(.*\)$/, '')}`;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  async function accion(nombre, s) {
    if (nombre === 'estado') return verEstado(s);
    if (nombre === 'formato_b') return formatoB(s);
    if (nombre === 'subir') return subir(s);
    if (nombre === 'pdf') return imprimirDictamen(s);
    if (nombre === 'archivo') return descargar(s);
    if (nombre === 'pedir_sustitucion') { if (await pedirEquipo(ctx, { tipo: 'sustitucion', equipo: { ...s.equipos, id: s.equipo_id, clues: s.clues }, motivo: s.motivo })) await cargar(); return; }
    let d;
    if (nombre === 'revision') {
      d = await pedir(`Enviar a revisión · ${s.folio}`, `<p>Se enviará a Coordinación el dictamen (${esc(tipoDictamen(s))}). Mientras está en revisión ya no se modifica.</p>
        <label>Nota <textarea name="nota" placeholder="Opcional"></textarea></label>`, 'Enviar a revisión');
      if (d) await intentar(() => api.avanzarBaja(s.id, 'en_revision', d.nota), 'Dictamen enviado a revisión');
    } else if (nombre === 'revisar') {
      const urls = await urlsFotos(s.dictamen);
      d = await pedir(`Revisar dictamen · ${s.folio}`, `<p>${esc(unidades[s.clues] || s.clues)} · ${esc(equipoTxt(s.equipos))}</p>
        ${s.archivo_dictamen ? `<p>Archivo de proveedor: <strong>${esc(s.archivo_nombre)}</strong> (use "Descargar dictamen" para verlo)</p>` : ''}
        ${s.dictamen && Object.keys(s.dictamen).length ? vistaDictamen(s.dictamen, urls) : ''}
        <label>Acción <select name="accion">${opciones({ autorizada: 'Autorizar la baja (el equipo se elimina del inventario)',
          no_procede: 'No procede (el equipo regresa a su estado anterior)', en_dictamen: 'Regresar a dictamen' }, 'autorizada')}</select></label>
        <label>Nota <textarea name="nota" placeholder="Obligatoria al regresar o rechazar"></textarea></label>`, 'Guardar');
      Object.values(urls).forEach(u => URL.revokeObjectURL(u));
      if (d) await intentar(() => api.avanzarBaja(s.id, d.accion, d.nota), 'Proceso actualizado');
    } else if (nombre === 'pedir_cancelacion') {
      d = await pedir(`Pedir cancelación · ${s.folio}`, `<p class="sutil">Su oficina regional o Coordinación confirmará la cancelación; mientras, el proceso sigue abierto.</p>
        <label>Por qué pide la cancelación <textarea name="motivo" required></textarea></label>`, 'Pedir cancelación');
      if (d) await intentar(() => api.pedirCancelacionBaja(s.id, d.motivo), 'Cancelación pedida');
    } else if (nombre === 'cancelar') {
      d = await pedir(`Cancelar proceso · ${s.folio}`, `
        ${s.cancelacion_pedida_en ? `<p>La pidió ${esc(s.cancelacion_pedida_por_nombre)}: ${esc(s.cancelacion_motivo)}</p>` : ''}
        <p class="sutil">El equipo regresa a su estado anterior (${esc(ESTADOS[s.estado_equipo_anterior] || '')}).</p>
        <label>Nota <textarea name="nota" required></textarea></label>`, 'Cancelar proceso');
      if (d) await intentar(() => api.avanzarBaja(s.id, 'cancelada', d.nota), 'Proceso cancelado');
    }
    if (d) await cargar();
  }

  $('#b-nueva', raiz).onclick = async () => { if (await comenzarProceso(ctx)) await cargar(); };
  $('#tabla-bajas', raiz).onclick = (ev) => {
    const n = ev.target.dataset.accion; if (!n) return;
    accion(n, solicitudes.find(s => s.id === Number(ev.target.closest('tr').dataset.id)));
  };
  raiz.querySelectorAll('.filtros select, .filtros input').forEach(el => { el.oninput = pintar; });
  $('#b-excel', raiz).onclick = () => api.descargarExcel(visibles().map(s => ({
    Folio: s.folio, Iniciado: fechaHora(s.solicitada_en), CLUES: s.clues, Unidad: unidades[s.clues], 'Folio equipo': s.equipos?.folio,
    Equipo: s.equipos?.nombre_original, Marca: s.equipos?.marca, Modelo: s.equipos?.modelo, Serie: s.equipos?.serie,
    Inventario: s.equipos?.num_inventario, Motivo: s.motivo, Estado: ESTADOS_BAJA[s.estado], Dictamen: tipoDictamen(s),
    Causas: (s.dictamen?.causas || []).map(c => CAUSAS_BAJA[c] || c).join(', '), Diagnóstico: s.dictamen?.diagnostico || '',
    Resultado: RESULTADOS[s.dictamen?.resultado] || '', Prioridad: s.dictamen?.prioridad || '', 'Petición de sustitución': peticionTxt(s), 'Proyecto de sustitución': proyectoTxt(s),
    'Inició': s.solicitada_por_nombre, 'Cancelación pedida': s.cancelacion_pedida_en ? s.cancelacion_motivo : '',
    Cerrada: fechaHora(s.cerrada_en), Días: dias(s) })),
    `bajas_${hoy()}.xlsx`, 'Bajas');
  await cargar();
}
