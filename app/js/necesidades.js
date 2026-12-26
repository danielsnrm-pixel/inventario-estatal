import * as api from './api.js';
import { ESTADOS_BAJA, BUSCADOR_EQUIPO, activarBuscador, vistaEquipo, comenzarProceso } from './bajas.js';
import { ESTADOS_PROYECTO } from './proyectos.js';
import { abrirExpediente } from './expediente.js';
import { $, esc, opciones, pedir, intentar, avisar, hoy } from './ui.js';

// Pestaña Necesidades (v1.14.0): la unidad pide equipo y todos siguen la petición.
//   Peticiones: sustitución de un equipo, ampliación de un servicio o nueva tecnología.
//   Seguimiento de sustituciones: cada equipo con su petición, su dictamen de baja y su proyecto.
// Propuesta de flujo: la unidad pide, su oficina regional revisa y Coordinación decide (la base lo vuelve a revisar).
export const TIPOS_NECESIDAD = { sustitucion: 'Sustitución', ampliacion: 'Ampliación', nueva_tecnologia: 'Nueva tecnología' };
export const ESTADOS_NECESIDAD = {
  enviada: 'Por revisar en la región', revisada: 'Por decidir en Coordinación', devuelta: 'Por corregir en la unidad',
  aprobada: 'Aprobada', no_aprobada: 'No aprobada', cancelada: 'Cancelada',
};
const FINALIDADES = { ampliar_cartera: 'Ampliar la cartera de servicios', actualizacion: 'Actualizar la tecnología' };
const CERRADAS = ['no_aprobada', 'cancelada'];
const BAJA_ABIERTA = ['solicitada', 'en_dictamen', 'en_revision'];
const fecha = (v) => v ? new Date(v).toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: 'numeric' }) : '';
const fechaHora = (v) => v ? new Date(v).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' }) : '';
const equipoTxt = (e) => e ? [`${e.folio} · ${e.nombre_original}`, [e.marca, e.modelo].filter(Boolean).join(' '), e.serie && `S/N ${e.serie}`].filter(Boolean).join(' · ') : '';
const normal = (v) => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const nada = (t = '—') => `<span class="sutil">${t}</span>`;
const etiquetaNecesidad = (e) => `<span class="etiqueta necesidad-${esc(e)}">${esc(ESTADOS_NECESIDAD[e])}</span>`;

// ---- Pedir equipo (desde Necesidades, el menú Más del Inventario o la pestaña Bajas) ----

// Campo de equipo con sugerencias del catálogo CNIS. Se puede escribir uno que no esté en el catálogo.
const campoEquipo = (texto, n = {}) => `
  <label>${texto} <input name="equipo_requerido" required maxlength="300" autocomplete="off" value="${esc(n.equipo_requerido ?? '')}" placeholder="Escriba el nombre y elija del catálogo"></label>
  <input type="hidden" name="cnis_clave" value="${esc(n.cnis_clave ?? '')}">
  <div id="ne-sugerencias" class="sugerencias"></div><p id="ne-clave" class="sutil"></p>`;
async function activarSugerencias(dlg) {
  const entrada = $('[name="equipo_requerido"]', dlg), clave = $('[name="cnis_clave"]', dlg), caja = $('#ne-sugerencias', dlg);
  const mostrarClave = () => {
    $('#ne-clave', dlg).textContent = clave.value ? `Clave CNIS ${clave.value}` : entrada.value.trim() ? 'Sin clave CNIS: elija una sugerencia si el equipo está en el catálogo.' : '';
  };
  mostrarClave();
  const catalogo = (await intentar(() => api.listarCnis())).map(c => ({ ...c, texto: normal(`${c.clave} ${c.nombre}`) }));
  entrada.oninput = () => {
    clave.value = '';
    const palabras = normal(entrada.value).split(/\s+/).filter(Boolean);
    const v = palabras.join('').length < 3 ? [] : catalogo.filter(c => palabras.every(p => c.texto.includes(p))).slice(0, 8);
    caja.innerHTML = v.map(c => `<button type="button" class="secundario" data-clave="${esc(c.clave)}">${esc(c.nombre)} <span class="sutil">${esc(c.clave)}</span></button>`).join('');
    mostrarClave();
  };
  caja.onclick = (ev) => {
    const c = catalogo.find(x => x.clave === ev.target.closest('button')?.dataset.clave); if (!c) return;
    entrada.value = c.nombre.slice(0, 300); clave.value = c.clave; caja.innerHTML = ''; mostrarClave();
  };
}
const areasDe = (ctx) => Object.fromEntries(ctx.areas.map(a => [a.id, a.nombre]));
const AYUDA_JUSTIFICACION = {
  sustitucion: 'Qué le pasa al equipo y por qué hay que sustituirlo',
  ampliacion: 'Por qué no alcanza lo que hay: demanda, camas o consultorios nuevos, tiempos de espera',
  nueva_tecnologia: 'Qué estudio o servicio se podrá ofrecer y a dónde se refiere hoy a los pacientes',
};
const campoJustificacion = (tipo, valor = '') =>
  `<label>Justificación <textarea name="justificacion" required placeholder="${esc(AYUDA_JUSTIFICACION[tipo])}">${esc(valor)}</textarea></label>`;
const camposServicio = (ctx, tipo, n = {}) => `
  <label>Servicio <select name="area_id" required>${opciones(areasDe(ctx), n.area_id, 'Elegir…')}</select></label>
  ${tipo === 'nueva_tecnologia' ? `<label>Para qué <select name="finalidad" required>${opciones(FINALIDADES, n.finalidad, 'Elegir…')}</select></label>` : ''}
  ${campoEquipo('Equipo que necesita', n)}
  <label>Cantidad <input name="cantidad" type="number" min="1" max="999" step="1" required value="${esc(n.cantidad ?? 1)}"></label>`;

// Regresa el folio de la petición, o null si no se envió.
export async function pedirEquipo(ctx, { tipo, equipo, motivo } = {}) {
  if (!tipo) {
    const d = await pedir('Pedir equipo', `<fieldset><legend>¿Qué necesita la unidad?</legend>
      <label class="opcion"><input type="radio" name="tipo" value="sustitucion" required> <span><strong>Sustituir un equipo</strong><br><span class="sutil">Reemplaza uno del inventario. Se inicia su dictamen de baja.</span></span></label>
      <label class="opcion"><input type="radio" name="tipo" value="ampliacion"> <span><strong>Ampliar un servicio</strong><br><span class="sutil">Más equipos de los que el servicio ya usa.</span></span></label>
      <label class="opcion"><input type="radio" name="tipo" value="nueva_tecnologia"> <span><strong>Nueva tecnología</strong><br><span class="sutil">Para ofrecer un servicio que hoy no hay o actualizar la tecnología.</span></span></label></fieldset>`, 'Continuar');
    if (!d) return null;
    tipo = d.tipo;
  }
  const directorio = Object.fromEntries(ctx.directorio.map(u => [u.clues, u.nombre]));
  if (tipo === 'sustitucion') return pedirSustitucion(ctx, directorio, equipo, motivo);
  const unidades = Object.fromEntries(ctx.unidades.map(u => [u.clues, u.nombre]));
  const d = await pedir(tipo === 'ampliacion' ? 'Pedir equipo para ampliar un servicio' : 'Pedir equipo de nueva tecnología', `<div id="ne-forma"></div>
    ${ctx.perfil.nivel === 'unidad' ? '' : `<label>Unidad <select name="clues" required>${opciones(unidades, '', 'Elegir…')}</select></label>`}
    ${camposServicio(ctx, tipo)}${campoJustificacion(tipo)}`, 'Enviar petición', activarSugerencias);
  if (!d) return null;
  return enviar(ctx, { ...d, tipo, clues: d.clues || ctx.perfil.clues });
}

async function pedirSustitucion(ctx, unidades, equipo, motivo) {
  const [necesidades, bajas] = await intentar(() => Promise.all([api.listarNecesidades(), api.listarBajas()]));
  const pedidos = new Set(necesidades.filter(n => n.equipo_id && !CERRADAS.includes(n.estado)).map(n => n.equipo_id));
  const bajaDe = Object.fromEntries(bajas.filter(b => BAJA_ABIERTA.includes(b.estado) || b.estado === 'autorizada').map(b => [b.equipo_id, b]));
  if (equipo && pedidos.has(equipo.id)) { avisar('Este equipo ya tiene una petición de sustitución; sígala en la pestaña Necesidades'); return null; }
  let elegido = equipo || null;
  const pintar = (dlg) => {
    const caja = $('#cb-elegido', dlg);
    if (!elegido) { caja.innerHTML = '<p class="sutil">Busque el equipo que se va a sustituir y elíjalo.</p>'; return; }
    const b = bajaDe[elegido.id];
    // Desde Bajas llega solo lo básico del equipo; desde el Inventario o el buscador, la ficha completa.
    caja.innerHTML = `<h3>Equipo que se sustituye</h3>${elegido.estado ? vistaEquipo(elegido, unidades) : `<p>${esc(equipoTxt(elegido))}<br>${esc(unidades[elegido.clues])}</p>`}
      <p class="nota-dictamen">${b ? `Su dictamen de baja ya está en marcha: <strong>${esc(b.folio)}</strong> (${esc(ESTADOS_BAJA[b.estado])}). Se enlaza a esta petición.`
        : 'Al enviar la petición se inicia el dictamen de baja y el equipo pasa a "En espera de baja". El dictamen se llena en la pestaña Bajas.'}</p>
      ${campoEquipo('Equipo que lo sustituye', { equipo_requerido: elegido.cat_cnis?.nombre || elegido.nombre_original, cnis_clave: elegido.cnis_clave })}
      ${campoJustificacion('sustitucion', motivo)}`;
    activarSugerencias(dlg);
  };
  const d = await pedir('Pedir la sustitución de un equipo', `${equipo ? '' : BUSCADOR_EQUIPO}<div id="cb-elegido"></div>`, 'Enviar petición', (dlg) => {
    pintar(dlg);
    if (!equipo) activarBuscador(dlg, unidades, pedidos, 'Ya pedido', (e) => { elegido = e; pintar(dlg); });
  });
  if (!d) return null;
  if (!elegido) { avisar('Busque y elija el equipo'); return null; }
  return enviar(ctx, { tipo: 'sustitucion', equipo_id: elegido.id, equipo_requerido: d.equipo_requerido, cnis_clave: d.cnis_clave, justificacion: d.justificacion });
}

async function enviar(ctx, datos) {
  const folio = await intentar(() => api.pedirEquipo(datos));
  avisar(`Petición ${folio} enviada; ${ctx.perfil.nivel === 'unidad' ? 'la revisará su oficina regional' : 'queda por decidir en Coordinación'}`);
  return folio;
}

// ---- Pestaña ----
export async function montarNecesidades(raiz, ctx) {
  raiz.innerHTML = `<nav id="sub-necesidades" class="subnav">
      <button data-sub="peticiones" class="activa">Peticiones</button><button data-sub="seguimiento">Seguimiento de sustituciones</button>
    </nav><div id="ne-vista"></div>`;
  const abrir = (sub) => {
    raiz.querySelectorAll('#sub-necesidades button').forEach(b => b.classList.toggle('activa', b.dataset.sub === sub));
    return (sub === 'peticiones' ? montarPeticiones : montarSeguimiento)($('#ne-vista', raiz), ctx);
  };
  $('#sub-necesidades', raiz).onclick = (e) => { if (e.target.dataset.sub) abrir(e.target.dataset.sub); };
  await abrir('peticiones');
}

async function montarPeticiones(raiz, ctx) {
  const { perfil, central } = ctx;
  const regional = perfil.nivel === 'oficina_regional';
  const unidades = Object.fromEntries(ctx.unidades.map(u => [u.clues, u.nombre]));
  raiz.innerHTML = `
    <div class="filtros">
      ${perfil.nivel === 'unidad' ? '' : `<label>Unidad <select id="n-unidad">${opciones(unidades, '', 'Todas')}</select></label>`}
      <label>Tipo <select id="n-tipo">${opciones(TIPOS_NECESIDAD, '', 'Todos')}</select></label>
      <label>Estado <select id="n-estado">${opciones({ vigentes: 'Vigentes', ...ESTADOS_NECESIDAD, todas: 'Todas' }, 'vigentes')}</select></label>
      <label>Buscar <input id="n-texto" type="search" placeholder="Folio, equipo o justificación"></label>
      <button type="button" id="n-nueva">Pedir equipo</button>
      <button type="button" id="n-excel" class="secundario">Descargar Excel</button>
    </div>
    <p id="n-resumen" class="sutil"></p>
    <div class="desplazable"><table id="tabla-necesidades"></table></div>`;

  let necesidades = [], seguimiento = {}, proyectos = {};
  const proyectoDe = (n) => n.tipo === 'sustitucion'
    ? (seguimiento[n.equipo_id]?.proyecto_id ? proyectos[seguimiento[n.equipo_id].proyecto_id] : null) : proyectos[n.proyecto_id];
  const bajaDe = (n) => n.tipo === 'sustitucion' && !CERRADAS.includes(n.estado) && seguimiento[n.equipo_id]?.baja_folio ? seguimiento[n.equipo_id] : null;
  const visibles = () => {
    const u = $('#n-unidad', raiz)?.value, tipo = $('#n-tipo', raiz).value, est = $('#n-estado', raiz).value, t = normal($('#n-texto', raiz).value);
    return necesidades.filter(n => (!u || n.clues === u) && (!tipo || n.tipo === tipo)
      && (est === 'todas' || (est === 'vigentes' ? !CERRADAS.includes(n.estado) : n.estado === est))
      && (!t || [n.folio, n.equipo_requerido, n.cnis_clave, n.justificacion, equipoTxt(n.equipos)].some(v => normal(v).includes(t))));
  };
  // Botones según el paso y el nivel (la base vuelve a revisar cada acción).
  const botones = (n) => {
    const b = ['<button data-accion="ver" class="secundario">Ver</button>'];
    if ((central && ['enviada', 'revisada'].includes(n.estado)) || (regional && n.estado === 'enviada')) b.push('<button data-accion="revisar">Revisar</button>');
    if (n.estado === 'devuelta') b.push('<button data-accion="corregir">Corregir</button>');
    if (central && n.estado === 'aprobada') b.push(`<button data-accion="proyecto"${proyectoDe(n) ? ' class="secundario">Cambiar proyecto' : '>Agregar a proyecto'}</button>`);
    if (!CERRADAS.includes(n.estado) && (central || n.estado !== 'aprobada')) b.push('<button data-accion="cancelar" class="peligro">Cancelar</button>');
    return b.join(' ');
  };
  const pintar = () => {
    const v = visibles(), cuenta = (e) => necesidades.filter(n => n.estado === e).length;
    $('#n-resumen', raiz).textContent = ['enviada', 'revisada', 'devuelta'].map(e => `${ESTADOS_NECESIDAD[e]}: ${cuenta(e)}`).join(' · ')
      + ` · Aprobadas sin proyecto: ${necesidades.filter(n => n.estado === 'aprobada' && !proyectoDe(n)).length}`;
    $('#tabla-necesidades', raiz).innerHTML = v.length === 0 ? '<tr><td class="sutil">Sin peticiones de equipo.</td></tr>' :
      '<thead><tr><th>Folio</th><th>Acciones</th><th>Tipo</th><th>Unidad y servicio</th><th>Equipo que pide</th><th class="num">Cantidad</th><th>Estado</th><th>Dictamen</th><th>Proyecto</th><th>Enviada</th></tr></thead><tbody>' +
      v.map(n => { const b = bajaDe(n), p = proyectoDe(n); return `<tr data-id="${n.id}"><td>${esc(n.folio)}</td><td><div class="acciones">${botones(n)}</div></td><td>${esc(TIPOS_NECESIDAD[n.tipo])}</td>
        <td class="equipo">${esc(unidades[n.clues] || n.clues)}<br><span class="sutil">${esc(n.areas?.nombre)}</span></td>
        <td class="equipo">${esc(n.equipo_requerido)}${n.equipos ? `<br><span class="sutil">Sustituye a ${esc(equipoTxt(n.equipos))}</span>` : ''}</td>
        <td class="num">${n.cantidad}</td><td>${etiquetaNecesidad(n.estado)}</td>
        <td>${b ? `${esc(b.baja_folio)}<br><span class="etiqueta baja-${esc(b.baja_estado)}">${esc(ESTADOS_BAJA[b.baja_estado])}</span>` : nada(n.tipo === 'sustitucion' ? '—' : 'No aplica')}</td>
        <td class="equipo">${p ? `${esc(p.folio)} · ${esc(p.nombre)}` : nada()}</td><td>${esc(fecha(n.solicitada_en))}</td></tr>`; }).join('') + '</tbody>';
  };
  const cargar = async () => {
    const [nec, seg, proy] = await intentar(() => Promise.all([api.listarNecesidades(), api.seguimientoSustitucion(), api.listarProyectos()]));
    necesidades = nec;
    seguimiento = Object.fromEntries(seg.map(r => [r.equipo_id, r]));
    proyectos = Object.fromEntries(proy.map(p => [p.id, p]));
    pintar();
  };

  const detalle = (n) => { const b = bajaDe(n), p = proyectoDe(n); return `<dl class="datos">
      <dt>Tipo</dt><dd>${esc(TIPOS_NECESIDAD[n.tipo])}${n.finalidad ? ` · ${esc(FINALIDADES[n.finalidad])}` : ''}</dd>
      <dt>Unidad</dt><dd>${esc(unidades[n.clues] || n.clues)} (${esc(n.clues)})</dd>
      <dt>Servicio</dt><dd>${esc(n.areas?.nombre) || nada('Sin área')}</dd>
      ${n.equipos ? `<dt>Equipo que se sustituye</dt><dd>${esc(equipoTxt(n.equipos))}</dd>` : ''}
      <dt>Equipo que pide</dt><dd>${esc(n.equipo_requerido)}${n.cnis_clave ? ` <span class="sutil">CNIS ${esc(n.cnis_clave)}</span>` : ''}</dd>
      <dt>Cantidad</dt><dd>${n.cantidad}</dd>
      <dt>Justificación</dt><dd>${esc(n.justificacion)}</dd>
      ${n.tipo === 'sustitucion' ? `<dt>Dictamen de baja</dt><dd>${b ? `${esc(b.baja_folio)} · ${esc(ESTADOS_BAJA[b.baja_estado])}` : nada('Ninguno')}</dd>` : ''}
      <dt>Proyecto</dt><dd>${p ? `${esc(p.folio)} · ${esc(p.nombre)} (${esc(ESTADOS_PROYECTO[p.estado])})` : nada('Ninguno')}</dd>
      <dt>La pidió</dt><dd>${esc(n.solicitada_por_nombre)}, ${esc(fechaHora(n.solicitada_en))}</dd></dl>`; };

  const acciones = {
    async ver(n) {
      const pasos = await intentar(() => api.pasosNecesidad(n.id));
      await pedir(`Petición ${n.folio}`, `<div id="ne-forma"></div><p>${etiquetaNecesidad(n.estado)}</p>${detalle(n)}
        <h3>Historial</h3><ul class="notas">${pasos.map(p => `<li>${etiquetaNecesidad(p.estado)}
          <span class="sutil">${esc(fechaHora(p.hecho_en))} · ${esc(p.autor_nombre)}</span>${p.nota ? `<br>${esc(p.nota)}` : ''}</li>`).join('')}</ul>`, 'Cerrar');
    },
    async revisar(n) {
      const b = bajaDe(n);
      const pasos = central ? { aprobada: 'Aprobar', no_aprobada: 'No aprobar', devuelta: 'Regresar a la unidad para corrección' }
        : { revisada: 'Dar visto bueno y enviar a Coordinación', devuelta: 'Regresar a la unidad para corrección' };
      const d = await pedir(`Revisar petición ${n.folio}`, `<div id="ne-forma"></div>${detalle(n)}
        ${central && n.estado === 'enviada' ? '<p class="nota-dictamen">La oficina regional todavía no revisa esta petición.</p>' : ''}
        ${central && b?.baja_estado === 'no_procede' ? '<p class="error">El dictamen de este equipo dice que la baja no procede.</p>' : ''}
        ${central && n.tipo === 'sustitucion' ? '<p class="sutil">Aprobar la petición no autoriza la baja: el dictamen se revisa en la pestaña Bajas.</p>' : ''}
        <label>Resultado <select name="estado" required>${opciones(pasos, '', 'Elegir…')}</select></label>
        <label>Nota <textarea name="nota" placeholder="Obligatoria al regresar${central ? ' o no aprobar' : ''}"></textarea></label>`, 'Guardar', (dlg) => {
        $('[name="estado"]', dlg).onchange = (ev) => { $('[name="nota"]', dlg).required = ['no_aprobada', 'devuelta'].includes(ev.target.value); };
      });
      if (!d) return false;
      await intentar(() => api.avanzarNecesidad(n.id, d.estado, d.nota), 'Petición actualizada');
      return true;
    },
    async corregir(n) {
      const pasos = await intentar(() => api.pasosNecesidad(n.id));
      const nota = pasos.filter(p => p.estado === 'devuelta').pop()?.nota;
      const d = await pedir(`Corregir petición ${n.folio}`, `<div id="ne-forma"></div>${nota ? `<p class="nota-dictamen">Se regresó por: ${esc(nota)}</p>` : ''}
        ${n.tipo === 'sustitucion' ? `<p>Sustituye a ${esc(equipoTxt(n.equipos))}</p>${campoEquipo('Equipo que lo sustituye', n)}` : camposServicio(ctx, n.tipo, n)}
        ${campoJustificacion(n.tipo, n.justificacion)}`, 'Enviar de nuevo', activarSugerencias);
      if (!d) return false;
      await intentar(() => api.corregirNecesidad(n.id, d), 'Petición corregida y enviada');
      return true;
    },
    async proyecto(n) {
      const actual = proyectoDe(n);
      const abiertos = Object.fromEntries(Object.values(proyectos).filter(p => !['concluido', 'cancelado'].includes(p.estado) || p.id === actual?.id).map(p => [p.id, `${p.folio} · ${p.nombre}`]));
      if (!Object.keys(abiertos).length) { avisar('No hay proyectos abiertos; cree uno en la pestaña Proyectos'); return false; }
      const d = await pedir(`Proyecto de la petición ${n.folio}`, `<p>${esc(n.equipo_requerido)} · ${esc(unidades[n.clues] || n.clues)}</p>
        <label>Proyecto <select name="proyecto">${opciones(abiertos, actual?.id, 'Ninguno')}</select></label>`);
      if (!d || String(actual?.id ?? '') === d.proyecto) return false;
      // Un equipo está en un solo proyecto vigente: al cambiarlo, primero sale del anterior.
      if (actual && d.proyecto && n.tipo === 'sustitucion') await intentar(() => api.proyectoDeNecesidad(n.id, null));
      await intentar(() => api.proyectoDeNecesidad(n.id, Number(d.proyecto) || null), d.proyecto ? 'Petición agregada al proyecto' : 'Petición fuera del proyecto');
      return true;
    },
    async cancelar(n) {
      const d = await pedir(`Cancelar petición ${n.folio}`, `
        ${bajaDe(n) ? `<p class="sutil">El dictamen de baja ${esc(bajaDe(n).baja_folio)} sigue su curso. Si tampoco procede, cancélelo en la pestaña Bajas.</p>` : ''}
        <label>Por qué se cancela <textarea name="nota" required></textarea></label>`, 'Cancelar petición');
      if (!d) return false;
      await intentar(() => api.avanzarNecesidad(n.id, 'cancelada', d.nota), 'Petición cancelada');
      return true;
    },
  };
  $('#n-nueva', raiz).onclick = async () => { if (await pedirEquipo(ctx)) await cargar(); };
  $('#tabla-necesidades', raiz).onclick = async (ev) => {
    const a = ev.target.dataset.accion; if (!a) return;
    try { if (await acciones[a](necesidades.find(n => n.id === Number(ev.target.closest('tr').dataset.id)))) await cargar(); }
    catch { await cargar(); } // otra persona pudo moverla antes: se vuelve a leer
  };
  raiz.querySelectorAll('.filtros select, .filtros input').forEach(el => { el.oninput = pintar; });
  $('#n-excel', raiz).onclick = () => {
    const v = visibles();
    if (!v.length) return avisar('No hay peticiones que descargar');
    api.descargarExcel(v.map(n => { const b = bajaDe(n), p = proyectoDe(n); return {
      Folio: n.folio, Tipo: TIPOS_NECESIDAD[n.tipo], Finalidad: FINALIDADES[n.finalidad] ?? '', CLUES: n.clues, Unidad: unidades[n.clues], Servicio: n.areas?.nombre ?? '',
      'Equipo que pide': n.equipo_requerido, 'Clave CNIS': n.cnis_clave ?? '', Cantidad: n.cantidad, 'Folio del equipo que se sustituye': n.equipos?.folio ?? '',
      'Equipo que se sustituye': n.equipos?.nombre_original ?? '', Marca: n.equipos?.marca ?? '', Modelo: n.equipos?.modelo ?? '', Serie: n.equipos?.serie ?? '',
      Justificación: n.justificacion, Estado: ESTADOS_NECESIDAD[n.estado], Dictamen: b?.baja_folio ?? '', 'Estado del dictamen': ESTADOS_BAJA[b?.baja_estado] ?? '',
      Proyecto: p ? `${p.folio} · ${p.nombre}` : '', 'La pidió': n.solicitada_por_nombre, Enviada: fechaHora(n.solicitada_en) }; }),
    `necesidades_equipo_${hoy()}.xlsx`, 'Necesidades');
  };
  await cargar();
}

// ---- Seguimiento de sustituciones ----
// Lo que le falta a un equipo para quedar sustituido, en orden: { parte: texto }.
export function faltantes(r) {
  const f = {};
  if (!r.necesidad_folio) f.peticion = 'La unidad no ha enviado la petición';
  else if (r.necesidad_estado !== 'aprobada') f.peticion = { enviada: 'La oficina regional revisa la petición', revisada: 'Coordinación decide la petición', devuelta: 'La unidad corrige la petición' }[r.necesidad_estado];
  if (r.baja_estado === 'no_procede') f.dictamen = 'El dictamen dice que la baja no procede';
  else if (r.baja_estado === 'en_revision') f.dictamen = 'Coordinación revisa el dictamen';
  else if (BAJA_ABIERTA.includes(r.baja_estado)) f.dictamen = 'Terminar el dictamen y enviarlo a revisión';
  else if (r.baja_estado !== 'autorizada') f.dictamen = 'Comenzar el dictamen de baja';
  if (!r.proyecto_folio) f.proyecto = 'Agregarlo a un proyecto';
  return f;
}

async function montarSeguimiento(raiz, ctx) {
  const unidades = Object.fromEntries(ctx.unidades.map(u => [u.clues, u.nombre]));
  raiz.innerHTML = `
    <div class="filtros">
      ${ctx.perfil.nivel === 'unidad' ? '' : `<label>Unidad <select id="s-unidad">${opciones(unidades, '', 'Todas')}</select></label>`}
      <label>Falta <select id="s-falta">${opciones({ peticion: 'La petición', dictamen: 'El dictamen', proyecto: 'El proyecto', nada: 'Nada: tiene las tres partes' }, '', 'Mostrar todos')}</select></label>
      <label>Buscar <input id="s-texto" type="search" placeholder="Equipo, serie o folio"></label>
      <button type="button" id="s-excel" class="secundario">Descargar Excel</button>
    </div>
    <p id="s-resumen" class="sutil"></p>
    <div class="desplazable"><table id="tabla-seguimiento"></table></div>`;
  let filas = [];
  const visibles = () => {
    const u = $('#s-unidad', raiz)?.value, falta = $('#s-falta', raiz).value, t = normal($('#s-texto', raiz).value);
    return filas.filter(r => (!u || r.clues === u) && (!falta || (falta === 'nada' ? !Object.keys(r.falta).length : r.falta[falta]))
      && (!t || [equipoTxt(r), r.necesidad_folio, r.baja_folio, r.proyecto_folio, r.proyecto_nombre].some(v => normal(v).includes(t))));
  };
  const situacion = (r) => Object.values(r.falta).length ? Object.values(r.falta) : [r.proyecto_estado === 'concluido' ? 'Sustitución concluida' : `Sigue el proyecto (${ESTADOS_PROYECTO[r.proyecto_estado].toLowerCase()})`];
  const paso = (folio, etiqueta, clase, vacio) => folio ? `${esc(folio)}<br><span class="etiqueta ${esc(clase)}">${esc(etiqueta)}</span>` : nada(vacio);
  const pintar = () => {
    const v = visibles(), completos = filas.filter(r => !Object.keys(r.falta).length).length;
    $('#s-resumen', raiz).textContent = `${filas.length} equipo(s) a sustituir; ${completos} con petición aprobada, baja autorizada y proyecto.`;
    $('#tabla-seguimiento', raiz).innerHTML = v.length === 0 ? '<tr><td class="sutil">Sin equipos a sustituir.</td></tr>' :
      '<thead><tr><th>Equipo a sustituir</th><th>Unidad</th><th>1. Petición</th><th>2. Dictamen de baja</th><th>3. Proyecto</th><th>Qué falta</th><th></th></tr></thead><tbody>' +
      v.map(r => `<tr data-id="${r.equipo_id}"><td class="equipo">${esc(equipoTxt(r))}</td><td class="equipo">${esc(unidades[r.clues] || r.clues)}</td>
        <td>${paso(r.necesidad_folio, ESTADOS_NECESIDAD[r.necesidad_estado], `necesidad-${r.necesidad_estado}`, 'Sin petición')}</td>
        <td>${paso(r.baja_folio, ESTADOS_BAJA[r.baja_estado], `baja-${r.baja_estado}`, 'Sin dictamen')}</td>
        <td class="equipo">${paso(r.proyecto_folio && `${r.proyecto_folio} · ${r.proyecto_nombre}`, ESTADOS_PROYECTO[r.proyecto_estado], `proyecto-${r.proyecto_estado}`, 'Sin proyecto')}</td>
        <td class="motivo">${situacion(r).map(esc).join('<br>')}</td>
        <td><div class="acciones"><button data-accion="expediente" class="secundario">Expediente</button>
          ${!r.necesidad_folio && unidades[r.clues] && (r.estado_registro === 'activo' || r.baja_estado === 'autorizada') ? '<button data-accion="pedir">Pedir sustitución</button>' : ''}
          ${r.necesidad_folio && r.falta.dictamen && (!r.baja_folio || ['cancelada', 'no_procede'].includes(r.baja_estado)) && r.estado_registro === 'activo' ? '<button data-accion="dictamen">Comenzar dictamen</button>' : ''}</div></td></tr>`).join('') + '</tbody>';
  };
  const cargar = async () => { filas = (await intentar(() => api.seguimientoSustitucion())).map(r => ({ ...r, falta: faltantes(r) })); pintar(); };
  $('#tabla-seguimiento', raiz).onclick = async (ev) => {
    const a = ev.target.dataset.accion; if (!a) return;
    const r = filas.find(x => x.equipo_id === Number(ev.target.closest('tr').dataset.id));
    if (a === 'expediente') return abrirExpediente(ctx, r.equipo_id);
    const equipo = { id: r.equipo_id, folio: r.folio, clues: r.clues, nombre_original: r.nombre_original, marca: r.marca, modelo: r.modelo, serie: r.serie };
    if (a === 'pedir') { if (await pedirEquipo(ctx, { tipo: 'sustitucion', equipo })) await cargar(); return; }
    const { data } = await intentar(() => api.listarEquipos({ texto: r.folio }, { desde: 0, hasta: 0 }));
    if (data[0] && await comenzarProceso(ctx, data[0])) await cargar();
  };
  raiz.querySelectorAll('.filtros select, .filtros input').forEach(el => { el.oninput = pintar; });
  $('#s-excel', raiz).onclick = () => {
    const v = visibles();
    if (!v.length) return avisar('No hay equipos que descargar');
    api.descargarExcel(v.map(r => ({ Folio: r.folio, Equipo: r.nombre_original, Marca: r.marca, Modelo: r.modelo, Serie: r.serie, Inventario: r.num_inventario, CLUES: r.clues,
      Unidad: unidades[r.clues], Petición: r.necesidad_folio ?? '', 'Estado de la petición': ESTADOS_NECESIDAD[r.necesidad_estado] ?? '', 'Equipo que pide': r.equipo_requerido ?? '',
      Dictamen: r.baja_folio ?? '', 'Estado del dictamen': ESTADOS_BAJA[r.baja_estado] ?? '', Proyecto: r.proyecto_folio ?? '', 'Nombre del proyecto': r.proyecto_nombre ?? '',
      'Estado del proyecto': ESTADOS_PROYECTO[r.proyecto_estado] ?? '', Ejercicio: r.ejercicio ?? '', 'Qué falta': situacion(r).join('; ') })),
    `seguimiento_sustituciones_${hoy()}.xlsx`, 'Seguimiento');
  };
  await cargar();
}
