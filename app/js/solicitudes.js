import * as api from './api.js';
import { $, esc, opciones, pedir, intentar, fechaLocal } from './ui.js';

const ESTADOS_SOL = { pendiente: 'Pendientes', autorizada: 'Autorizadas', rechazada: 'Rechazadas' };

export async function montarSolicitudes(raiz, ctx) {
  raiz.innerHTML = `<p class="sutil">Correcciones a los datos de un equipo (serie, marca, modelo, inventario o año). Para pedir equipo use la pestaña <strong>Necesidades</strong>.</p>
    <div class="filtros"><label>Mostrar <select id="estado-sol">${opciones(ESTADOS_SOL, 'pendiente')}</select></label></div>
    <div class="a-lo-ancho"><table id="tabla-sol"></table></div>`;
  async function cargar() {
    const estado = $('#estado-sol', raiz).value;
    const filas = await intentar(() => api.listarSolicitudes(estado));
    $('#tabla-sol', raiz).innerHTML = filas.length === 0 ? '<tr><td class="sutil">No hay solicitudes.</td></tr>' :
      `<thead><tr><th>Equipo</th><th>Dato</th><th>Actual</th><th>Nuevo</th><th>Motivo</th><th>Fecha</th><th>${estado === 'pendiente' ? '' : 'Comentario'}</th></tr></thead><tbody>` +
      filas.map(s => `<tr data-id="${s.id}"><td>${esc(s.equipos?.folio)} · ${esc(s.equipos?.nombre_original)}</td><td>${esc(s.campo)}</td>
        <td>${esc(s.valor_actual)}</td><td>${esc(s.valor_nuevo)}</td><td class="motivo">${esc(s.motivo)}</td><td>${s.solicitada_en ? fechaLocal(s.solicitada_en) : ''}</td>
        <td class="acciones">${estado === 'pendiente' && ctx.central
          ? '<button data-accion="autorizar">Autorizar</button><button data-accion="rechazar" class="peligro">Rechazar</button>'
          : esc(s.comentario)}</td></tr>`).join('') + '</tbody>';
  }
  $('#estado-sol', raiz).onchange = cargar;
  $('#tabla-sol', raiz).onclick = async (ev) => {
    const accion = ev.target.dataset.accion; if (!accion) return;
    const id = Number(ev.target.closest('tr').dataset.id);
    const d = await pedir(accion === 'autorizar' ? 'Autorizar cambio' : 'Rechazar cambio',
      `<label>Comentario <textarea name="comentario" ${accion === 'rechazar' ? 'required' : ''}></textarea></label>`,
      accion === 'autorizar' ? 'Autorizar' : 'Rechazar');
    if (!d) return;
    await intentar(() => api.resolverSolicitud(id, accion === 'autorizar', d.comentario || null),
      accion === 'autorizar' ? 'Cambio autorizado y aplicado' : 'Solicitud rechazada');
    cargar();
  };
  await cargar();
}
