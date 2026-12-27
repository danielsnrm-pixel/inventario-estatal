// Mensajes de ayuda (v1.18.0): textos cortos que explican botones, filtros, columnas, cifras y etiquetas.
//  - Con mouse: al dejar el cursor un momento encima. Con teclado: al llegar con Tab.
//  - En teléfono (o en cualquier equipo): botón "Ayuda"; mientras está activo, un toque explica en vez de ejecutar.
// Los textos están en ayuda_textos.js y se buscan por el texto que se ve en pantalla, así que las demás pantallas no
// saben de la ayuda. Si se cambia el nombre de un botón o campo hay que cambiar su clave (una prueba lo revisa).
import { TEXTOS } from './ayuda_textos.js';

const ESPERA_MOUSE = 600, ESPERA_TECLADO = 500;
const CONTROLES = 'button, label:not(.opcion), td select[aria-label]';
const EXPLICABLES = `${CONTROLES}, th, .cifra, .resumen > div, .etiqueta`;
let nivel = 'unidad', globo, espera, actual = null, modo = null, conTab = false;

// La bitácora agrega sus textos al abrirse: no viajan en el archivo que cargan los demás niveles.
export const agregarTextos = (pantalla, textos) => { TEXTOS[pantalla] = textos; };

// ---- Qué texto le toca a cada elemento ----
function nombreDe(el) {
  if (el.matches('.cifra')) return el.querySelector('.sutil')?.textContent.trim() ?? '';
  if (el.matches('.resumen > div')) return el.querySelector('span')?.textContent.trim() ?? '';
  if (el.matches('label')) return [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join(' ').replace(/\s+/g, ' ').trim();
  if (el.id === 'avisos') return 'Avisos';
  if (el.dataset.ficha) return 'Abrir la ficha';
  return (el.getAttribute('aria-label') || el.textContent).replace(/\s+/g, ' ').trim();
}
function buscar(textos, nombre) {
  if (!textos) return undefined;
  const claves = [nombre, nombre.replace(/\d+/g, 'N')];
  for (const c of claves) if (Object.hasOwn(textos, c)) return textos[c];
  // Claves que terminan en … valen para lo que empiece igual ("Prestado a …").
  const c = Object.keys(textos).find(k => k.endsWith('…') && nombre.startsWith(k.slice(0, -1)));
  return c && textos[c];
}
// Pantallas donde buscar, de la más particular a la general.
function pantallas(el) {
  if (el.closest('header')) return ['pestanas'];
  const etiquetas = el.matches('.etiqueta') ? ['etiquetas'] : [];
  const ventana = el.closest('dialog');
  if (ventana) {
    const titulo = ventana.querySelector('h2')?.textContent.trim() ?? '';
    const propias = Object.keys(TEXTOS).filter(k => k.startsWith('ventana:') && titulo.startsWith(k.slice(8))).sort((a, b) => b.length - a.length);
    // Las ventanas no usan los textos de la pantalla de atrás: ahí "Estado" es un filtro y aquí un dato por llenar.
    return [...etiquetas, ...propias, 'ventanas', 'general'];
  }
  const vista = el.closest('.vista');
  if (!vista) return [];
  const id = vista.id.replace('vista-', '');
  const subs = [...vista.querySelectorAll('.subnav button.activa')].map(b => `${id}/${b.textContent.trim()}`).reverse();
  // Sin conexión no hay sub-pestañas: solo está la validación.
  if (id === 'herramientas' && !subs.length) subs.push('herramientas/Validación de inventarios');
  return [...etiquetas, ...subs, id, 'general'];
}
export function textoDe(el) {
  const nombre = nombreDe(el);
  if (!nombre) return '';
  for (const p of pantallas(el)) {
    const t = buscar(TEXTOS[p], nombre);
    if (t) return typeof t === 'string' ? t : t[nivel] ?? '';
  }
  return '';
}

// ---- El globo ----
function ocultar() {
  clearTimeout(espera);
  if (!actual) return;
  actual.removeAttribute('aria-describedby');
  actual.classList.remove('explicando');
  actual = null;
  globo.hidePopover();
}
function mostrar(el, texto) {
  ocultar();
  if (!texto || !el.isConnected) return;
  const enfocable = el.matches('label') ? el.querySelector('input, select, textarea') ?? el : el;
  globo.textContent = texto;
  // Un popover se dibuja encima de todo, también de las ventanas abiertas.
  globo.showPopover();
  const r = el.getBoundingClientRect(), g = globo.getBoundingClientRect(), margen = 8;
  let izquierda = Math.max(margen, Math.min(r.left, document.documentElement.clientWidth - g.width - margen));
  let arriba = r.bottom + 6 + g.height <= innerHeight - margen ? r.bottom + 6 : Math.max(margen, r.top - g.height - 6);
  // En el menú "Más" va a un lado, si cabe, para no tapar las demás opciones.
  const menu = el.closest('.menu-acciones')?.getBoundingClientRect();
  if (menu && menu.left - g.width - 6 >= margen) { izquierda = menu.left - g.width - 6; arriba = Math.max(margen, Math.min(r.top, innerHeight - g.height - margen)); }
  globo.style.left = `${izquierda}px`;
  globo.style.top = `${arriba}px`;
  actual = enfocable;
  enfocable.setAttribute('aria-describedby', 'ayuda-globo');
  if (modo) enfocable.classList.add('explicando');
}
function programar(el, ms) {
  clearTimeout(espera);
  espera = setTimeout(() => { if (el.isConnected) mostrar(el, textoDe(el)); }, ms);
}

// ---- Modo ayuda: un toque explica en vez de ejecutar ----
function entrar(raiz, boton) {
  ocultar();
  const barra = document.createElement('p');
  barra.className = 'ayuda-barra';
  barra.setAttribute('role', 'status');
  barra.innerHTML = '<span><strong>Ayuda activada.</strong> Elija lo que quiera entender. No se cambia nada.</span> <button type="button" class="ayuda-boton">Terminar</button>';
  if (raiz.matches('dialog')) raiz.querySelector('h2').after(barra); else document.body.append(barra);
  // Columnas, cifras y etiquetas no reciben el teclado: mientras dura la ayuda, sí.
  const marcados = [...raiz.querySelectorAll(EXPLICABLES)].filter(e => textoDe(e));
  const prestados = marcados.filter(e => !e.matches(CONTROLES) && !e.hasAttribute('tabindex'));
  marcados.forEach(e => e.classList.add('con-ayuda'));
  prestados.forEach(e => { e.tabIndex = 0; });
  document.body.classList.add('modo-ayuda');
  boton.setAttribute('aria-pressed', 'true');
  modo = { raiz, boton, barra, marcados, prestados };
}
function salir() {
  if (!modo) return;
  ocultar();
  const { boton, barra, marcados, prestados } = modo;
  modo = null;
  barra.remove();
  marcados.forEach(e => e.classList.remove('con-ayuda'));
  prestados.forEach(e => e.removeAttribute('tabindex'));
  document.body.classList.remove('modo-ayuda');
  boton.setAttribute('aria-pressed', 'false');
}
// Durante la ayuda los controles no reciben el toque (css: pointer-events), así ninguna lista ni calendario se abre;
// el elemento se busca por su lugar en la pantalla. "arriba" descarta lo que quedó tapado por otra cosa.
function enPunto(x, y) {
  const arriba = document.elementFromPoint(x, y);
  if (!arriba) return null;
  const area = (r) => r.width * r.height;
  const candidatos = [...modo.raiz.querySelectorAll(EXPLICABLES)].map(el => ({ el, r: el.getBoundingClientRect() }))
    .filter(({ el, r }) => r.width && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom && (el.contains(arriba) || arriba.contains(el)))
    .sort((a, b) => area(a.r) - area(b.r)).map(c => c.el);
  return candidatos.find(textoDe) ?? candidatos.find(e => e.matches(CONTROLES)) ?? null;
}
function explicar(el) {
  if (el) mostrar(el, textoDe(el) || 'No lleva más explicación. Si tiene dudas, consulte el manual de su nivel.');
  else ocultar();
}

// El botón "?" de una ventana. Va al final del formulario para no quitarle el primer foco a sus campos.
export function prepararVentana(d) {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'ayuda-boton secundario ayuda-ventana'; b.textContent = '?';
  b.setAttribute('aria-label', 'Ayuda de esta ventana'); b.setAttribute('aria-pressed', 'false');
  d.querySelector('form').append(b);
  // Solo aparece si la ventana tiene algo que explicar (su contenido puede llenarse después de abrirla).
  const revisar = () => { b.hidden = ![...d.querySelectorAll(EXPLICABLES)].some(e => textoDe(e)); };
  revisar();
  const vigia = new MutationObserver(revisar);
  vigia.observe(d, { childList: true, subtree: true });
  d.addEventListener('close', () => { vigia.disconnect(); if (modo?.raiz === d) salir(); ocultar(); });
}

export function iniciarAyuda(nivelUsuario) {
  nivel = { oficina_regional: 'region', unidad: 'unidad' }[nivelUsuario] ?? 'central';
  if (globo) return;
  globo = document.createElement('div');
  globo.id = 'ayuda-globo'; globo.setAttribute('role', 'tooltip'); globo.popover = 'manual';
  document.body.append(globo);
  const boton = document.getElementById('ayuda');
  boton.hidden = false;

  // Mouse. pointerover (no mouseover) porque también avisa sobre los botones desactivados.
  let encima = null;
  document.addEventListener('pointerover', (e) => {
    if (modo || e.pointerType !== 'mouse') return;
    const el = e.target.closest?.(EXPLICABLES) ?? null;
    if (el === encima) return;
    encima = el;
    ocultar();
    // Las listas de área y estado de cada renglón, y los nombres del buscador, se explican solo con el modo ayuda: ahí el dato es lo que se lee.
    if (el && !el.matches('td select, [data-ficha]') && !e.buttons) programar(el, ESPERA_MOUSE);
  });
  document.documentElement.addEventListener('pointerleave', () => { encima = null; if (!modo) ocultar(); });

  // Teclado: solo si se llegó con Tab, no al hacer clic en un campo.
  document.addEventListener('keydown', (e) => {
    conTab = e.key === 'Tab';
    if (e.key === 'Escape' && (actual || modo)) {
      // Esc cierra primero la ayuda y no la ventana, para no perder lo capturado.
      e.preventDefault(); e.stopPropagation();
      if (actual) ocultar(); else { const b = modo.boton; salir(); b.focus(); }
      return;
    }
    if (modo && (e.key === 'Enter' || e.key === ' ') && !e.target.closest('.ayuda-boton, [popovertarget]')) {
      e.preventDefault(); e.stopPropagation();
      explicar(e.target.closest(EXPLICABLES));
      return;
    }
    // Con la ayuda activa los campos no se escriben ni cambian con las flechas.
    if (modo && e.target.matches('input, select, textarea') && e.key !== 'Tab') { e.preventDefault(); return; }
    if (!modo) ocultar();
  }, true);
  document.addEventListener('focusin', (e) => {
    if (!conTab) return;
    const el = e.target.closest(EXPLICABLES);
    ocultar();
    if (el && !el.closest('.ayuda-boton')) programar(el, modo ? 0 : ESPERA_TECLADO);
  });
  document.addEventListener('pointerdown', () => { conTab = false; if (!modo) ocultar(); }, true);
  document.addEventListener('scroll', (e) => { if (e.target !== globo) ocultar(); }, { capture: true, passive: true });
  addEventListener('resize', ocultar);

  document.addEventListener('click', (e) => {
    const b = e.target.closest?.('.ayuda-boton');
    if (b) {
      if (modo) { const origen = modo.boton; salir(); origen.focus(); } else entrar(b.closest('dialog') ?? document.getElementById('app'), b);
      return;
    }
    if (!modo) return;
    // El menú "Más" sí se abre, para poder preguntar por sus opciones.
    const menu = e.target.closest?.('[popovertarget]');
    if (menu) { explicar(menu); return; }
    e.preventDefault(); e.stopPropagation();
    if (e.detail) explicar(enPunto(e.clientX, e.clientY));
  }, true);
}
