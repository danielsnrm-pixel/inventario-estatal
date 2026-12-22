import * as api from './api.js';
import { $, esc, opciones, intentar, avisar, hoy } from './ui.js';

// Equipos activos sin clave CNIS (altas de unidades y cargas de inventario). Solo Coordinación y administrador.
// Pueden ser miles: la base filtra y cuenta, y aquí solo llega una página a la vez.
const POR_PAGINA = 100;

export async function montarPendientes(raiz, ctx) {
  if (!ctx.central) { raiz.innerHTML = ''; return; }
  const unidades = Object.fromEntries(ctx.unidades.map(u => [u.clues, u.nombre]));
  raiz.innerHTML = `
    <h2>Equipos pendientes de clave CNIS</h2>
    <form class="filtros" id="p-filtros">
      <label>Unidad <select name="clues">${opciones(unidades, '', 'Todas')}</select></label>
      <label>Buscar <input name="texto" type="search" placeholder="Folio, equipo, marca, serie…"></label>
      <button type="button" id="p-excel" class="secundario">Descargar Excel</button>
    </form>
    <p id="p-resumen" class="sutil" role="status"></p>
    <div class="a-lo-ancho"><table id="tabla-pend"></table></div>
    <div class="filtros" style="margin-top:8px">
      <button type="button" id="p-anterior" class="secundario" disabled>Anterior</button>
      <button type="button" id="p-siguiente" class="secundario" disabled>Siguiente</button>
    </div>`;

  const form = $('#p-filtros', raiz);
  const filtros = () => Object.fromEntries([...new FormData(form)].map(([k, v]) => [k, v.trim()]).filter(([, v]) => v));
  let pagina = 0, consulta = 0;

  async function cargar() {
    const esta = ++consulta, desde = pagina * POR_PAGINA, f = filtros();
    const { data, count } = await intentar(() => api.pendientesCnis(f, { desde, hasta: desde + POR_PAGINA - 1 }));
    if (esta !== consulta) return; // ya se pidió otra cosa mientras respondía
    $('#p-resumen', raiz).textContent = count ? `Equipos ${desde + 1}–${desde + data.length} de ${count.toLocaleString('es-MX')}` :
      Object.keys(f).length ? 'No hay equipos pendientes con esos filtros.' : 'No hay equipos pendientes.';
    $('#p-anterior', raiz).disabled = pagina === 0;
    $('#p-siguiente', raiz).disabled = desde + data.length >= count;
    $('#tabla-pend', raiz).innerHTML = !data.length ? '' :
      '<thead><tr><th>Folio</th><th>Unidad</th><th>Equipo</th><th>Marca</th><th>Modelo</th><th>Serie</th><th>Inventario</th></tr></thead><tbody>' +
      data.map(e => `<tr><td>${esc(e.folio)}</td><td>${esc(unidades[e.clues] || e.clues)}<br><span class="sutil">${esc(e.clues)}</span></td>
        <td class="equipo">${esc(e.nombre_original)}</td><td>${esc(e.marca)}</td><td>${esc(e.modelo)}</td><td>${esc(e.serie)}</td><td>${esc(e.num_inventario)}</td></tr>`).join('') + '</tbody>';
  }
  const desdeElInicio = () => { clearTimeout(espera); pagina = 0; return cargar(); };

  let espera;
  form.onchange = desdeElInicio;
  form.onsubmit = (ev) => { ev.preventDefault(); desdeElInicio(); };
  form.oninput = (ev) => { if (ev.target.name === 'texto') { clearTimeout(espera); espera = setTimeout(desdeElInicio, 400); } };
  const irA = async (p) => { pagina = p; await cargar(); raiz.scrollIntoView(); };
  $('#p-anterior', raiz).onclick = () => irA(Math.max(0, pagina - 1));
  $('#p-siguiente', raiz).onclick = () => irA(pagina + 1);
  $('#p-excel', raiz).onclick = async (ev) => {
    const boton = ev.target; boton.disabled = true;
    try {
      const filas = await intentar(() => api.todosLosPendientesCnis(filtros()));
      if (!filas.length) return avisar('No hay equipos pendientes para descargar');
      api.descargarExcel(filas.map(e => ({ Folio: e.folio, CLUES: e.clues, Unidad: unidades[e.clues] || '', Equipo: e.nombre_original,
        Marca: e.marca, Modelo: e.modelo, Serie: e.serie, Inventario: e.num_inventario })), `pendientes_cnis_${hoy()}.xlsx`, 'Pendientes CNIS');
    } finally { boton.disabled = false; }
  };
  await cargar();
}
