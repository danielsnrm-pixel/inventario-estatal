import { esc } from './ui.js';

// Hojas para imprimir o guardar como PDF (impresión del navegador), con el mismo membrete del expediente.
export function imprimirHoja(titulo, archivo, cuerpoHtml, lineas = []) {
  document.getElementById('impresion')?.remove();
  const hoja = document.createElement('div');
  hoja.id = 'impresion';
  hoja.innerHTML = `<header class="membrete"><strong>${esc(titulo)}</strong><span>Plataforma de Inventario Estatal de Equipo Médico</span>
    ${lineas.map(l => `<span>${esc(l)}</span>`).join('')}
    <span>Emitido el ${esc(new Date().toLocaleString('es-MX', { dateStyle: 'long', timeStyle: 'short' }))}</span></header>
    <section class="ficha">${cuerpoHtml}</section>`;
  document.body.append(hoja);
  document.body.classList.add('imprimiendo');
  const limpiar = () => { document.body.classList.remove('imprimiendo'); hoja.remove(); window.removeEventListener('afterprint', limpiar); };
  window.addEventListener('afterprint', limpiar);
  const t = document.title; document.title = archivo;
  window.print();
  document.title = t;
}

export const firmas = (lista) => `<div class="firmas">${lista.map(([nombre, papel]) =>
  `<div><span class="linea"></span>${esc(nombre || '')}<br><span class="sutil">${esc(papel)}</span></div>`).join('')}</div>`;
