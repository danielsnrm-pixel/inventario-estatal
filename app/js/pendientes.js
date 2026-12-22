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
    <div class="a-lo-ancho"><table id="tabla-pend" class="compacta"></table></div>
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
      '<thead><tr><th class="c-folio">Folio</th><th class="c-equipo">Equipo</th><th class="c-serie">Serie / Inventario</th><th class="c-unidad">Unidad</th></tr></thead><tbody>' +
      data.map(e => {
        const unidad = unidades[e.clues] || e.clues, marcaModelo = [e.marca, e.modelo].filter(Boolean).join(' · ');
        // El nombre completo hace falta para elegir la clave: si algo puede salir recortado, el renglón se puede desplegar (en teléfono no hay globo de ayuda).
        const largo = [[e.nombre_original, 60], [marcaModelo, 40], [e.serie, 16], [e.num_inventario, 12]].some(([v, n]) => (v || '').length > n);
        return `<tr><td class="c-folio">${esc(e.folio)}</td>
        <td class="c-equipo"><div class="dos-renglones" title="${esc(e.nombre_original)}">${esc(e.nombre_original)}</div>
          <div class="segundo"><span class="recorte" title="${esc(marcaModelo)}">${esc(marcaModelo)}</span></div>
          ${largo ? '<button type="button" class="enlace" data-accion="desplegar" aria-expanded="false">Ver completo</button>' : ''}</td>
        <td class="c-serie">${e.serie ? `<div class="recorte" title="Serie: ${esc(e.serie)}">${esc(e.serie)}</div>` : '<div class="sutil">Sin serie</div>'}
          ${e.num_inventario ? `<div class="recorte segundo" title="Inventario: ${esc(e.num_inventario)}">Inv. ${esc(e.num_inventario)}</div>` : ''}</td>
        <td class="c-unidad">${esc(unidad)}<div class="segundo">${esc(e.clues)}</div></td></tr>`;
      }).join('') + '</tbody>';
  }
  const desdeElInicio = () => { clearTimeout(espera); pagina = 0; return cargar(); };

  let espera;
  form.onchange = desdeElInicio;
  form.onsubmit = (ev) => { ev.preventDefault(); desdeElInicio(); };
  form.oninput = (ev) => { if (ev.target.name === 'texto') { clearTimeout(espera); espera = setTimeout(desdeElInicio, 400); } };
  const irA = async (p) => { pagina = p; await cargar(); raiz.scrollIntoView(); };
  $('#tabla-pend', raiz).onclick = (ev) => {
    if (ev.target.dataset.accion !== 'desplegar') return;
    const abierto = ev.target.closest('tr').classList.toggle('completo');
    ev.target.textContent = abierto ? 'Ver menos' : 'Ver completo'; ev.target.setAttribute('aria-expanded', abierto);
  };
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
