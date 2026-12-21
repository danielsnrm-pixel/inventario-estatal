import * as api from './api.js';
import { $, esc, opciones, intentar } from './ui.js';
import { montarUsuarios } from './usuarios.js';

// Lista de unidades por región. La base ya filtra: la oficina regional recibe solo sus unidades;
// Coordinación y administrador reciben todas.
export async function montarUnidades(raiz, ctx) {
  const { central } = ctx;
  const regionesVisibles = central ? ctx.oficinas : ctx.oficinas.filter(o => o.id === ctx.perfil.oficina_id);
  raiz.innerHTML = `
    <h2>Avance de registro por región</h2>
    <p class="sutil">Las unidades se agregan a su región al importar su inventario.${central ? ' Capture cuántos centros de salud y hospitales supervisa cada región para ver el avance.' : ''}</p>
    <div class="a-lo-ancho"><table id="tabla-regiones"></table></div>
    <h2>Unidades registradas</h2>
    <div class="filtros">
      ${central ? `<label>Región <select id="f-region">${opciones(Object.fromEntries(ctx.oficinas.map(o => [o.id, o.nombre])), '', 'Todas')}</select></label>` : ''}
      <label>Tipo <select id="f-tipo">${opciones({ centro_salud: 'Centros de salud', hospital: 'Hospitales' }, '', 'Todos')}</select></label>
      <label>Buscar <input id="f-texto" type="search" placeholder="CLUES, nombre o municipio"></label>
    </div>
    <p id="conteo-unidades" class="sutil"></p>
    <div class="desplazable"><table id="tabla-unidades"></table></div>
    ${central ? '' : '<div id="usuarios-region"></div>'}`;

  const filas = await intentar(() => api.resumenUnidades());

  const pintarRegiones = () => {
    const cuenta = (id, hosp) => filas.filter(u => u.oficina_id === id && u.es_hospital === hosp).length;
    const celda = (o, campo, hosp) => {
      const esperados = o[campo];
      const n = cuenta(o.id, hosp);
      const meta = central
        ? `<input type="number" min="0" style="width:72px" data-oficina="${o.id}" data-campo="${campo}" value="${esperados ?? ''}" aria-label="${hosp ? 'Hospitales' : 'Centros de salud'} esperados ${esc(o.nombre)}">`
        : (esperados ?? '—');
      return `<td>${n} de ${meta}</td>`;
    };
    $('#tabla-regiones', raiz).innerHTML = '<thead><tr><th>Región</th><th>Centros de salud registrados</th><th>Hospitales registrados</th></tr></thead><tbody>' +
      regionesVisibles.map(o => `<tr><td>${esc(o.nombre)}</td>${celda(o, 'centros_salud_esperados', false)}${celda(o, 'hospitales_esperados', true)}</tr>`).join('') + '</tbody>';
  };

  const pintarUnidades = () => {
    const region = $('#f-region', raiz)?.value, tipo = $('#f-tipo', raiz).value, t = $('#f-texto', raiz).value.toLowerCase();
    const vis = filas.filter(u => (!region || String(u.oficina_id) === region)
      && (!tipo || u.es_hospital === (tipo === 'hospital'))
      && (!t || [u.clues, u.nombre, u.municipio].some(x => String(x ?? '').toLowerCase().includes(t))));
    $('#conteo-unidades', raiz).textContent = `${vis.length} unidad(es)`;
    $('#tabla-unidades', raiz).innerHTML = vis.length === 0 ? '<tr><td class="sutil">Aún no hay unidades registradas.</td></tr>' :
      `<thead><tr><th>CLUES</th><th>Unidad</th><th>Tipo</th><th>Nivel</th><th>Municipio</th>${central ? '<th>Región</th>' : ''}<th>Equipos</th></tr></thead><tbody>` +
      vis.map(u => `<tr><td>${esc(u.clues)}</td><td>${esc(u.nombre)}</td><td>${esc(u.tipo || (u.es_hospital ? 'Hospital' : 'Centro de salud'))}</td>
        <td>${esc(u.nivel_atencion)}</td><td>${esc(u.municipio)}</td>${central ? `<td>${esc(u.oficina)}</td>` : ''}<td>${u.equipos}</td></tr>`).join('') + '</tbody>';
  };

  if (central) $('#tabla-regiones', raiz).onchange = async (ev) => {
    const { oficina, campo } = ev.target.dataset; if (!oficina) return;
    const valor = ev.target.value === '' ? null : Number(ev.target.value);
    await intentar(() => api.actualizarOficina(Number(oficina), { [campo]: valor }), 'Guardado');
    ctx.oficinas.find(o => o.id === Number(oficina))[campo] = valor;
  };
  raiz.querySelectorAll('.filtros select, .filtros input').forEach(el => { el.oninput = pintarUnidades; });
  pintarRegiones();
  pintarUnidades();
  if (!central) await montarUsuarios($('#usuarios-region', raiz), ctx);
}
