import * as api from './api.js';
import { $, esc, ESTADOS, NIVELES, opciones, pedir, intentar, avisar } from './ui.js';
import { ESTADOS_FALLA } from './fallas.js';
import { ESTADOS_BAJA } from './bajas.js';
import { ESTADOS_PROYECTO } from './proyectos.js';
import { ESTADOS_NECESIDAD } from './necesidades.js';
import { imprimirHoja, firmas } from './impresion.js';
import { TIPOS_VALE } from './vales.js';

// Pestaña Expediente (v1.5.0): todo lo que ha pasado con un equipo en un solo lugar, con descarga en PDF
// (se imprime la ficha y el navegador la guarda como PDF). Contratos: los da de alta Coordinación.
export const TIPOS_SERVICIO = { preventivo: 'Mantenimiento preventivo', correctivo: 'Mantenimiento correctivo', calibracion: 'Calibración', instalacion: 'Instalación', otro: 'Otro' };
export const ESTADOS_FINALES = { operativo: 'Operativo', con_observaciones: 'Operativo con observaciones', fuera_servicio: 'Fuera de servicio', pendiente_refaccion: 'Pendiente de refacción' };
export const TIPOS_CONTRATO = { mantenimiento: 'Mantenimiento', comodato: 'Comodato', arrendamiento: 'Arrendamiento' };
export const PROPIEDAD = { propio: 'Propio', comodato: 'Comodato', arrendamiento: 'Arrendamiento' };
const fecha = (v) => v ? new Date(String(v).length === 10 ? v + 'T12:00:00' : v).toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: 'numeric' }) : '';
const hoy = () => new Date().toLocaleDateString('en-CA'); // AAAA-MM-DD en la hora local
const equipoTxt = (e) => e ? `${e.folio} · ${e.nombre_original}${[e.marca, e.modelo].some(Boolean) ? ' · ' + [e.marca, e.modelo].filter(Boolean).join(' ') : ''}${e.serie ? ' · S/N ' + e.serie : ''}` : '';
const vigencia = (c) => c.vigencia_inicio || c.vigencia_fin ? `${fecha(c.vigencia_inicio) || '…'} a ${fecha(c.vigencia_fin) || 'sin fecha de fin'}` : '';

export async function montarExpediente(raiz, ctx) {
  raiz.innerHTML = `<nav id="sub-expediente" class="subnav">
      <button data-sub="equipo" class="activa">Expediente de equipo</button><button data-sub="contratos">Contratos</button>
    </nav><div id="sub-vista"></div>`;
  const abrir = (sub) => {
    raiz.querySelectorAll('#sub-expediente button').forEach(b => b.classList.toggle('activa', b.dataset.sub === sub));
    return (sub === 'equipo' ? montarFicha : montarContratos)($('#sub-vista', raiz), ctx);
  };
  $('#sub-expediente', raiz).onclick = (e) => { if (e.target.dataset.sub) abrir(e.target.dataset.sub); };
  await abrir('equipo');
}

// Abre directo el expediente de un equipo (desde el Inventario).
export async function abrirExpediente(ctx, equipoId) {
  document.querySelector('#pestanas button[data-vista="expediente"]').click();
  await new Promise(r => setTimeout(r, 0));
  const raiz = document.querySelector('#vista-expediente #sub-vista');
  if (raiz?._mostrar) await raiz._mostrar(equipoId);
}

async function montarFicha(raiz, ctx) {
  const { perfil, central } = ctx;
  const unidades = Object.fromEntries(ctx.directorio.map(u => [u.clues, u.nombre]));
  const propias = new Set(ctx.unidades.map(u => u.clues));
  raiz.innerHTML = `
    <form class="filtros" id="x-buscar">
      <label>Buscar equipo <input name="texto" type="search" placeholder="Folio, serie, inventario, marca o nombre" required></label>
      <label>Registros <select name="estado_registro">${opciones({ activo: 'Activos', baja: 'Eliminados' }, 'activo')}</select></label>
      <button>Buscar</button>
    </form>
    <div id="x-resultados"></div><div id="x-ficha"></div>`;

  $('#x-buscar', raiz).onsubmit = async (ev) => {
    ev.preventDefault();
    const f = Object.fromEntries(new FormData(ev.target));
    const { data } = await intentar(() => api.listarEquipos(f, { desde: 0, hasta: 19 }));
    $('#x-ficha', raiz).innerHTML = '';
    if (data.length === 1) { $('#x-resultados', raiz).innerHTML = ''; return mostrar(data[0].id); }
    $('#x-resultados', raiz).innerHTML = data.length === 0 ? '<p class="sutil">No se encontró ningún equipo.</p>' :
      `<div class="a-lo-ancho"><table><thead><tr><th>Equipo</th><th>Unidad</th><th></th></tr></thead><tbody>${data.map(e => `<tr data-id="${e.id}">
        <td class="equipo">${esc(equipoTxt(e))}</td><td>${esc(e.unidades?.nombre ?? unidades[e.clues])}</td>
        <td><button data-accion="abrir" class="secundario">Ver expediente</button></td></tr>`).join('')}</tbody></table></div>`;
  };
  $('#x-resultados', raiz).onclick = (ev) => {
    if (ev.target.dataset.accion !== 'abrir') return;
    $('#x-resultados', raiz).innerHTML = '';
    mostrar(Number(ev.target.closest('tr').dataset.id));
  };

  let x = null;
  async function mostrar(id) {
    x = await intentar(() => api.expediente(id));
    const e = x.equipo;
    const puedeServicio = e.estado_registro === 'activo' && (central || (perfil.nivel === 'unidad' && e.clues === perfil.clues)
      || (perfil.nivel === 'oficina_regional' && propias.has(e.clues)));
    $('#x-ficha', raiz).innerHTML = `
      <div class="acciones-ficha">
        ${puedeServicio ? '<button type="button" id="x-servicio">Registrar servicio</button>' : ''}
        ${central ? '<button type="button" id="x-contrato" class="secundario">Contrato y propiedad</button>' : ''}
        <button type="button" id="x-pdf" class="secundario">Descargar PDF</button>
      </div>
      ${fichaHtml(x, unidades)}`;
    if (puedeServicio) $('#x-servicio', raiz).onclick = () => servicio();
    $('.historial', raiz)?.addEventListener('click', (ev) => {
      if (ev.target.dataset.accion !== 'tiquete') return;
      imprimirTiquete(x.servicios.find(sv => sv.id === Number(ev.target.dataset.id)), x, unidades);
    });
    if (central) $('#x-contrato', raiz).onclick = () => contrato();
    $('#x-pdf', raiz).onclick = () => imprimir(x, unidades);
  }
  raiz._mostrar = mostrar;

  async function servicio() {
    const e = x.equipo;
    const contratos = Object.fromEntries(x.contratos.filter(c => !c.hasta).map(c => [c.contrato_id, `${c.contratos.numero} · ${c.contratos.proveedor}`]));
    const fallas = Object.fromEntries(x.fallas.map(f => [f.id, `${f.folio} · ${f.descripcion.slice(0, 60)}`]));
    const d = await pedir(`Registrar servicio · ${e.folio}`, `
      <label>Tipo <select name="tipo">${opciones(TIPOS_SERVICIO, 'preventivo')}</select></label>
      <label>Fecha <input name="fecha" type="date" max="${hoy()}" value="${hoy()}" required></label>
      <label>Quién lo realizó (técnico o empresa) <input name="realizado_por" required></label>
      <label>Proveedor <input name="proveedor" placeholder="Texto libre"></label>
      ${Object.keys(contratos).length ? `<label>Contrato <select name="contrato_id">${opciones(contratos, '', 'Sin contrato')}</select></label>` : ''}
      <label>Folio de orden de servicio <input name="orden_servicio"></label>
      ${Object.keys(fallas).length ? `<label>Reporte de falla que atiende <select name="reporte_falla_id">${opciones(fallas, '', 'Ninguno')}</select></label>` : ''}
      <label>Diagnóstico <textarea name="diagnostico"></textarea></label>
      <label>Acciones realizadas <textarea name="acciones"></textarea></label>
      <label>Refacciones o materiales <textarea name="refacciones"></textarea></label>
      <label>Tiempo del servicio (horas) <input name="tiempo_horas" type="number" min="0" step="0.5"></label>
      <label>Estado final del equipo <select name="estado_final">${opciones(ESTADOS_FINALES, 'operativo', 'Sin dato')}</select></label>
      <label>Observaciones <textarea name="observaciones"></textarea></label>
      <p class="sutil">Si el estado del equipo cambió, actualícelo también en el inventario.</p>`, 'Registrar');
    if (!d) return;
    const folio = await intentar(() => api.registrarServicio(e.id, d));
    avisar(`Servicio ${folio} registrado`);
    await mostrar(e.id);
  }

  async function contrato() {
    const e = x.equipo;
    const todos = await intentar(() => api.listarContratos());
    const vigentes = new Set(x.contratos.filter(c => !c.hasta).map(c => c.contrato_id));
    const lista = Object.fromEntries(todos.filter(c => !vigentes.has(c.id)).map(c => [c.id, `${c.numero} · ${TIPOS_CONTRATO[c.tipo]} · ${c.proveedor}`]));
    const cerrar = x.contratos.filter(c => !c.hasta);
    const d = await pedir(`Contrato y propiedad · ${e.folio}`, `
      <label>Propiedad <select name="propiedad">${opciones(PROPIEDAD, e.propiedad || 'propio')}</select></label>
      <label>Fin de la garantía <input name="garantia_fin" type="date" value="${esc(e.garantia_fin ?? '')}"></label>
      <label>Agregar contrato <select name="contrato_id">${opciones(lista, '', 'No agregar')}</select></label>
      <label>Desde <input name="desde" type="date"></label>
      <p class="sutil">Al agregar un contrato de mantenimiento, el anterior de ese tipo pasa a "anteriores". Sin fecha, se usa el inicio de vigencia del contrato.</p>
      ${cerrar.length ? `<fieldset><legend>Terminar contrato vigente</legend>${cerrar.map(c => `<label class="opcion">
        <input type="checkbox" name="cerrar_${c.contrato_id}"> ${esc(c.contratos.numero)} · ${esc(c.contratos.proveedor)}</label>`).join('')}
        <label>Fecha de término <input name="hasta" type="date" value="${hoy()}"></label></fieldset>` : ''}`);
    if (!d) return;
    if ((d.propiedad || 'propio') !== (e.propiedad || 'propio')) await intentar(() => api.fijarPropiedad(e.id, d.propiedad));
    if ((d.garantia_fin || null) !== (e.garantia_fin || null)) await intentar(() => api.fijarGarantia(e.id, d.garantia_fin));
    for (const c of cerrar) if (d['cerrar_' + c.contrato_id]) await intentar(() => api.cerrarContratoEquipo(e.id, c.contrato_id, d.hasta));
    if (d.contrato_id) await intentar(() => api.asignarContrato(e.id, Number(d.contrato_id), d.desde));
    avisar('Expediente actualizado');
    await mostrar(e.id);
  }
}

// Historial en orden cronológico (lo más reciente arriba).
function eventos(x, unidades) {
  const ev = [];
  for (const n of x.necesidades) ev.push({ f: n.solicitada_en, tipo: 'Petición de sustitución', folio: n.folio, quien: n.solicitada_por_nombre,
    texto: [`Pide: ${n.equipo_requerido}`, n.justificacion, `Estado: ${ESTADOS_NECESIDAD[n.estado]}`] });
  for (const s of x.servicios) ev.push({ f: s.fecha, tipo: TIPOS_SERVICIO[s.tipo], folio: s.folio, quien: s.realizado_por,
    texto: [s.proveedor && `Proveedor: ${s.proveedor}`, s.orden_servicio && `Orden de servicio: ${s.orden_servicio}`,
      s.reporte_falla_id && `Atiende: ${x.fallas.find(f => f.id === s.reporte_falla_id)?.folio ?? ''}`,
      s.diagnostico && `Diagnóstico: ${s.diagnostico}`, s.acciones && `Acciones: ${s.acciones}`, s.refacciones && `Refacciones: ${s.refacciones}`,
      s.tiempo_horas != null && `Tiempo: ${s.tiempo_horas} h`,
      s.estado_final && `Estado final: ${ESTADOS_FINALES[s.estado_final]}`, s.observaciones].filter(Boolean),
    nota: `Registró ${s.registrado_por_nombre}`, servicio: s.id });
  for (const r of x.fallas) ev.push({ f: r.reportado_en, tipo: 'Reporte de falla', folio: r.folio, quien: r.reportado_por_nombre,
    texto: [r.descripcion, `Estado: ${ESTADOS_FALLA[r.estado]}${r.fuera_servicio ? ' · fuera de servicio' : ''}`, r.proveedor && `Atendió: ${r.proveedor}`,
      ...r.notas.map(n => `${fecha(n.escrita_en)} · ${n.autor_nombre}: ${n.texto}`)].filter(Boolean) });
  for (const p of x.prestamos) ev.push({ f: p.prestado_en, tipo: 'Préstamo', folio: '', quien: '',
    texto: [`De ${unidades[p.clues_origen] ?? p.clues_origen} a ${unidades[p.clues_destino] ?? p.clues_destino}`, p.motivo,
      p.devuelto_en ? `Devuelto el ${fecha(p.devuelto_en)}` : 'Sin devolver'].filter(Boolean) });
  for (const v of x.vales || []) ev.push({ f: v.salida_en, tipo: `Vale: ${TIPOS_VALE[v.tipo]}`, folio: v.folio, quien: v.entrega,
    texto: [`Recibe: ${v.recibe}`, v.destino && `Destino: ${v.destino}`, v.motivo,
      v.regreso_en ? `Regresó el ${fecha(v.regreso_en)}${v.regreso_nota ? ': ' + v.regreso_nota : ''}` : v.tipo === 'resguardo' ? '' : 'Sin regreso'].filter(Boolean) });
  for (const b of x.bajas) ev.push({ f: b.solicitada_en, tipo: 'Solicitud de baja', folio: b.folio, quien: b.solicitada_por_nombre,
    texto: [b.motivo, `Estado: ${ESTADOS_BAJA[b.estado]}`, b.dictamen?.diagnostico && `Dictamen: ${b.dictamen.diagnostico}`].filter(Boolean) });
  return ev.sort((a, b) => String(b.f).localeCompare(String(a.f)));
}

function fichaHtml(x, unidades) {
  const e = x.equipo;
  const vig = x.contratos.filter(c => !c.hasta), ant = x.contratos.filter(c => c.hasta);
  const filaContrato = (c) => `<tr><td>${esc(c.contratos.numero)}</td><td>${esc(TIPOS_CONTRATO[c.contratos.tipo])}</td><td>${esc(c.contratos.proveedor)}</td>
    <td>${esc(vigencia(c.contratos))}</td><td>${esc(fecha(c.desde))}${c.hasta ? ' a ' + esc(fecha(c.hasta)) : ''}</td></tr>`;
  const tablaContratos = (l) => `<div class="a-lo-ancho"><table><thead><tr><th>Número</th><th>Tipo</th><th>Proveedor</th><th>Vigencia del contrato</th><th>En el equipo</th></tr></thead><tbody>${l.map(filaContrato).join('')}</tbody></table></div>`;
  const ev = eventos(x, unidades);
  const peticion = x.necesidades.find(n => !['no_aprobada', 'cancelada'].includes(n.estado));
  const conteo = (t) => x.servicios.filter(s => s.tipo === t).length;
  return `
    <section class="ficha">
      <h2>${esc(equipoTxt(e))}</h2>
      <dl class="datos">
        <dt>Unidad</dt><dd>${esc(e.unidades?.nombre ?? unidades[e.clues])} (${esc(e.clues)})</dd>
        <dt>Área</dt><dd>${esc(e.areas?.nombre)}</dd>
        <dt>Clave CNIS</dt><dd>${esc(e.cnis_clave)} ${esc(e.cat_cnis?.nombre)}</dd>
        <dt>Número de inventario</dt><dd>${esc(e.num_inventario)}</dd>
        <dt>Año de adquisición</dt><dd>${esc(e.anio_adquisicion)}</dd>
        <dt>Estado</dt><dd>${e.estado_registro === 'baja' ? 'Eliminado del inventario' : esc(ESTADOS[e.estado])}</dd>
        <dt>Nivel tecnológico / criticidad</dt><dd>${esc(NIVELES[e.nivel_tecnologico])} / ${esc(e.criticidad)}</dd>
        <dt>Propiedad</dt><dd>${esc(PROPIEDAD[e.propiedad || 'propio'])}</dd>
        <dt>Garantía</dt><dd>${e.garantia_fin ? `hasta ${esc(fecha(e.garantia_fin))}${e.garantia_fin < hoy() ? ' (vencida)' : ''}` : '<span class="sutil">Sin dato</span>'}</dd>
        <dt>Petición de sustitución</dt><dd>${peticion ? `${esc(peticion.folio)} · ${esc(ESTADOS_NECESIDAD[peticion.estado])}` : '<span class="sutil">Ninguna</span>'}</dd>
        <dt>Dictamen de baja</dt><dd>${x.bajas[0] ? `${esc(x.bajas[0].folio)} · ${esc(ESTADOS_BAJA[x.bajas[0].estado])}` : '<span class="sutil">Ninguno</span>'}</dd>
        <dt>Proyecto de sustitución</dt><dd>${x.proyecto ? `${esc(x.proyecto.folio)} · ${esc(x.proyecto.nombre)} (${esc(ESTADOS_PROYECTO[x.proyecto.estado])})` : '<span class="sutil">Ninguno</span>'}</dd>
        ${e.tipo_mantenimiento || e.contrato ? `<dt>Dato de la carga inicial</dt><dd>${esc([e.tipo_mantenimiento, e.contrato].filter(Boolean).join(' · '))}</dd>` : ''}
      </dl>
      <div class="resumen">
        <div><strong>${x.fallas.length}</strong><span>Reportes de falla</span></div>
        <div><strong>${conteo('preventivo')}</strong><span>Preventivos</span></div>
        <div><strong>${conteo('correctivo')}</strong><span>Correctivos</span></div>
        <div><strong>${x.prestamos.length}</strong><span>Préstamos</span></div>
      </div>
      <h3>Contrato vigente</h3>${vig.length ? tablaContratos(vig) : '<p class="sutil">Sin contrato vigente registrado.</p>'}
      <h3>Contratos anteriores</h3>${ant.length ? tablaContratos(ant) : '<p class="sutil">Ninguno.</p>'}
      <h3>Historial</h3>
      ${ev.length === 0 ? '<p class="sutil">Sin fallas, servicios, préstamos ni bajas registrados.</p>' :
        `<div class="a-lo-ancho"><table class="historial"><thead><tr><th>Fecha</th><th>Qué</th><th>Folio</th><th>Quién</th><th>Detalle</th></tr></thead><tbody>${ev.map(v => `<tr>
          <td>${esc(fecha(v.f))}</td><td>${esc(v.tipo)}</td><td>${esc(v.folio)}</td><td>${esc(v.quien)}</td>
          <td class="motivo">${v.texto.map(esc).join('<br>')}${v.nota ? `<br><span class="sutil">${esc(v.nota)}</span>` : ''}${v.servicio ? `<br><button type="button" class="secundario solo-pantalla" data-accion="tiquete" data-id="${v.servicio}">Tiquete de servicio</button>` : ''}</td></tr>`).join('')}</tbody></table></div>`}
    </section>`;
}

// Tiquete de orden de servicio (v1.8.0): para que lo firmen quien dio el servicio y quien recibe el equipo.
function imprimirTiquete(sv, x, unidades) {
  const e = x.equipo, c = x.contratos.find(k => k.contrato_id === sv.contrato_id)?.contratos;
  const falla = x.fallas.find(f => f.id === sv.reporte_falla_id);
  const fila = (t, v) => v ? `<dt>${esc(t)}</dt><dd>${esc(v)}</dd>` : '';
  imprimirHoja(`Orden de servicio · ${sv.folio}`, `tiquete_${sv.folio}`, `
    <h3>Equipo</h3><dl class="datos">${fila('Equipo', equipoTxt(e))}${fila('Unidad', `${e.unidades?.nombre ?? unidades[e.clues]} (${e.clues})`)}
      ${fila('Área', e.areas?.nombre)}${fila('Número de inventario', e.num_inventario)}${fila('Clave CNIS', e.cnis_clave)}</dl>
    <h3>Servicio</h3><dl class="datos">${fila('Tipo', TIPOS_SERVICIO[sv.tipo])}${fila('Fecha', fecha(sv.fecha))}${fila('Orden de servicio', sv.orden_servicio)}
      ${fila('Realizó', sv.realizado_por)}${fila('Proveedor', sv.proveedor)}${fila('Contrato', c ? `${c.numero} · ${c.proveedor}` : '')}
      ${fila('Atiende el reporte', falla ? `${falla.folio} · ${falla.descripcion}` : '')}${fila('Tiempo', sv.tiempo_horas != null ? `${sv.tiempo_horas} horas` : '')}</dl>
    <h3>Diagnóstico</h3><p>${esc(sv.diagnostico || '—')}</p>
    <h3>Acciones realizadas</h3><p>${esc(sv.acciones || '—')}</p>
    <h3>Refacciones o materiales</h3><p>${esc(sv.refacciones || '—')}</p>
    <h3>Estado final del equipo</h3><p><strong>${esc(ESTADOS_FINALES[sv.estado_final] || 'Sin dato')}</strong></p>
    ${sv.observaciones ? `<h3>Observaciones</h3><p>${esc(sv.observaciones)}</p>` : ''}
    ${firmas([[sv.realizado_por, 'Realizó el servicio'], ['', 'Recibe el equipo (área usuaria)'], ['', 'Conservación o Ingeniería Biomédica']])}`,
  [`Registró ${sv.registrado_por_nombre}`]);
}

// PDF: se arma una hoja con membrete y se abre la impresión del navegador ("Guardar como PDF").
function imprimir(x, unidades) {
  document.getElementById('impresion')?.remove();
  const hoja = document.createElement('div');
  hoja.id = 'impresion';
  hoja.innerHTML = `<header class="membrete"><strong>Expediente del equipo</strong><span>Plataforma de Inventario Estatal de Equipo Médico</span>
    <span>Emitido el ${esc(new Date().toLocaleString('es-MX', { dateStyle: 'long', timeStyle: 'short' }))}</span></header>${fichaHtml(x, unidades)}`;
  document.body.append(hoja);
  document.body.classList.add('imprimiendo');
  const limpiar = () => { document.body.classList.remove('imprimiendo'); hoja.remove(); window.removeEventListener('afterprint', limpiar); };
  window.addEventListener('afterprint', limpiar);
  const titulo = document.title; document.title = `expediente_${x.equipo.folio}`;
  window.print();
  document.title = titulo;
}

// Contratos que vencen en 60 días o ya vencieron (v1.8.0).
const porVencer = (c) => {
  if (!c.vigencia_fin) return '';
  const n = Math.round((new Date(c.vigencia_fin + 'T12:00:00') - new Date()) / 86400000);
  return n < 0 ? ' <span class="etiqueta alerta">Vencido</span>' : n <= 60 ? ` <span class="etiqueta prev-proximo">Vence en ${n} días</span>` : '';
};

async function montarContratos(raiz, ctx) {
  const { central } = ctx;
  const unidades = Object.fromEntries(ctx.directorio.map(u => [u.clues, u.nombre]));
  raiz.innerHTML = `
    <div class="filtros">
      <label>Tipo <select id="c-tipo">${opciones(TIPOS_CONTRATO, '', 'Todos')}</select></label>
      <label>Buscar <input id="c-texto" type="search" placeholder="Número, proveedor u objeto"></label>
      ${central ? '<button type="button" id="c-nuevo">Nuevo contrato</button>' : ''}
      <button type="button" id="c-excel" class="secundario">Descargar Excel</button>
    </div>
    ${central ? '' : '<p class="sutil">Los contratos los registra Coordinación. Aquí se ven los equipos de sus unidades en cada contrato.</p>'}
    <div class="desplazable"><table id="tabla-contratos"></table></div>`;
  let contratos = [], asignados = [];
  const equiposDe = (c) => asignados.filter(a => a.contrato_id === c.id);
  const visibles = () => {
    const t = $('#c-texto', raiz).value.toLowerCase(), tipo = $('#c-tipo', raiz).value;
    return contratos.filter(c => (!tipo || c.tipo === tipo) && (!t || [c.numero, c.proveedor, c.objeto].some(v => String(v ?? '').toLowerCase().includes(t))));
  };
  const pintar = () => {
    const v = visibles();
    $('#tabla-contratos', raiz).innerHTML = v.length === 0 ? '<tr><td class="sutil">Sin contratos.</td></tr>' :
      `<thead><tr><th>Número</th><th>Tipo</th><th>Proveedor</th><th>Objeto</th><th>Vigencia</th><th class="num">Equipos</th><th></th></tr></thead><tbody>` +
      v.map(c => `<tr data-id="${c.id}"><td>${esc(c.numero)}</td><td>${esc(TIPOS_CONTRATO[c.tipo])}</td><td>${esc(c.proveedor)}</td>
        <td class="motivo">${esc(c.objeto)}</td><td>${esc(vigencia(c))}${porVencer(c)}</td><td class="num">${equiposDe(c).length}</td>
        <td><button data-accion="ver" class="secundario">${central ? 'Ver y editar' : 'Ver equipos'}</button></td></tr>`).join('') + '</tbody>';
  };
  const cargar = async () => { [contratos, asignados] = await intentar(() => Promise.all([api.listarContratos(), api.equiposDeContratos()])); pintar(); };
  const campos = (c = {}) => `
    <label>Número de contrato <input name="numero" required value="${esc(c.numero ?? '')}"></label>
    <label>Tipo <select name="tipo">${opciones(TIPOS_CONTRATO, c.tipo ?? 'mantenimiento')}</select></label>
    <label>Proveedor <input name="proveedor" required value="${esc(c.proveedor ?? '')}"></label>
    <label>Objeto <textarea name="objeto">${esc(c.objeto ?? '')}</textarea></label>
    <label>Inicio de vigencia <input name="vigencia_inicio" type="date" value="${esc(c.vigencia_inicio ?? '')}"></label>
    <label>Fin de vigencia <input name="vigencia_fin" type="date" value="${esc(c.vigencia_fin ?? '')}"></label>`;

  if (central) $('#c-nuevo', raiz).onclick = async () => {
    const d = await pedir('Nuevo contrato', campos(), 'Crear contrato');
    if (!d) return;
    await intentar(() => api.crearContrato(d), `Contrato ${d.numero} registrado; ahora asígnele equipos`);
    await cargar();
  };
  $('#tabla-contratos', raiz).onclick = async (ev) => {
    if (ev.target.dataset.accion !== 'ver') return;
    const c = contratos.find(y => y.id === Number(ev.target.closest('tr').dataset.id));
    const eqs = equiposDe(c);
    const tabla = eqs.length === 0 ? '<p class="sutil">Sin equipos asignados.</p>' :
      `<div class="a-lo-ancho"><table><thead><tr><th>Equipo</th><th>Unidad</th><th>Desde</th></tr></thead><tbody>${eqs.map(a => `<tr>
        <td class="equipo">${esc(equipoTxt(a.equipos))}</td><td>${esc(unidades[a.equipos?.clues])}</td><td>${esc(fecha(a.desde))}</td></tr>`).join('')}</tbody></table></div>`;
    if (!central) { await pedir(`${c.numero} · ${c.proveedor}`, `<p>${esc(TIPOS_CONTRATO[c.tipo])} · ${esc(vigencia(c))}</p>${tabla}`, 'Cerrar'); return; }
    const d = await pedir(`${c.numero} · ${c.proveedor}`, `${campos(c)}<h3>Equipos (${eqs.length})</h3>${tabla}
      <label>Asignar equipos por folio <textarea name="folios" placeholder="EM-000123, EM-000456"></textarea></label>
      <label>Desde <input name="desde" type="date" value="${esc(c.vigencia_inicio ?? '')}"></label>
      <p class="sutil">Si el equipo tenía otro contrato del mismo tipo, ese pasa a "anteriores" en su expediente.</p>`);
    if (!d) return;
    await intentar(() => api.editarContrato(c.id, d));
    const folios = [...new Set((d.folios || '').toUpperCase().split(/[\s,;]+/).filter(Boolean))];
    if (folios.length) {
      const encontrados = await intentar(() => api.equiposPorFolio(folios));
      const errores = folios.filter(f => !encontrados.some(e => e.folio === f)).map(f => `${f}: no se encontró`);
      for (const e of encontrados) {
        try { await api.asignarContrato(e.id, c.id, d.desde); } catch (err) { errores.push(`${e.folio}: ${err.message}`); }
      }
      avisar(errores.length ? errores.join(' · ') : `Se asignaron ${encontrados.length} equipo(s)`);
    } else avisar('Contrato guardado');
    await cargar();
  };
  raiz.querySelectorAll('.filtros select, .filtros input').forEach(el => { el.oninput = pintar; });
  $('#c-excel', raiz).onclick = () => {
    const filas = visibles().flatMap(c => (equiposDe(c).length ? equiposDe(c) : [null]).map(a => ({
      Contrato: c.numero, Tipo: TIPOS_CONTRATO[c.tipo], Proveedor: c.proveedor, Objeto: c.objeto, Inicio: c.vigencia_inicio, Fin: c.vigencia_fin,
      'Folio equipo': a?.equipos?.folio ?? '', Equipo: a?.equipos?.nombre_original ?? '', Serie: a?.equipos?.serie ?? '',
      CLUES: a?.equipos?.clues ?? '', Unidad: unidades[a?.equipos?.clues] ?? '', Desde: a?.desde ?? '' })));
    if (!filas.length) return avisar('No hay contratos que descargar');
    api.descargarExcel(filas, `contratos_${hoy()}.xlsx`, 'Contratos');
  };
  await cargar();
}
