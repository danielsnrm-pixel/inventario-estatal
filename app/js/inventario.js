import * as api from './api.js';
import { abrirExpediente, PROPIEDAD } from './expediente.js';
import { comenzarProceso } from './bajas.js';
import { pedirEquipo } from './necesidades.js';
import { reportarFalla } from './fallas.js';
import { $, esc, ESTADOS, ESTADOS_ASIGNABLES, NIVELES, opciones, pedir, intentar, avisar, hoy } from './ui.js';

const CAMPOS_SOLICITUD = { serie: 'Número de serie', marca: 'Marca', modelo: 'Modelo', num_inventario: 'Número de inventario', anio_adquisicion: 'Año de adquisición' };

// Pide corregir un dato de identificación; lo autoriza la Coordinación. Devuelve true si se envió.
export async function solicitarCambio(eq) {
  const d = await pedir(`Solicitar cambio · ${eq.folio}`, `
    <label>Dato <select name="campo">${opciones(CAMPOS_SOLICITUD, 'serie')}</select></label>
    <label>Valor correcto <input name="valor" required></label>
    <label>Motivo <textarea name="motivo" required></textarea></label>`, 'Enviar solicitud');
  if (d) await intentar(() => api.solicitarCambio(eq.id, d.campo, d.valor, d.motivo), 'Solicitud enviada; la revisará Coordinación');
  return !!d;
}

export async function montarInventario(raiz, ctx) {
  const { perfil, central } = ctx;
  const mapaAreas = Object.fromEntries(ctx.areas.map(a => [a.id, a.nombre]));
  const mapaUnidades = Object.fromEntries(ctx.unidades.map(u => [u.clues, u.nombre]));
  const nombreUnidad = Object.fromEntries(ctx.directorio.map(u => [u.clues, u.nombre]));
  const puedeAltas = central || ctx.unidadPropia?.puede_dar_altas;
  const verUnidad = perfil.nivel !== 'unidad';
  const reportaFallas = perfil.nivel === 'unidad' || (central && ctx.departamentos.find(d => d.id === perfil.departamento_id && d.activo)?.funcion !== 'consulta');
  const filtros = {};

  raiz.innerHTML = `
    <div id="aviso-ratificacion"></div>
    <form class="filtros" id="filtros">
      ${verUnidad ? `<label>Unidad <select name="clues">${opciones(mapaUnidades, '', 'Todas')}</select></label>` : ''}
      <label>Área <select name="area_id">${opciones(mapaAreas, '', 'Todas')}</select></label>
      <label>Estado <select name="estado">${opciones(ESTADOS, '', 'Todos')}</select></label>
      <label>Nivel tecnológico <select name="nivel_tecnologico">${opciones(NIVELES, '', 'Todos')}</select></label>
      <label>Criticidad <select name="criticidad">${opciones({ 1: '1', 2: '2', 3: '3' }, '', 'Todas')}</select></label>
      ${central ? `<label>Registros <select name="estado_registro">${opciones({ activo: 'Activos', baja: 'Eliminados' }, 'activo')}</select></label>` : ''}
      <label>Buscar <input name="texto" type="search" placeholder="Folio, equipo, marca, serie…"></label>
      <button type="button" id="descargar" class="secundario">Descargar Excel</button>
      ${puedeAltas ? '<button type="button" id="alta">Dar de alta equipo</button>' : ''}
    </form>
    <p id="conteo" class="sutil"></p>
    <div class="desplazable"><table id="tabla" class="compacta"></table></div>`;

  const leerFiltros = () => {
    for (const k of Object.keys(filtros)) delete filtros[k];
    for (const [k, v] of new FormData($('#filtros', raiz))) if (v) filtros[k] = v;
  };

  let prestamos = {};
  async function cargarPrestamos() {
    const abiertos = await api.listarPrestamos();
    return Object.fromEntries(abiertos.map(p => [p.equipo_id, p]));
  }
  const textoPrestamo = (e) => {
    const p = prestamos[e.id]; if (!p) return '';
    return p.clues_destino === perfil.clues ? `En préstamo de ${nombreUnidad[p.clues_origen] || p.clues_origen}`
      : `Prestado a ${nombreUnidad[p.clues_destino] || p.clues_destino}`;
  };
  const propio = (e) => central || (perfil.nivel === 'unidad' && e.clues === perfil.clues);
  // Prestan y piden la baja: la unidad dueña, la oficina regional (de sus unidades) y Coordinación.
  const regional = perfil.nivel === 'oficina_regional';
  const puedePrestar = (e) => e.estado_registro === 'activo' && (propio(e) || (regional && ctx.unidades.some(u => u.clues === e.clues)));

  async function cargar() {
    leerFiltros();
    const { data, count } = await intentar(() => api.listarEquipos(filtros));
    const costos = central ? await api.costos(data.map(e => e.id)) : {};
    prestamos = await cargarPrestamos();
    $('#conteo', raiz).textContent = `${count} equipo(s)${count > data.length ? `; se muestran los primeros ${data.length}, use los filtros o descargue el Excel` : ''}`;
    // Tabla compacta: cada celda agrupa datos afines en dos renglones. Los textos largos se recortan a la vista;
    // completos están en el globo de ayuda (title) y en el expediente.
    const columnas = [['folio', 'Folio'], ['equipo', 'Equipo'], ['serie', 'Serie / Inventario'], ...(verUnidad ? [['unidad', 'Unidad']] : []), ['area', 'Área'],
      ['estado', 'Estado'], ['nivel', 'Nivel / Crit.'], ...(central ? [['costo', 'Costo']] : []), ['botones', '']];
    $('#tabla', raiz).innerHTML = `<colgroup>${columnas.map(([c]) => `<col class="c-${c}">`).join('')}</colgroup>
      <thead><tr>${columnas.map(([c, t]) => `<th class="c-${c}">${t}</th>`).join('')}</tr></thead><tbody>` +
      data.map(e => {
        const editable = propio(e) && e.estado_registro === 'activo';
        const prestamo = textoPrestamo(e);
        const nombre = e.cat_cnis?.nombre || e.nombre_original, unidad = e.unidades?.nombre ?? nombreUnidad[e.clues];
        const marcaModelo = [e.marca, e.modelo].filter(Boolean).join(' · ');
        const otras = [
          editable && !central && ['solicitar', 'Solicitar cambio'],
          editable && reportaFallas && ['falla', 'Reportar falla'],
          puedePrestar(e) && !prestamos[e.id] && ['prestar', 'Prestar'],
          puedePrestar(e) && ['pedir_sustitucion', 'Pedir sustitución'],
          puedePrestar(e) && e.estado !== 'espera_baja' && ['pedir_baja', 'Comenzar proceso de baja'],
          editable && central && ['eliminar', 'Eliminar', 'peligro'],
          central && e.estado_registro === 'baja' && ['restaurar', 'Restaurar'],
        ].filter(Boolean);
        return `<tr data-id="${e.id}">
        <td class="c-folio">${esc(e.folio)}</td>
        <td class="c-equipo"><div class="dos-renglones" title="${esc(nombre)}">${esc(nombre)}</div>
          <div class="segundo"><span class="recorte" title="${esc(marcaModelo)}">${esc(marcaModelo)}</span>${e.cnis_clave ? '' : '<span class="etiqueta">Pendiente CNIS</span>'}</div>
          ${prestamo ? `<div class="recorte"><span class="etiqueta" title="${esc(prestamo)}">${esc(prestamo)}</span></div>` : ''}</td>
        <td class="c-serie">${e.serie ? `<div class="recorte" title="Serie: ${esc(e.serie)}">${esc(e.serie)}</div>` : '<div class="sutil">Sin serie</div>'}
          ${e.num_inventario ? `<div class="recorte segundo" title="Inventario: ${esc(e.num_inventario)}">Inv. ${esc(e.num_inventario)}</div>` : ''}</td>
        ${verUnidad ? `<td class="c-unidad"><div class="dos-renglones" title="${esc(unidad)}">${esc(unidad)}</div></td>` : ''}
        <td class="c-area">${editable ? `<select data-campo="area_id" aria-label="Área" title="${esc(mapaAreas[e.area_id])}">${opciones(mapaAreas, e.area_id, '—')}</select>` : esc(e.areas?.nombre)}</td>
        <td class="c-estado">${editable ? `<select data-campo="estado" aria-label="Estado">${e.estado === 'por_verificar' ? opciones(ESTADOS_ASIGNABLES, '', 'Por verificar') : opciones(ESTADOS_ASIGNABLES, e.estado)}</select>` : esc(ESTADOS[e.estado])}</td>
        <td class="c-nivel">${esc(NIVELES[e.nivel_tecnologico])}${e.criticidad ? `<div class="segundo">Crit. ${esc(e.criticidad)}</div>` : ''}</td>
        ${central ? `<td class="c-costo">${costos[e.id] != null ? Number(costos[e.id]).toLocaleString('es-MX', { style: 'currency', currency: 'MXN' }) : ''}</td>` : ''}
        <td class="c-botones"><div class="acciones"><button data-accion="expediente" class="secundario">Expediente</button>
          ${otras.length ? `<button type="button" class="secundario" popovertarget="mas-${e.id}" aria-label="Más acciones">Más</button>
          <div popover id="mas-${e.id}" class="menu-acciones">${otras.map(([a, texto, clase = 'secundario']) => `<button data-accion="${a}" class="${clase}">${texto}</button>`).join('')}</div>` : ''}</div></td></tr>`;
      }).join('') + '</tbody>';
    raiz._datos = data;
  }

  $('#filtros', raiz).onchange = cargar;
  $('#filtros', raiz).onsubmit = (e) => { e.preventDefault(); cargar(); };
  let espera; $('#filtros', raiz).oninput = (e) => { if (e.target.name === 'texto') { clearTimeout(espera); espera = setTimeout(cargar, 400); } };

  $('#tabla', raiz).onchange = async (ev) => {
    const campo = ev.target.dataset.campo; if (!campo || (campo === 'estado' && !ev.target.value)) return;
    ev.stopPropagation();
    const id = Number(ev.target.closest('tr').dataset.id);
    const valor = campo === 'area_id' ? (ev.target.value ? Number(ev.target.value) : null) : ev.target.value;
    if (campo === 'area_id') ev.target.title = mapaAreas[valor] ?? '';
    try { await intentar(() => api.actualizarEquipo(id, { [campo]: valor }), 'Cambio guardado'); }
    catch { cargar(); }
  };

  // El menú "Más" se dibuja encima de todo, así que se coloca junto a su botón (arriba si abajo no cabe) y se cierra al desplazarse.
  $('#tabla', raiz).addEventListener('beforetoggle', (ev) => {
    if (ev.newState !== 'open') return;
    const menu = ev.target, b = $(`[popovertarget="${menu.id}"]`, raiz).getBoundingClientRect();
    const arriba = b.bottom + 215 > innerHeight;
    menu.style.right = `${document.documentElement.clientWidth - b.right}px`;
    menu.style.top = arriba ? 'auto' : `${b.bottom + 4}px`;
    menu.style.bottom = arriba ? `${innerHeight - b.top + 4}px` : 'auto';
    // En el siguiente cuadro: un desplazamiento que ya venía en camino al abrirlo no debe cerrarlo.
    requestAnimationFrame(() => document.addEventListener('scroll', () => { if (menu.isConnected) menu.hidePopover(); }, { capture: true, once: true }));
  }, true);

  $('#tabla', raiz).onclick = async (ev) => {
    const accion = ev.target.dataset.accion; if (!accion) return;
    ev.target.closest('[popover]')?.hidePopover?.();
    const id = Number(ev.target.closest('tr').dataset.id);
    const eq = raiz._datos.find(x => x.id === id);
    if (accion === 'expediente') return abrirExpediente(ctx, id);
    if (accion === 'falla') return reportarFalla(ctx, eq);
    if (accion === 'solicitar') {
      await solicitarCambio(eq);
    } else if (accion === 'prestar') {
      const otras = Object.fromEntries(ctx.directorio.filter(u => u.clues !== eq.clues).map(u => [u.clues, u.nombre]));
      const d = await pedir(`Prestar ${eq.folio}`, `
        <label>Unidad que lo recibe <select name="destino" required>${opciones(otras, '', 'Elegir…')}</select></label>
        <label>Motivo <textarea name="motivo" required></textarea></label>`, 'Registrar préstamo');
      if (d) { await intentar(() => api.registrarPrestamo(id, d.destino, d.motivo), 'Préstamo registrado'); cargar(); }
    } else if (accion === 'pedir_sustitucion') {
      if (await pedirEquipo(ctx, { tipo: 'sustitucion', equipo: eq })) cargar();
    } else if (accion === 'pedir_baja') {
      if (await comenzarProceso(ctx, eq)) cargar();
    } else if (accion === 'eliminar' || accion === 'restaurar') {
      // "Eliminar" quita el equipo del inventario de inmediato (queda en la bitácora y se puede restaurar).
      // No es el proceso de baja con dictamen: ese se inicia con "Comenzar proceso de baja" y se sigue en la pestaña Bajas.
      const eliminar = accion === 'eliminar';
      const d = await pedir(`${eliminar ? 'Eliminar del inventario' : 'Restaurar al inventario'} · ${eq.folio}`, `
        ${eliminar ? '<p class="sutil">Úselo para quitar registros equivocados o duplicados. Para dar de baja un equipo con dictamen use <strong>Comenzar proceso de baja</strong>.</p>' : ''}
        <label>Motivo <textarea name="motivo" required></textarea></label>`, eliminar ? 'Eliminar' : 'Restaurar');
      if (d) { await intentar(() => (eliminar ? api.darBaja : api.revertirBaja)(id, d.motivo), eliminar ? 'Equipo eliminado del inventario' : 'Equipo restaurado'); cargar(); }
    }
  };

  // Antes de descargar pregunta si quiere todo el inventario o solo lo que deja el filtro;
  // regiones, Coordinación y administrador pueden además elegir varias unidades.
  $('#descargar', raiz).onclick = async () => {
    leerFiltros();
    const etiquetas = { area_id: ['Área', mapaAreas], estado: ['Estado', ESTADOS], nivel_tecnologico: ['Nivel', NIVELES],
      criticidad: ['Criticidad'], estado_registro: ['Registros', { activo: 'activos', baja: 'eliminados' }], texto: ['Búsqueda'] };
    const descripcion = Object.entries(filtros).filter(([k, v]) => etiquetas[k] && !(k === 'estado_registro' && v === 'activo'))
      .map(([k, v]) => `${etiquetas[k][0]}: ${etiquetas[k][1]?.[v] ?? v}`).join(' · ');
    const hayFiltro = !!descripcion;
    const listaUnidades = verUnidad ? `
      <fieldset><legend>Unidades</legend>
        <p class="sutil">Marque las que quiera incluir. Sin marcar: ${filtros.clues ? 'solo la del filtro' : 'todas las que puede ver'}.</p>
        <input type="search" id="d-buscar-unidad" placeholder="Buscar unidad…" aria-label="Buscar unidad">
        <div class="lista-unidades">${Object.entries(mapaUnidades).map(([c, n]) =>
          `<label class="opcion" data-texto="${esc((c + ' ' + n).toLowerCase())}"><input type="checkbox" name="u_${esc(c)}"${c === filtros.clues ? ' checked' : ''}> ${esc(n)}</label>`).join('')}</div>
      </fieldset>` : '';
    const d = await pedir('Descargar inventario en Excel', `
      <fieldset><legend>¿Qué equipos quiere descargar?</legend>
        <label class="opcion"><input type="radio" name="modo" value="filtro"${hayFiltro ? ' checked' : ''}${hayFiltro ? '' : ' disabled'}>
          <span>Solo los que cumplen el filtro actual<br><span class="sutil">${hayFiltro ? esc(descripcion) : 'No hay filtros aplicados'}</span></span></label>
        <label class="opcion"><input type="radio" name="modo" value="todo"${hayFiltro ? '' : ' checked'}>
          <span>Todos los equipos ${perfil.nivel === 'unidad' ? 'de la unidad' : 'de las unidades elegidas'}</span></label>
      </fieldset>${listaUnidades}`, 'Descargar', (dlg) => {
      const b = $('#d-buscar-unidad', dlg);
      if (b) b.oninput = () => dlg.querySelectorAll('.lista-unidades label').forEach(l => { l.hidden = !l.dataset.texto.includes(b.value.trim().toLowerCase()); });
    });
    if (!d) return;
    const elegidas = Object.keys(d).filter(k => k.startsWith('u_')).map(k => k.slice(2));
    const base = d.modo === 'filtro' ? { ...filtros } : (filtros.clues ? { clues: filtros.clues } : {});
    if (elegidas.length) { delete base.clues; base.varias_clues = elegidas; }
    avisar('Preparando archivo…');
    const filas = await intentar(() => api.todosLosEquipos(base));
    if (!filas.length) return avisar('No hay equipos con esa selección');
    const costos = central ? await api.costos(filas.map(e => e.id)) : {};
    prestamos = await cargarPrestamos();
    const sufijo = elegidas.length === 1 ? elegidas[0] : elegidas.length ? 'varias_unidades' : (base.clues || perfil.clues || 'estatal');
    api.descargarExcel(filas.map(e => ({
      Folio: e.folio, CLUES: e.clues, Unidad: e.unidades?.nombre ?? nombreUnidad[e.clues], Área: e.areas?.nombre, 'Clave CNIS': e.cnis_clave,
      'Nombre CNIS': e.cat_cnis?.nombre, 'Nombre en la unidad': e.nombre_original, Marca: e.marca, Modelo: e.modelo,
      Serie: e.serie, Inventario: e.num_inventario, 'Año adquisición': e.anio_adquisicion, Estado: ESTADOS[e.estado],
      'Nivel tecnológico': NIVELES[e.nivel_tecnologico], Criticidad: e.criticidad, Mantenimiento: e.tipo_mantenimiento, Contrato: e.contrato, Propiedad: PROPIEDAD[e.propiedad] ?? '', Préstamo: textoPrestamo(e),
      ...(central ? { Costo: costos[e.id] ?? '' } : {}),
    })), `inventario_${sufijo}${d.modo === 'filtro' ? '_filtrado' : ''}_${hoy()}.xlsx`);
    avisar(`Se descargaron ${filas.length} equipo(s)`);
  };

  const btnAlta = $('#alta', raiz);
  if (btnAlta) btnAlta.onclick = async () => {
    const unidadesAlta = central ? mapaUnidades : { [perfil.clues]: mapaUnidades[perfil.clues] };
    const d = await pedir('Dar de alta equipo', `
      <label>Unidad <select name="clues" required>${opciones(unidadesAlta, perfil.clues || '', central ? 'Elegir…' : undefined)}</select></label>
      <label>Nombre del equipo <input name="nombre_original" required></label>
      <label>Marca <input name="marca"></label><label>Modelo <input name="modelo"></label>
      <label>Número de serie <input name="serie"></label><label>Número de inventario <input name="num_inventario"></label>
      <label>Área <select name="area_id">${opciones(mapaAreas, '', '—')}</select></label>
      <label>Estado <select name="estado">${opciones(ESTADOS_ASIGNABLES, 'funcional')}</select></label>
      <label>Año de adquisición <input name="anio_adquisicion" type="number" min="1950" max="2100"></label>`, 'Dar de alta');
    if (d) {
      const folio = await intentar(() => api.darAlta({ ...d, area_id: d.area_id ? Number(d.area_id) : null, anio_adquisicion: d.anio_adquisicion ? Number(d.anio_adquisicion) : null }));
      avisar(`Equipo dado de alta con folio ${folio}; queda pendiente de clave CNIS`); cargar();
    }
  };

  // La unidad ve en su pantalla de inicio que tiene una ratificación abierta (si la consulta falla, no estorba).
  if (perfil.nivel === 'unidad') api.resumenRatificaciones().then(([r]) => {
    if (r?.estado !== 'abierta') return;
    const limite = new Date(r.fecha_limite + 'T12:00:00').toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric' });
    $('#aviso-ratificacion', raiz).innerHTML = `<p class="pendientes-envio"><strong>Su inventario está por ratificar.</strong> Lleva ${r.revisados} de ${r.equipos} equipos; la fecha límite es el ${esc(limite)}.
      <button type="button">Ir a Ratificación</button></p>`;
    $('#aviso-ratificacion button', raiz).onclick = () => $('#pestanas [data-vista="ratificacion"]').click();
  }).catch(() => {});

  await cargar();
}
