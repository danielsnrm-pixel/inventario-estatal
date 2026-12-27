// Utilidades de interfaz compartidas.
import { prepararVentana } from './ayuda.js';
export const $ = (sel, raiz = document) => raiz.querySelector(sel);
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const ESTADOS = { funcional: 'Funcional', no_funcional: 'No funcional', espera_baja: 'En espera de baja', por_verificar: 'Por verificar' };
// Estados que se pueden asignar a mano: "Por verificar" solo lo pone la importación cuando el archivo no trae estado.
export const ESTADOS_ASIGNABLES = { funcional: 'Funcional', no_funcional: 'No funcional', espera_baja: 'En espera de baja' };
export const NIVELES = { alta: 'Alta', mediana: 'Mediana', baja: 'Baja', mediana_baja: 'Mediana/baja' };
// Fecha AAAA-MM-DD en la hora local (toISOString usa la hora universal: después de las 6 pm daba el día siguiente).
export const fechaLocal = (v = new Date()) => new Date(v).toLocaleDateString('en-CA');
export const hoy = () => fechaLocal();
export const opciones = (mapa, actual, vacio) =>
  (vacio !== undefined ? `<option value="">${esc(vacio)}</option>` : '') +
  Object.entries(mapa).map(([v, t]) => `<option value="${esc(v)}"${String(v) === String(actual ?? '') ? ' selected' : ''}>${esc(t)}</option>`).join('');

export function avisar(texto) {
  const a = $('#aviso'); a.textContent = texto; a.classList.add('visible');
  clearTimeout(avisar.t); avisar.t = setTimeout(() => a.classList.remove('visible'), 3500);
}

// Muestra un formulario modal y resuelve con sus valores, o null si se cancela.
export function pedir(titulo, camposHtml, textoBoton = 'Guardar', alAbrir) {
  return new Promise((resolver) => {
    const d = document.createElement('dialog');
    d.innerHTML = `<form method="dialog"><h2>${esc(titulo)}</h2>${camposHtml}
      <div class="acciones"><button value="ok">${esc(textoBoton)}</button>
      <button value="cancelar" class="secundario" formnovalidate>Cancelar</button></div></form>`;
    document.body.append(d);
    d.addEventListener('close', () => {
      const ok = d.returnValue === 'ok';
      const datos = Object.fromEntries(new FormData(d.querySelector('form')));
      d.remove();
      resolver(ok ? datos : null);
    });
    if (alAbrir) alAbrir(d);
    prepararVentana(d);
    d.showModal();
  });
}

export async function intentar(fn, exito) {
  try { const r = await fn(); if (exito) avisar(exito); return r; }
  catch (e) { avisar(e.message); throw e; }
}
