import * as api from './api.js';
import { $, esc, intentar } from './ui.js';
import { montarVales } from './vales.js';

export async function montarPrestamos(raiz, ctx) {
  const nombre = Object.fromEntries(ctx.directorio.map(u => [u.clues, u.nombre]));
  raiz.innerHTML = '<h2>Préstamos abiertos</h2><div class="a-lo-ancho"><table id="tabla-pre"></table></div><div id="vales"></div>';
  async function cargar() {
    const filas = await intentar(() => api.listarPrestamos());
    $('#tabla-pre', raiz).innerHTML = filas.length === 0 ? '<tr><td class="sutil">No hay préstamos abiertos.</td></tr>' :
      '<thead><tr><th>Equipo</th><th>Presta</th><th>Recibe</th><th>Desde</th><th>Motivo</th><th></th></tr></thead><tbody>' +
      filas.map(p => `<tr data-id="${p.id}"><td>${esc(p.equipos?.folio)} · ${esc(p.equipos?.nombre_original)}</td>
        <td>${esc(nombre[p.clues_origen])}</td><td>${esc(nombre[p.clues_destino])}</td><td>${esc(p.prestado_en)}</td><td class="motivo">${esc(p.motivo)}</td>
        <td>${ctx.central || p.clues_origen === ctx.perfil.clues || (ctx.perfil.nivel === 'oficina_regional' && ctx.unidades.some(u => u.clues === p.clues_origen)) ? '<button data-accion="devolver" class="secundario">Registrar devolución</button>' : ''}</td></tr>`).join('') + '</tbody>';
  }
  $('#tabla-pre', raiz).onclick = async (ev) => {
    if (ev.target.dataset.accion !== 'devolver') return;
    await intentar(() => api.registrarDevolucion(Number(ev.target.closest('tr').dataset.id)), 'Devolución registrada');
    cargar();
  };
  await cargar();
  await montarVales($('#vales', raiz), ctx);
}
