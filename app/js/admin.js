import * as api from './api.js';
import { $, esc, intentar, avisar } from './ui.js';

const COLUMNAS_CARGA = ['clues', 'area', 'area_original', 'nombre_original', 'cnis_clave', 'marca', 'modelo', 'serie',
  'num_inventario', 'estado', 'anio_adquisicion', 'tipo_mantenimiento', 'contrato', 'costo'];

export async function montarAdmin(raiz, ctx) {
  if (!ctx.central) { raiz.innerHTML = ''; return; }
  raiz.innerHTML = `
    <h2>Permiso de altas por unidad</h2>
    <div class="filtros"><label>Buscar unidad <input id="buscar-unidad" type="search"></label></div>
    <div style="max-height:280px;overflow:auto"><table id="tabla-altas"></table></div>
    <h2>Equipos pendientes de clave CNIS</h2><table id="tabla-pend"></table>
    ${ctx.admin ? `<h2>Importar inventario</h2>
      <p class="sutil">Archivo .xlsx con el formato de carga (primera hoja, encabezados en la primera fila).</p>
      <input type="file" id="archivo" accept=".xlsx"><p id="resultado-imp"></p>` : ''}`;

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

  const pend = await intentar(() => api.pendientesCnis());
  $('#tabla-pend', raiz).innerHTML = pend.length === 0 ? '<tr><td class="sutil">No hay equipos pendientes.</td></tr>' :
    '<thead><tr><th>Folio</th><th>CLUES</th><th>Equipo</th><th>Marca</th><th>Modelo</th><th>Serie</th></tr></thead><tbody>' +
    pend.map(e => `<tr><td>${esc(e.folio)}</td><td>${esc(e.clues)}</td><td>${esc(e.nombre_original)}</td><td>${esc(e.marca)}</td><td>${esc(e.modelo)}</td><td>${esc(e.serie)}</td></tr>`).join('') + '</tbody>';

  const archivo = $('#archivo', raiz);
  if (archivo) archivo.onchange = async () => {
    const f = archivo.files[0]; if (!f) return;
    const libro = window.XLSX.read(await f.arrayBuffer());
    const filas = window.XLSX.utils.sheet_to_json(libro.Sheets[libro.SheetNames[0]], { defval: null, raw: false });
    const faltan = COLUMNAS_CARGA.slice(0, 1).concat(['nombre_original', 'estado']).filter(c => filas.length && !(c in filas[0]));
    if (!filas.length || faltan.length) { avisar(`El archivo no tiene el formato de carga${faltan.length ? ': faltan ' + faltan.join(', ') : ''}`); return; }
    const renglones = filas.map(r => r.__rowNum__ + 1); // número real de renglón en Excel
    const limpias = filas.map(r => Object.fromEntries(COLUMNAS_CARGA.filter(c => r[c] !== null && r[c] !== '').map(c => [c, c === 'costo' ? String(r[c]).replace(/[$,\s]/g, '') : String(r[c]).trim()])));
    const r = await intentar(() => api.importarEquipos(f.name, limpias));
    $('#resultado-imp', raiz).innerHTML = `${r.aceptados} aceptado(s), ${r.rechazados} rechazado(s)` +
      (r.rechazos.length ? '<ul>' + r.rechazos.map(x => `<li>Renglón ${renglones[x.fila - 1]}: ${esc(x.motivo)}</li>`).join('') + '</ul>' : '');
    archivo.value = '';
  };
}
