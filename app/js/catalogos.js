import * as api from './api.js';
import { $, esc, intentar, avisar } from './ui.js';

// Carga de catálogos desde Excel (solo administrador). Acepta el formato de la plataforma o las
// hojas del libro INV2026 tal cual (CAT_CNIS, CAT_UNIDADES): los encabezados se reconocen sin
// importar mayúsculas ni acentos.
const normal = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

export const CATALOGOS = {
  regiones: {
    titulo: 'Oficinas regionales', hojas: ['REGIONES'],
    columnas: { nombre: ['nombre', 'region', 'oficina_regional'], centros_salud: ['centros_salud', 'centros_de_salud', 'centros_salud_esperados'], hospitales: ['hospitales', 'hospitales_esperados'] },
    obligatorias: ['nombre'],
    ayuda: 'Columnas: nombre, centros_salud, hospitales (cuántos supervisa; opcionales). Cargue las regiones antes que las CLUES.',
  },
  cnis: {
    titulo: 'Claves CNIS y su clasificación', hojas: ['CAT_CNIS', 'CNIS'],
    columnas: { clave: ['clave', 'clave_cnis'], nombre: ['nombre', 'nombre_cnis'], tipo_bien: ['tipo_bien', 'tipo_de_bien'], nivel: ['nivel', 'nivel_tecnologico'], clasificacion: ['clasificacion'], criticidad: ['criticidad'] },
    obligatorias: ['clave', 'nombre'],
    ayuda: 'Columnas: clave, nombre, tipo_bien, nivel (ALTA, MEDIANA, BAJA o MYB), clasificacion, criticidad (1, 2 o 3). ' +
      'Una criticidad o nivel vacío no borra el que ya tenía la clave. Sirve la hoja CAT_CNIS del formato INV2026.',
  },
  clues: {
    titulo: 'Catálogo de CLUES', hojas: ['CAT_UNIDADES', 'CLUES'],
    columnas: { clues: ['clues'], nombre: ['nombre', 'nombre_de_la_unidad', 'unidad'], tipo: ['tipo', 'tipo_de_unidad'], categoria: ['categoria'], nivel_atencion: ['nivel_atencion', 'nivel_de_atencion'], municipio: ['municipio'], region: ['region', 'oficina_regional'] },
    obligatorias: ['clues', 'nombre'],
    ayuda: 'Columnas: clues, nombre, tipo, categoria (centro de salud u hospital), nivel_atencion, municipio, region. ' +
      'Es la lista de referencia: al registrar una unidad sus datos se llenan solos. Sirve la hoja CAT_UNIDADES del formato INV2026.',
  },
};

// Convierte las filas de la hoja a los campos del catálogo. Devuelve { filas, renglones, faltan }.
export function leerFilas(tipo, filasHoja) {
  const def = CATALOGOS[tipo];
  const encabezados = Object.keys(filasHoja[0] || {});
  const mapa = {};
  for (const [campo, nombres] of Object.entries(def.columnas)) {
    const h = encabezados.find(e => nombres.includes(normal(e)));
    if (h) mapa[campo] = h;
  }
  const faltan = def.obligatorias.filter(c => !mapa[c]);
  const filas = [], renglones = [];
  for (const x of filasHoja) {
    const f = {};
    for (const [campo, h] of Object.entries(mapa)) if (x[h] !== null && String(x[h]).trim() !== '') f[campo] = String(x[h]).trim();
    if (!Object.keys(f).length) continue;
    filas.push(f); renglones.push(x.__rowNum__ + 1);
  }
  return { filas, renglones, faltan };
}

export async function montarCatalogos(raiz, alCargar) {
  raiz.innerHTML = `<h2>Catálogos</h2>
    <p class="sutil">Cargue cada catálogo desde Excel. Se agregan los registros nuevos y se actualizan los existentes; no se borra nada.</p>
    <p id="estado-catalogos" class="sutil"></p>
    <div class="rejilla" style="align-items:start">${Object.entries(CATALOGOS).map(([tipo, d]) => `
      <label>${esc(d.titulo)} <input type="file" accept=".xlsx" data-catalogo="${tipo}" aria-label="Archivo de ${esc(d.titulo)}">
        <span class="sutil" style="font-weight:400">${esc(d.ayuda)}</span></label>`).join('')}
    </div>
    <div id="resultado-catalogo"></div>`;

  const estado = async () => {
    try {
      const [cnis, clues] = await Promise.all([api.totalCnis(), api.catClues()]);
      $('#estado-catalogos', raiz).textContent = `Hoy hay ${cnis} claves CNIS y ${clues.length} CLUES en el catálogo.`;
    } catch { /* sin conexión: no se muestra el conteo */ }
  };

  raiz.querySelectorAll('[data-catalogo]').forEach(inp => { inp.onchange = async () => {
    const tipo = inp.dataset.catalogo, def = CATALOGOS[tipo], f = inp.files[0];
    if (!f) return;
    const libro = window.XLSX.read(await f.arrayBuffer());
    const hoja = def.hojas.find(h => libro.SheetNames.includes(h)) || libro.SheetNames[0];
    const { filas, renglones, faltan } = leerFilas(tipo, window.XLSX.utils.sheet_to_json(libro.Sheets[hoja], { defval: null, raw: false }));
    inp.value = '';
    if (faltan.length || !filas.length) { avisar(`El archivo no tiene el formato del catálogo${faltan.length ? ': faltan las columnas ' + faltan.join(', ') : ''}`); return; }
    const r = await intentar(() => api.cargarCatalogo(tipo, filas));
    const rech = r.rechazos || [];
    $('#resultado-catalogo', raiz).innerHTML = `<p><strong>${esc(def.titulo)}</strong> (hoja ${esc(hoja)}): ${r.nuevas} nuevo(s), ` +
      `${r.actualizadas} actualizado(s), ${rech.length} rechazado(s).</p>` +
      (rech.length ? '<ul>' + rech.slice(0, 30).map(x => `<li>Renglón ${renglones[x.fila - 1]}: ${esc(x.motivo)}</li>`).join('') +
        (rech.length > 30 ? `<li>… y ${rech.length - 30} más</li>` : '') + '</ul>' : '');
    estado();
    if (alCargar) await alCargar(tipo);
  }; });
  estado();
}
