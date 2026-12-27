import * as api from './api.js';
import { $, esc, opciones, pedir, intentar, avisar, hoy } from './ui.js';
import { montarInformeFallas } from './fallas_informe.js';

// Reportes de falla de equipo médico.
// La unidad reporta; su oficina regional revisa primero (atiende, envía o devuelve); en la Coordinación, el departamento
// que recibe turna a quien resuelve; al resolver, el servicio queda en el expediente y la unidad confirma que ya funciona.
// Todos los departamentos ven todos los reportes; "Lo que me toca" separa los de cada quien (Daniel, 27 dic 2026).
export const ESTADOS_FALLA = { abierto: 'Abierto', en_atencion: 'En atención', resuelto: 'Resuelto' };
// Riesgo automático (v1.7.0): alto = fuera de servicio y (soporte de vida o área crítica); medio = fuera de servicio,
// o soporte de vida con falla; bajo = lo demás. Coordinación puede ajustarlo con nota.
export const RIESGOS = { alto: 'Alto', medio: 'Medio', bajo: 'Bajo' };
export const etiquetaRiesgo = (r) => r ? `<span class="etiqueta riesgo-${esc(r)}">${esc(RIESGOS[r])}</span>` : '';
export const fecha = (v) => v ? new Date(String(v).length === 10 ? v + 'T12:00:00' : v).toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: 'numeric' }) : '';
const fechaHora = (v) => v ? new Date(v).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' }) : '';
export const dias = (r) => Math.floor(((r.resuelto_en ? new Date(r.resuelto_en) : new Date()) - new Date(r.reportado_en)) / 86400000);
export const equipoTxt = (e) => e ? `${e.folio} · ${e.nombre_original}${[e.marca, e.modelo].some(Boolean) ? ' · ' + [e.marca, e.modelo].filter(Boolean).join(' ') : ''}${e.serie ? ' · S/N ' + e.serie : ''}` : '';

// Quién tiene el reporte, en palabras.
export function pasoFalla(r, departamentos) {
  if (r.etapa === 'cerrado') return { baja: 'Pasó a proceso de baja', proyecto: 'Pasó a proyecto de sustitución' }[r.salida] || 'Cerrado';
  if (r.etapa === 'confirmar') return 'Por confirmar en la unidad';
  if (r.etapa === 'unidad') return 'Falta información de la unidad';
  if (r.etapa === 'region') return r.estado === 'abierto' ? 'Por revisar en la región' : 'Lo atiende la región';
  return departamentos[r.departamento_id] || 'Coordinación';
}
const barraPasos = (r) => {
  const n = { region: 2, unidad: 2, coordinacion: 3, confirmar: 4, cerrado: 5 }[r.etapa];
  return `<ol class="pasos-falla">${['Reportado', 'Región', 'Coordinación', 'Cierre'].map((t, i) =>
    `<li${i + 1 < n || (i + 1 === n && n < 5) ? ` class="${i + 1 === n ? 'actual' : 'hecho'}"` : ''}>${t}</li>`).join('')}</ol>`;
};

// Muestra solo los campos de la acción elegida y pide como obligatorios los marcados con data-req.
function campos(dlg, nombre = 'accion') {
  const s = dlg.querySelector(`[name="${nombre}"]`);
  const ver = () => dlg.querySelectorAll('[data-si]').forEach(c => {
    c.hidden = !c.dataset.si.split(' ').includes(s.value);
    c.querySelectorAll('input,select,textarea').forEach(x => { x.disabled = c.hidden; if ('req' in x.dataset) x.required = !c.hidden; });
  });
  s.addEventListener('change', ver); ver();
}

// Reportar una falla: desde el inventario (con el equipo ya elegido) o desde Reportes de falla.
export async function reportarFalla(ctx, equipo) {
  const unidades = Object.fromEntries(ctx.unidades.map(u => [u.clues, u.nombre]));
  let lista = equipo ? [equipo] : null;
  if (!lista) {
    let clues = ctx.perfil.clues;
    if (ctx.central) {
      const d = await pedir('Reportar falla', `<label>Unidad <select name="clues" required>${opciones(unidades, '', 'Elegir…')}</select></label>`, 'Siguiente');
      if (!d) return null;
      clues = d.clues;
    }
    lista = await intentar(() => api.todosLosEquipos({ clues }));
    if (!lista.length) { avisar('La unidad no tiene equipos registrados'); return null; }
  }
  const mapa = (t) => Object.fromEntries(lista.filter(e => !t || equipoTxt(e).toLowerCase().includes(t)).map(e => [e.id, equipoTxt(e)]));
  const d = await pedir('Reportar falla', `
    ${equipo ? `<p><strong>${esc(equipoTxt(equipo))}</strong></p><input type="hidden" name="equipo_id" value="${equipo.id}">` : `
      ${lista.length > 15 ? '<label>Buscar en la lista <input type="search" id="rf-buscar" placeholder="Folio, nombre, marca o serie"></label>' : ''}
      <label>Equipo <select name="equipo_id" required>${opciones(mapa(''), '', 'Elegir…')}</select></label>`}
    <p class="sutil" id="rf-cobertura" hidden></p>
    <label>¿Qué falla presenta? <textarea name="descripcion" required></textarea></label>
    <label>¿Desde cuándo? <input name="desde" type="date" max="${hoy()}" value="${hoy()}"></label>
    <label>¿Quedó fuera de servicio? <select name="fuera_servicio">${opciones({ true: 'Sí', false: 'No, sigue en uso' }, 'true')}</select></label>
    <label>Nombre de quien reporta <input name="quien" required autocomplete="name"></label>
    <label>Teléfono o extensión <input name="contacto"></label>
    <p class="sutil">Si el equipo ya no funciona, cambie también su estado en el inventario.</p>`, 'Enviar reporte', (dlg) => {
    const sel = dlg.querySelector('[name="equipo_id"]'), p = $('#rf-cobertura', dlg), b = $('#rf-buscar', dlg);
    const cobertura = async () => {
      const id = Number(sel.value);
      p.hidden = true;
      if (!id) return;
      const t = await api.coberturaEquipo(id).catch(() => '');
      if (Number(sel.value) === id && t) { p.textContent = t; p.hidden = false; }
    };
    if (b) b.oninput = () => { sel.innerHTML = opciones(mapa(b.value.trim().toLowerCase()), '', 'Elegir…'); cobertura(); };
    sel.onchange = cobertura; cobertura();
  });
  if (!d) return null;
  const folio = await intentar(() => api.reportarFalla(Number(d.equipo_id), d));
  const nuevo = (await api.listarFallas().catch(() => [])).find(r => r.folio === folio);
  avisar(nuevo?.riesgo === 'alto' ? `Reporte ${folio} registrado con riesgo ALTO: se avisó a su oficina regional y a Coordinación`
    : `Reporte ${folio} registrado${ctx.central ? '' : '; lo revisa su oficina regional'}`);
  return folio;
}

export async function montarFallas(raiz, ctx) {
  raiz.innerHTML = `<h2>Reportes de falla de equipo médico</h2>
    <nav class="subnav" id="sub-fallas"><button data-sub="lista" class="activa">Reportes</button><button data-sub="informe">Informe de la semana</button></nav>
    <div id="fallas-vista"></div>`;
  const abrir = (sub) => {
    raiz.querySelectorAll('#sub-fallas button').forEach(b => b.classList.toggle('activa', b.dataset.sub === sub));
    return (sub === 'lista' ? montarLista : montarInformeFallas)($('#fallas-vista', raiz), ctx);
  };
  $('#sub-fallas', raiz).onclick = (e) => { if (e.target.dataset.sub) abrir(e.target.dataset.sub); };
  await abrir('lista');
}

async function montarLista(raiz, ctx) {
  const { nivel } = ctx.perfil, esUnidad = nivel === 'unidad', esRegion = nivel === 'oficina_regional';
  const unidades = Object.fromEntries(ctx.unidades.map(u => [u.clues, u.nombre]));
  const departamentos = Object.fromEntries(ctx.departamentos.map(d => [d.id, d.nombre]));
  const mio = ctx.departamentos.find(d => d.id === ctx.perfil.departamento_id && d.activo);
  const atiende = ctx.central && mio?.funcion !== 'consulta';
  const deptosTurno = (actual) => Object.fromEntries(ctx.departamentos.filter(d => (d.activo && d.funcion !== 'consulta') || d.id === actual).map(d => [d.id, d.nombre]));
  let reportes = [], atrasados = new Map();

  const meToca = (r) => {
    if (esUnidad) return ['unidad', 'confirmar'].includes(r.etapa);
    if (r.estado === 'resuelto') return false;
    if (esRegion) return r.etapa === 'region';
    if (!mio) return true;
    if (mio.funcion === 'consulta') return r.riesgo === 'alto' && atrasados.has(r.id);
    if (mio.funcion === 'recibe' && ((r.etapa === 'coordinacion' && !r.departamento_id) || (r.riesgo === 'alto' && r.etapa === 'region'))) return true;
    return r.etapa === 'coordinacion' && r.departamento_id === mio.id;
  };
  const abierta = (r) => r.estado !== 'resuelto' || (esUnidad && r.etapa === 'confirmar');
  const inicial = esRegion || (mio && mio.funcion !== 'consulta') ? 'toca' : 'pendientes';

  raiz.innerHTML = `
    <div id="f-cifras" class="resumen"></div>
    <div class="filtros">
      <label>Mostrar <select id="f-estado">${opciones({ toca: esUnidad ? 'Esperan mi respuesta' : 'Lo que me toca', pendientes: 'Todos los abiertos', confirmar: 'Por confirmar', resuelto: 'Resueltos', todos: 'Todos' }, inicial)}</select></label>
      ${esUnidad ? '' : `<label>Unidad <select id="f-unidad">${opciones(unidades, '', 'Todas')}</select></label>`}
      <label>Riesgo <select id="f-riesgo">${opciones(RIESGOS, '', 'Todos')}</select></label>
      ${ctx.central ? `<label>Departamento <select id="f-depto">${opciones({ ...departamentos, ninguno: 'Sin turnar' }, '', 'Todos')}</select></label>` : ''}
      <label>Buscar <input id="f-texto" type="search" placeholder="Folio, equipo, serie o falla"></label>
      ${atiende || esUnidad ? '<button type="button" id="f-nuevo">Reportar falla</button>' : ''}
      <button type="button" id="f-excel" class="secundario">Descargar Excel</button>
    </div>
    <div class="desplazable"><table id="tabla-fallas"></table></div>`;

  const visibles = () => {
    const u = $('#f-unidad', raiz)?.value, est = $('#f-estado', raiz).value, t = $('#f-texto', raiz).value.toLowerCase();
    const rg = $('#f-riesgo', raiz).value, dep = $('#f-depto', raiz)?.value;
    const pasa = { toca: meToca, pendientes: abierta, confirmar: r => r.etapa === 'confirmar', resuelto: r => r.estado === 'resuelto', todos: () => true }[est];
    return reportes.filter(r => pasa(r) && (!u || r.clues === u) && (!rg || r.riesgo === rg)
      && (!dep || (dep === 'ninguno' ? !r.departamento_id : r.departamento_id === Number(dep)))
      && (!t || [r.folio, r.descripcion, r.proveedor, equipoTxt(r.equipos)].some(v => String(v ?? '').toLowerCase().includes(t))));
  };
  const boton = (r) => esUnidad && r.etapa === 'confirmar' ? '<button data-accion="ver">¿Ya funciona?</button>'
    : esUnidad && r.etapa === 'unidad' ? '<button data-accion="ver">Contestar</button>'
      : esRegion && r.etapa === 'region' && r.estado === 'abierto' ? '<button data-accion="ver">Revisar</button>'
        : '<button data-accion="ver" class="secundario">Seguimiento</button>';
  const pintar = () => {
    const v = visibles(), abiertos = reportes.filter(r => r.estado !== 'resuelto');
    const cifra = (n, t) => `<div><strong>${n}</strong><span>${t}</span></div>`;
    $('#f-cifras', raiz).innerHTML = cifra(abiertos.length, 'Abiertos') + (esUnidad ? cifra(reportes.filter(meToca).length, 'Esperan mi respuesta')
      : (esRegion || mio ? cifra(reportes.filter(meToca).length, 'Me tocan') : '') + cifra(abiertos.filter(r => r.espera_refaccion).length, 'Esperan refacción') + cifra(atrasados.size, 'Atrasados'));
    $('#tabla-fallas', raiz).innerHTML = v.length === 0 ? '<tr><td class="sutil">Sin reportes.</td></tr>' :
      `<thead><tr><th>Folio</th><th>Reportado</th>${esUnidad ? '' : '<th>Unidad</th>'}<th>Equipo</th><th>Falla</th><th>Riesgo</th><th>En qué va</th><th>Días</th><th></th></tr></thead><tbody>` +
      v.map(r => `<tr data-id="${r.id}"><td>${esc(r.folio)}</td><td>${esc(fecha(r.reportado_en))}</td>${esUnidad ? '' : `<td>${esc(unidades[r.clues] || r.clues)}</td>`}
        <td class="equipo">${esc(equipoTxt(r.equipos))}</td><td class="motivo">${esc(r.descripcion)}</td><td>${etiquetaRiesgo(r.riesgo)}${r.fuera_servicio ? '<br><span class="etiqueta alerta">Fuera de servicio</span>' : ''}</td>
        <td><span class="etiqueta estado-${esc(r.estado)}">${esc(ESTADOS_FALLA[r.estado])}</span><br>${esc(pasoFalla(r, departamentos))}${r.proveedor ? `<br><span class="sutil">${esc(r.proveedor)}</span>` : ''}
          ${r.espera_refaccion ? '<br><span class="etiqueta prev-proximo">Esperando refacción</span>' : ''}
          ${atrasados.has(r.id) && !esUnidad ? `<br><span class="etiqueta alerta">${atrasados.get(r.id)} días sin movimiento</span>` : ''}</td>
        <td>${dias(r)}</td><td>${boton(r)}</td></tr>`).join('') + '</tbody>';
  };
  const cargar = async () => {
    const [f, a] = await intentar(() => Promise.all([api.listarFallas(), api.fallasAtrasadas().catch(() => [])]));
    reportes = f; atrasados = new Map(a.map(x => [x.id, x.dias_sin_movimiento])); pintar();
  };

  // Lo que puede hacer quien atiende el reporte en este momento.
  function acciones(r) {
    if (r.estado === 'resuelto') return {};
    if (esRegion && r.etapa === 'region') return { ...(r.estado === 'abierto' ? { atender: 'Lo atendemos en la región' } : { avance: 'Registrar avance' }),
      resolver: 'Ya quedó resuelto', enviar: 'Enviar a la Coordinación', devolver: 'Devolver a la unidad: falta información' };
    if (atiende) return { avance: 'Registrar avance', turnar: 'Turnar a un departamento', resolver: 'Ya quedó resuelto',
      baja: 'No conviene repararlo: iniciar baja', proyecto: 'No conviene repararlo: ligar a un proyecto', riesgo: 'Ajustar el riesgo' };
    return {};
  }

  async function seguimiento(r) {
    const notas = await intentar(() => api.notasFalla(r.id));
    const historial = notas.length === 0 ? '<p class="sutil">Sin notas todavía.</p>' :
      `<ul class="notas">${notas.map(n => `<li><span class="sutil">${esc(fechaHora(n.escrita_en))} · ${esc(n.autor_nombre)}</span><br>${esc(n.texto)}</li>`).join('')}</ul>`;
    const contacto = [r.quien_reporta, r.contacto].filter(Boolean).join(' · ');
    const cabecera = `<p><strong>${esc(r.folio)}</strong> · Riesgo ${etiquetaRiesgo(r.riesgo)} · ${esc(unidades[r.clues] || r.clues)}<br>${esc(equipoTxt(r.equipos))}</p>
      ${barraPasos(r)}<p>${esc(pasoFalla(r, departamentos))}${r.espera_refaccion ? ' · esperando refacción' : ''}</p>
      <p class="motivo">${esc(r.descripcion)}<br><span class="sutil">Reportó ${esc(contacto || r.reportado_por_nombre)} el ${esc(fechaHora(r.reportado_en))}${r.falla_desde ? ' · falla desde el ' + esc(fecha(r.falla_desde)) : ''}${r.resuelto_en ? ' · resuelto el ' + esc(fechaHora(r.resuelto_en)) : ''}</span></p>
      <h3>Notas de seguimiento</h3>${historial}`;
    const titulo = `Seguimiento ${r.folio}`;

    if (r.etapa === 'confirmar' && (esUnidad || atiende)) {
      const d = await pedir(titulo, `${cabecera}
        <label>¿El equipo ya funciona? <select name="accion">${opciones({ si: 'Sí, cerrar el reporte', no: 'No, sigue fallando' }, 'si')}</select></label>
        <label data-si="no">Qué sigue fallando <textarea name="nota" data-req></textarea></label>`, 'Guardar', campos);
      if (!d) return;
      await intentar(() => api.confirmarFalla(r.id, d.accion === 'si', d.nota), d.accion === 'si' ? 'Reporte cerrado' : 'Reporte abierto de nuevo');
      return cargar();
    }
    const lista = acciones(r);
    if (Object.keys(lista).length === 0) {
      const puedeNota = esUnidad && r.estado !== 'resuelto';
      const d = await pedir(titulo, cabecera + (puedeNota ? '<label>Agregar nota <textarea name="nota" required></textarea></label>' : ''), puedeNota ? 'Agregar nota' : 'Cerrar');
      if (!d || !puedeNota) return;
      await intentar(() => api.notaFalla(r.id, d.nota), r.etapa === 'unidad' ? 'Respuesta enviada a su oficina regional' : 'Nota agregada');
      return cargar();
    }
    const proyectos = lista.proyecto ? Object.fromEntries((await api.listarProyectos().catch(() => [])).filter(p => !['concluido', 'cancelado'].includes(p.estado)).map(p => [p.id, `${p.folio} · ${p.nombre}`])) : {};
    if (lista.proyecto && !Object.keys(proyectos).length) delete lista.proyecto;
    const enRegion = ctx.central && r.etapa === 'region' ? '<p class="sutil">Todavía lo revisa la oficina regional. Si lo turna, pasa a la Coordinación.</p>' : '';
    const d = await pedir(titulo, `${cabecera}${enRegion}
      <label>¿Qué sigue? <select name="accion">${opciones(lista, '')}</select></label>
      <label data-si="turnar">Departamento que lo atiende <select name="departamento">${opciones(deptosTurno(r.departamento_id), r.departamento_id, 'Sin departamento: avisa a toda la Coordinación')}</select></label>
      <label data-si="proyecto">Proyecto <select name="proyecto" data-req>${opciones(proyectos, '', 'Elegir…')}</select></label>
      <label data-si="avance resolver">Proveedor que atiende <input name="proveedor" value="${esc(r.proveedor ?? '')}" placeholder="Si lo atiende un proveedor"></label>
      <label data-si="avance" class="opcion"><input type="checkbox" name="refaccion"${r.espera_refaccion ? ' checked' : ''}> Está esperando refacción</label>
      <label data-si="resolver">Diagnóstico <textarea name="diagnostico" data-req></textarea></label>
      <label data-si="resolver">Acciones realizadas <textarea name="acciones" data-req></textarea></label>
      <label data-si="resolver">Refacciones utilizadas <input name="refacciones"></label>
      <label data-si="resolver">Técnico responsable <input name="realizado_por" data-req></label>
      <label data-si="resolver">Folio de orden de servicio <input name="orden_servicio"></label>
      <label data-si="resolver">Cómo quedó el equipo <select name="estado_final">${opciones({ operativo: 'Operativo', con_observaciones: 'Operativo con observaciones' }, 'operativo')}</select></label>
      <p data-si="resolver" class="sutil">Se guarda en el expediente del equipo y la unidad confirma que ya funciona.</p>
      <label data-si="riesgo">Riesgo <select name="riesgo">${opciones(RIESGOS, r.riesgo)}</select></label>
      <label data-si="atender avance">Nota <textarea name="nota"></textarea></label>
      <label data-si="enviar devolver baja proyecto riesgo">Nota (obligatoria) <textarea name="nota_req" data-req></textarea></label>`, 'Guardar', campos);
    if (!d) return;
    const nota = d.nota_req ?? d.nota, a = d.accion;
    const hacer = {
      atender: () => api.revisarFalla(r.id, 'atender', nota), enviar: () => api.revisarFalla(r.id, 'enviar', nota), devolver: () => api.revisarFalla(r.id, 'devolver', nota),
      avance: () => api.seguimientoFalla(r.id, 'en_atencion', d.proveedor, nota, d.refaccion === 'on'),
      turnar: () => api.turnarFalla(r.id, Number(d.departamento)),
      resolver: () => api.resolverFalla(r.id, { diagnostico: d.diagnostico, acciones: d.acciones, refacciones: d.refacciones, realizado_por: d.realizado_por, orden_servicio: d.orden_servicio, estado_final: d.estado_final, proveedor: d.proveedor }),
      baja: () => api.fallaSinReparacion(r.id, null, nota), proyecto: () => api.fallaSinReparacion(r.id, Number(d.proyecto), nota),
      riesgo: () => api.ajustarRiesgoFalla(r.id, d.riesgo, nota),
    }[a];
    const folio = await intentar(hacer);
    avisar({ enviar: 'Enviado a la Coordinación', devolver: 'Devuelto a la unidad', turnar: 'Reporte turnado', resolver: `Resuelto; servicio ${folio} en el expediente. Falta que la unidad confirme`,
      baja: `Proceso de baja ${folio}`, proyecto: `Ligado al proyecto ${folio}` }[a] || 'Seguimiento guardado');
    return cargar();
  }

  if ($('#f-nuevo', raiz)) $('#f-nuevo', raiz).onclick = async () => { if (await reportarFalla(ctx)) { if (ctx.central) $('#f-estado', raiz).value = 'pendientes'; await cargar(); } };
  $('#tabla-fallas', raiz).onclick = (ev) => {
    if (ev.target.dataset.accion === 'ver') seguimiento(reportes.find(r => r.id === Number(ev.target.closest('tr').dataset.id)));
  };
  raiz.querySelectorAll('.filtros select, .filtros input').forEach(el => { el.oninput = pintar; });
  $('#f-excel', raiz).onclick = () => api.descargarExcel(visibles().map(r => ({
    Folio: r.folio, Reportado: fechaHora(r.reportado_en), CLUES: r.clues, Unidad: unidades[r.clues], 'Folio equipo': r.equipos?.folio,
    Equipo: r.equipos?.nombre_original, Marca: r.equipos?.marca, Modelo: r.equipos?.modelo, Serie: r.equipos?.serie,
    Falla: r.descripcion, Riesgo: RIESGOS[r.riesgo] || '', 'Fuera de servicio': r.fuera_servicio ? 'Sí' : 'No', Estado: ESTADOS_FALLA[r.estado],
    'En qué va': pasoFalla(r, departamentos), 'Esperando refacción': r.espera_refaccion ? 'Sí' : 'No', Proveedor: r.proveedor,
    'Reportó': r.quien_reporta || r.reportado_por_nombre, Contacto: r.contacto, Resuelto: fechaHora(r.resuelto_en), Días: dias(r) })),
    `reportes_falla_${hoy()}.xlsx`, 'Reportes de falla');
  await cargar();
}
