import * as api from './api.js';
import { $, esc, opciones, intentar, NIVELES } from './ui.js';

// Buscador del catálogo CNIS de equipo médico. Lo usan todos los niveles;
// el costo de referencia solo lo devuelve la base a Coordinación y administrador.
const CRITICIDAD = { 1: '1 · Soporte de vida', 2: '2 · Diagnóstico o tratamiento', 3: '3 · Apoyo' };
const MAX_FILAS = 300;
// Sin acentos ni mayúsculas, para que "bascula" encuentre "Báscula".
const normal = (v) => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export async function montarBuscadorCnis(raiz, ctx) {
  raiz.innerHTML = `
    <h2>Buscador de claves CNIS</h2>
    <p class="sutil">Catálogo de equipo médico con su nivel tecnológico y criticidad por defecto.</p>
    <div class="filtros">
      <label>Buscar <input id="c-texto" type="search" placeholder="Clave o nombre del equipo" autofocus></label>
      <label>Nivel tecnológico <select id="c-nivel">${opciones(NIVELES, '', 'Todos')}</select></label>
      <label>Criticidad <select id="c-crit">${opciones(CRITICIDAD, '', 'Todas')}</select></label>
      <button type="button" id="c-excel" class="secundario">Descargar Excel</button>
    </div>
    <p id="c-conteo" class="sutil"></p>
    <div style="overflow:auto"><table id="tabla-cnis"></table></div>`;

  const [catalogo, costos] = await Promise.all([
    intentar(() => api.listarCnis()),
    ctx.central ? intentar(() => api.costosCnis()) : Promise.resolve({}),
  ]);
  const indice = catalogo.map(c => ({ ...c, texto: normal(`${c.clave} ${c.nombre} ${c.tipo_bien}`) }));
  const precio = (v) => v == null ? '' : Number(v).toLocaleString('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 });

  const visibles = () => {
    const palabras = normal($('#c-texto', raiz).value).split(/\s+/).filter(Boolean);
    const nivel = $('#c-nivel', raiz).value, crit = $('#c-crit', raiz).value;
    return indice.filter(c => palabras.every(p => c.texto.includes(p))
      && (!nivel || c.nivel_tecnologico === nivel) && (!crit || String(c.criticidad) === crit));
  };
  const pintar = () => {
    const v = visibles();
    $('#c-conteo', raiz).textContent = v.length > MAX_FILAS
      ? `${v.length} claves; se muestran las primeras ${MAX_FILAS}. Afine la búsqueda o descargue el Excel.`
      : `${v.length} ${v.length === 1 ? 'clave' : 'claves'}`;
    $('#tabla-cnis', raiz).innerHTML = v.length === 0 ? '<tr><td class="sutil">Sin resultados.</td></tr>' :
      `<thead><tr><th>Clave</th><th>Nombre</th><th>Tipo de bien</th><th>Nivel tecnológico</th><th>Criticidad</th>${ctx.central ? '<th>Costo de referencia</th>' : ''}</tr></thead><tbody>` +
      v.slice(0, MAX_FILAS).map(c => `<tr><td>${esc(c.clave)}</td><td class="equipo">${esc(c.nombre)}</td><td>${esc(c.tipo_bien)}</td>
        <td>${esc(NIVELES[c.nivel_tecnologico])}</td><td>${esc(CRITICIDAD[c.criticidad])}</td>
        ${ctx.central ? `<td>${esc(precio(costos[c.clave]))}</td>` : ''}</tr>`).join('') + '</tbody>';
  };
  raiz.querySelectorAll('.filtros select, .filtros input').forEach(el => { el.oninput = pintar; });
  $('#c-excel', raiz).onclick = () => api.descargarExcel(visibles().map(c => ({
    Clave: c.clave, Nombre: c.nombre, 'Tipo de bien': c.tipo_bien, 'Nivel tecnológico': NIVELES[c.nivel_tecnologico],
    Criticidad: c.criticidad, ...(ctx.central ? { 'Costo de referencia': costos[c.clave] ?? '' } : {}) })),
    `catalogo_cnis_${new Date().toISOString().slice(0, 10)}.xlsx`);
  pintar();
}
