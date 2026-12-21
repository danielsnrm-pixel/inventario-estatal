import * as api from './api.js';
import { $, esc, opciones, intentar, avisar } from './ui.js';
import { montarUsuarios } from './usuarios.js';
import { montarCatalogos } from './catalogos.js';

const NIVELES_ATENCION = { 'Primer nivel': 'Primer nivel', 'Segundo nivel': 'Segundo nivel', 'Tercer nivel': 'Tercer nivel' };
const COLUMNAS_CARGA = ['clues', 'area', 'area_original', 'nombre_original', 'cnis_clave', 'marca', 'modelo', 'serie',
  'num_inventario', 'estado', 'anio_adquisicion', 'tipo_mantenimiento', 'contrato', 'propiedad', 'costo'];

export async function montarAdmin(raiz, ctx) {
  if (!ctx.central) { raiz.innerHTML = ''; return; }
  raiz.innerHTML = `
    <div id="seccion-usuarios"></div>
    <h2>Permiso de altas por unidad</h2>
    <div class="filtros"><label>Buscar unidad <input id="buscar-unidad" type="search"></label></div>
    <div style="max-height:280px;overflow:auto"><table id="tabla-altas"></table></div>
    <h2>Equipos pendientes de clave CNIS</h2><div class="a-lo-ancho"><table id="tabla-pend"></table></div>
    ${ctx.admin ? `<div id="seccion-catalogos"></div>
      <h2>Importar inventario de una unidad</h2>
      <p class="sutil">Capture los datos de la unidad y la región a la que pertenece; la unidad queda en la lista de esa región.
        Si la CLUES ya existe se actualizan sus datos. El archivo es opcional: sin archivo solo se registra la unidad.
        Si la CLUES está en el catálogo, sus datos se llenan solos.
        <a href="plantillas/plantilla_inventario_unidad.xlsx" download>Plantilla de Excel para las unidades</a></p>
      <form id="form-imp" class="rejilla">
        <label>CLUES <input name="clues" required autocomplete="off" list="lista-clues"></label>
        <datalist id="lista-clues"></datalist>
        <label>Nombre de la unidad <input name="nombre" required></label>
        <label>Centro de salud u hospital <select name="categoria" required>${opciones({ centro_salud: 'Centro de salud', hospital: 'Hospital' }, '', 'Elegir…')}</select></label>
        <label>Tipo (opcional) <input name="tipo" list="lista-tipos" placeholder="Hospital General, Centro de Salud rural…"></label>
        <datalist id="lista-tipos">${[...new Set(ctx.unidades.map(u => u.tipo).filter(Boolean))].map(t => `<option value="${esc(t)}">`).join('')}</datalist>
        <label>Nivel de atención <select name="nivel_atencion">${opciones(NIVELES_ATENCION, '', '—')}</select></label>
        <label>Municipio <input name="municipio"></label>
        <label>Oficina regional <select name="oficina_id" required>${opciones(Object.fromEntries(ctx.oficinas.map(o => [o.id, o.nombre])), '', 'Elegir…')}</select></label>
        <label>Inventario (.xlsx, opcional) <input type="file" name="archivo" id="archivo" accept=".xlsx"></label>
        <p id="nota-unidad" class="sutil"></p>
        <div><button type="submit" id="importar">Registrar unidad e importar</button></div>
      </form>
      <p id="resultado-imp"></p>` : ''}`;

  const pintarUnidades = () => {
    const t = $('#buscar-unidad', raiz).value.toLowerCase();
    $('#tabla-altas', raiz).innerHTML = '<thead><tr><th>CLUES</th><th>Unidad</th><th>Puede dar altas</th></tr></thead><tbody>' +
      ctx.unidades.filter(u => !t || u.nombre.toLowerCase().includes(t) || u.clues.toLowerCase().includes(t)).map(u =>
        `<tr><td>${esc(u.clues)}</td><td>${esc(u.nombre)}</td>
         <td><input type="checkbox" data-clues="${esc(u.clues)}" aria-label="Altas ${esc(u.nombre)}" ${u.puede_dar_altas ? 'checked' : ''}></td></tr>`).join('') + '</tbody>';
  };
  $('#buscar-unidad', raiz).oninput = pintarUnidades;
  $('#tabla-altas', raiz).onchange = async (ev) => {
    const clues = ev.target.dataset.clues; if (!clues) return;
    try {
      await intentar(() => api.habilitarAltas(clues, ev.target.checked), ev.target.checked ? 'Altas habilitadas' : 'Altas retiradas');
      ctx.unidades.find(u => u.clues === clues).puede_dar_altas = ev.target.checked;
    } catch { ev.target.checked = !ev.target.checked; }
  };
  pintarUnidades();
  await montarUsuarios($('#seccion-usuarios', raiz), ctx);

  const pend = await intentar(() => api.pendientesCnis());
  $('#tabla-pend', raiz).innerHTML = pend.length === 0 ? '<tr><td class="sutil">No hay equipos pendientes.</td></tr>' :
    '<thead><tr><th>Folio</th><th>CLUES</th><th>Equipo</th><th>Marca</th><th>Modelo</th><th>Serie</th></tr></thead><tbody>' +
    pend.map(e => `<tr><td>${esc(e.folio)}</td><td>${esc(e.clues)}</td><td>${esc(e.nombre_original)}</td><td>${esc(e.marca)}</td><td>${esc(e.modelo)}</td><td>${esc(e.serie)}</td></tr>`).join('') + '</tbody>';

  const form = $('#form-imp', raiz);
  if (!form) return;
  // Catálogo de CLUES de referencia: sugiere y llena los datos de unidades aún no registradas.
  let catalogo = [];
  const pintarListaClues = () => {
    const vistas = new Set(ctx.unidades.map(u => u.clues));
    $('#lista-clues', raiz).innerHTML = [...ctx.unidades, ...catalogo.filter(c => !vistas.has(c.clues))]
      .map(u => `<option value="${esc(u.clues)}">${esc(u.nombre)}</option>`).join('');
  };
  const cargarCatClues = async () => { try { catalogo = await api.catClues(); } catch { catalogo = []; } pintarListaClues(); };
  await montarCatalogos($('#seccion-catalogos', raiz), async (tipo) => {
    if (tipo === 'regiones') {
      Object.assign(ctx, await api.catalogos());
      form.oficina_id.innerHTML = opciones(Object.fromEntries(ctx.oficinas.map(o => [o.id, o.nombre])), '', 'Elegir…');
    }
    if (tipo === 'clues') await cargarCatClues();
  });
  await cargarCatClues();
  const region = (id) => ctx.oficinas.find(o => o.id === Number(id))?.nombre;
  const existente = () => ctx.unidades.find(u => u.clues === form.clues.value.replace(/\s/g, '').toUpperCase());
  const actualizarNota = () => {
    const u = existente();
    let nota = u ? `Unidad ya registrada en la región ${region(u.oficina_id)}; se actualizarán sus datos.` : '';
    if (u && form.oficina_id.value && Number(form.oficina_id.value) !== u.oficina_id) {
      nota += ` Se moverá a la región ${region(form.oficina_id.value)}.`;
    }
    $('#nota-unidad', raiz).textContent = nota;
  };
  form.clues.onchange = () => {
    const u = existente();
    const c = !u && catalogo.find(x => x.clues === form.clues.value.replace(/\s/g, '').toUpperCase());
    if (u) {
      form.nombre.value = u.nombre; form.categoria.value = u.es_hospital ? 'hospital' : 'centro_salud';
      form.tipo.value = u.tipo || ''; form.nivel_atencion.value = u.nivel_atencion || '';
      form.municipio.value = u.municipio || ''; form.oficina_id.value = u.oficina_id;
    } else if (c) {
      form.nombre.value = c.nombre; form.categoria.value = c.categoria || ''; form.tipo.value = c.tipo || '';
      form.nivel_atencion.value = c.nivel_atencion || ''; form.municipio.value = c.municipio || ''; form.oficina_id.value = c.oficina_id || '';
    }
    actualizarNota();
  };
  form.oficina_id.onchange = actualizarNota;

  form.onsubmit = async (ev) => {
    ev.preventDefault();
    const boton = $('#importar', raiz);
    if (boton.disabled) return;
    boton.disabled = true; // un doble clic importaría dos veces
    try { await importar(); } finally { boton.disabled = false; }
  };
  async function importar() {
    const d = Object.fromEntries(new FormData(form));
    const unidad = { clues: d.clues, nombre: d.nombre, categoria: d.categoria, tipo: d.tipo, nivel_atencion: d.nivel_atencion,
      municipio: d.municipio, oficina_id: Number(d.oficina_id) };
    const f = form.archivo.files[0];
    let r, renglones = [];
    if (!f) {
      r = await intentar(() => api.registrarUnidad(unidad));
    } else {
      const libro = window.XLSX.read(await f.arrayBuffer());
      const filas = window.XLSX.utils.sheet_to_json(libro.Sheets[libro.SheetNames[0]], { defval: null, raw: false });
      const faltan = ['nombre_original', 'estado'].filter(c => filas.length && !(c in filas[0]));
      if (!filas.length || faltan.length) { avisar(`El archivo no tiene el formato de carga${faltan.length ? ': faltan ' + faltan.join(', ') : ''}`); return; }
      renglones = filas.map(x => x.__rowNum__ + 1); // número real de renglón en Excel
      const limpias = filas.map(x => Object.fromEntries(COLUMNAS_CARGA.filter(c => x[c] != null && String(x[c]).trim() !== '').map(c => [c, c === 'costo' ? String(x[c]).replace(/[$,\s]/g, '') : String(x[c]).trim()])));
      r = await intentar(() => api.importarInventarioUnidad(unidad, f.name, limpias));
    }
    const nombreRegion = region(unidad.oficina_id);
    let html = `<strong>${esc(r.clues)}</strong> ${r.nueva ? 'registrada' : 'actualizada'} en la región ${esc(nombreRegion)}` +
      (r.oficina_anterior ? ` (antes en ${esc(region(r.oficina_anterior))})` : '') + '.';
    const imp = r.importacion;
    if (imp) html += ` Inventario: ${imp.aceptados} aceptado(s), ${imp.rechazados} rechazado(s)` +
      (imp.rechazos.length ? '<ul>' + imp.rechazos.map(x => `<li>Renglón ${renglones[x.fila - 1]}: ${esc(x.motivo)}</li>`).join('') + '</ul>' : '');
    // Primero se limpia: si se limpiara al final, borraría lo que ya se esté capturando de la siguiente unidad.
    form.reset(); $('#nota-unidad', raiz).textContent = '';
    $('#resultado-imp', raiz).innerHTML = html;
    Object.assign(ctx, await api.catalogos());
    pintarListaClues();
  }
}
