import { $ } from './ui.js';
import { montarBuscadorCnis } from './cnis.js';
import { montarFallas } from './fallas.js';
import { montarValidacion } from './validacion.js';

// Pestaña Herramientas: reúne herramientas de apoyo que usan la misma base y los mismos permisos.
const HERRAMIENTAS = [
  { id: 'cnis', nombre: 'Buscador CNIS', montar: montarBuscadorCnis },
  { id: 'fallas', nombre: 'Reportes de falla', montar: montarFallas },
  { id: 'validacion', nombre: 'Validación de inventarios', montar: montarValidacion },
];

export async function montarHerramientas(raiz, ctx) {
  raiz.innerHTML = `<nav id="sub-herramientas" class="subnav">
      ${HERRAMIENTAS.map((h, i) => `<button data-herramienta="${h.id}"${i === 0 ? ' class="activa"' : ''}>${h.nombre}</button>`).join('')}
    </nav><div id="herramienta"></div>`;
  const abrir = (id) => {
    raiz.querySelectorAll('#sub-herramientas button').forEach(b => b.classList.toggle('activa', b.dataset.herramienta === id));
    // Caja nueva en cada apertura: si la herramienta anterior termina de cargar tarde, no pinta encima de esta.
    const caja = document.createElement('div');
    caja.id = 'herramienta';
    $('#herramienta', raiz).replaceWith(caja);
    return HERRAMIENTAS.find(h => h.id === id).montar(caja, ctx);
  };
  $('#sub-herramientas', raiz).onclick = (e) => { if (e.target.dataset.herramienta) abrir(e.target.dataset.herramienta); };
  await abrir(HERRAMIENTAS[0].id);
}
