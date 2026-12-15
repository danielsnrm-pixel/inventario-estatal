import * as api from './api.js';
import { abrirExpediente, PROPIEDAD } from './expediente.js';
import { $, esc, ESTADOS, NIVELES, opciones, pedir, intentar, avisar } from './ui.js';

const CAMPOS_SOLICITUD = { serie: 'Número de serie', marca: 'Marca', modelo: 'Modelo', num_inventario: 'Número de inventario', anio_adquisicion: 'Año de adquisición' };

export async function montarInventario(raiz, ctx) {
  const { perfil, central } = ctx;
  const mapaAreas = Object.fromEntries(ctx.areas.map(a => [a.id, a.nombre]));
  const mapaUnidades = Object.fromEntries(ctx.unidades.map(u => [u.clues, u.nombre]));
  const nombreUnidad = Object.fromEntries(ctx.directorio.map(u => [u.clues, u.nombre]));
  const puedeAltas = central || ctx.unidadPropia?.puede_dar_altas;
  const verUnidad = perfil.nivel !== 'unidad';
  const filtros = {};

  raiz.innerHTML = `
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
    <div class="desplazable"><table id="tabla"></table></div>`;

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
    $('#tabla', raiz).innerHTML = `<thead><tr><th>Folio</th>${verUnidad ? '<th>Unidad</th>' : ''}<th>Área</th><th>Equipo</th><th>Marca</th><th>Modelo</th>
      <th>Serie</th><th>Inventario</th><th>Estado</th><th>Nivel</th><th>Criticidad</th>${central ? '<th>Costo</th>' : ''}<th></th></tr></thead><tbody>` +
      data.map(e => {
        const editable = propio(e) && e.estado_registro === 'activo';
        const prestamo = textoPrestamo(e);
        return `<tr data-id="${e.id}">
        <td>${esc(e.folio)}</td>${verUnidad ? `<td>${esc(e.unidades?.nombre ?? nombreUnidad[e.clues])}</td>` : ''}
        <td>${editable ? `<select data-campo="area_id" aria-label="Área">${opciones(mapaAreas, e.area_id, '—')}</select>` : esc(e.areas?.nombre)}</td>
        <td class="equipo">${esc(e.cat_cnis?.nombre || e.nombre_original)}${e.cnis_clave ? '' : '<span class="etiqueta">Pendiente CNIS</span>'}${prestamo ? `<span class="etiqueta">${esc(prestamo)}</span>` : ''}</td>
        <td>${esc(e.marca)}</td><td>${esc(e.modelo)}</td><td>${esc(e.serie)}</td><td>${esc(e.num_inventario)}</td>
        <td>${editable ? `<select data-campo="estado" aria-label="Estado">${opciones(ESTADOS, e.estado)}</select>` : esc(ESTADOS[e.estado])}</td>
        <td>${esc(NIVELES[e.nivel_tecnologico])}</td><td>${esc(e.criticidad)}</td>
        ${central ? `<td>${costos[e.id] != null ? Number(costos[e.id]).toLocaleString('es-MX', { style: 'currency', currency: 'MXN' }) : ''}</td>` : ''}
        <td class="acciones"><button data-accion="expediente" class="secundario">Expediente</button>
          ${editable && !central ? '<button data-accion="solicitar" class="secundario">Solicitar cambio</button>' : ''}
          ${puedePrestar(e) && !prestamos[e.id] ? '<button data-accion="prestar" class="secundario">Prestar</button>' : ''}
          ${puedePrestar(e) && e.estado !== 'espera_baja' ? '<button data-accion="pedir_baja" class="secundario">Solicitar baja</button>' : ''}
          ${editable && central ? '<button data-accion="eliminar" class="peligro">Eliminar</button>' : ''}
          ${central && e.estado_registro === 'baja' ? '<button data-accion="restaurar" class="secundario">Restaurar</button>' : ''}</td></tr>`;
      }).join('') + '</tbody>';
    raiz._datos = data;
  }

  $('#filtros', raiz).onchange = cargar;
  $('#filtros', raiz).onsubmit = (e) => { e.preventDefault(); cargar(); };
  let espera; $('#filtros', raiz).oninput = (e) => { if (e.target.name === 'texto') { clearTimeout(espera); espera = setTimeout(cargar, 400); } };

  $('#tabla', raiz).onchange = async (ev) => {
    const campo = ev.target.dataset.campo; if (!campo) return;
    ev.stopPropagation();
    const id = Number(ev.target.closest('tr').dataset.id);
    const valor = campo === 'area_id' ? (ev.target.value ? Number(ev.target.value) : null) : ev.target.value;
    try { await intentar(() => api.actualizarEquipo(id, { [campo]: valor }), 'Cambio guardado'); }
    catch { cargar(); }
  };

  $('#tabla', raiz).onclick = async (ev) => {
    const accion = ev.target.dataset.accion; if (!accion) return;
    const id = Number(ev.target.closest('tr').dataset.id);
    const eq = raiz._datos.find(x => x.id === id);
    if (accion === 'expediente') return abrirExpediente(ctx, id);
    if (accion === 'solicitar') {
      const d = await pedir(`Solicitar cambio · ${eq.folio}`, `
        <label>Dato <select name="campo">${opciones(CAMPOS_SOLICITUD, 'serie')}</select></label>
        <label>Valor correcto <input name="valor" required></label>
        <label>Motivo <textarea name="motivo" required></textarea></label>`, 'Enviar solicitud');
      if (d) await intentar(() => api.solicitarCambio(id, d.campo, d.valor, d.motivo), 'Solicitud enviada; la revisará Coordinación');
    } else if (accion === 'prestar') {
      const otras = Object.fromEntries(ctx.directorio.filter(u => u.clues !== eq.clues).map(u => [u.clues, u.nombre]));
      const d = await pedir(`Prestar ${eq.folio}`, `
        <label>Unidad que lo recibe <select name="destino" required>${opciones(otras, '', 'Elegir…')}</select></label>
        <label>Motivo <textarea name="motivo" required></textarea></label>`, 'Registrar préstamo');
      if (d) { await intentar(() => api.registrarPrestamo(id, d.destino, d.motivo), 'Préstamo registrado'); cargar(); }
    } else if (accion === 'pedir_baja') {
      const d = await pedir(`Solicitar baja · ${eq.folio}`, `
        <label>Motivo de la baja <textarea name="motivo" required placeholder="Qué le pasa al equipo y por qué ya no debe seguir en uso"></textarea></label>
        <p class="sutil">El equipo pasará a "En espera de baja" y la solicitud se sigue en la pestaña Bajas.</p>`, 'Enviar solicitud');
      if (d) { const folio = await intentar(() => api.solicitarBaja(id, d.motivo)); avisar(`Solicitud ${folio} registrada; siga su avance en la pestaña Bajas`); cargar(); }
    } else if (accion === 'eliminar' || accion === 'restaurar') {
      // "Eliminar" quita el equipo del inventario de inmediato (queda en la bitácora y se puede restaurar).
      // No es el proceso de baja con dictamen: ese se inicia con "Solicitar baja" y se sigue en la pestaña Bajas.
      const eliminar = accion === 'eliminar';
      const d = await pedir(`${eliminar ? 'Eliminar del inventario' : 'Restaurar al inventario'} · ${eq.folio}`, `
        ${eliminar ? '<p class="sutil">Úselo para quitar registros equivocados o duplicados. Para dar de baja un equipo con dictamen use <strong>Solicitar baja</strong>.</p>' : ''}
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
    })), `inventario_${sufijo}${d.modo === 'filtro' ? '_filtrado' : ''}_${new Date().toISOString().slice(0, 10)}.xlsx`);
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
      <label>Estado <select name="estado">${opciones(ESTADOS, 'funcional')}</select></label>
      <label>Año de adquisición <input name="anio_adquisicion" type="number" min="1950" max="2100"></label>`, 'Dar de alta');
    if (d) {
      const folio = await intentar(() => api.darAlta({ ...d, area_id: d.area_id ? Number(d.area_id) : null, anio_adquisicion: d.anio_adquisicion ? Number(d.anio_adquisicion) : null }));
      avisar(`Equipo dado de alta con folio ${folio}; queda pendiente de clave CNIS`); cargar();
    }
  };

  await cargar();
}
