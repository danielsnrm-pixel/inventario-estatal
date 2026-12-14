import * as api from './api.js';
import { $, esc, opciones, pedir, intentar, avisar, ESTADOS, NIVELES } from './ui.js';

// Visitas de validación por muestreo (con internet).
// Coordinación y administrador planean la visita, registran el recorrido y la cierran;
// la unidad y su región ven el resultado solo cuando la visita está cerrada.
const RESULTADOS = { pendiente: 'Pendiente', encontrado: 'Encontrado', no_localizado: 'No localizado' };
const fecha = (v) => v ? new Date(v.length === 10 ? v + 'T12:00' : v).toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: 'numeric' }) : '';
// Criterios para una muestra definida (deben coincidir con equipos_por_criterio en la base).
const CRITERIOS = { area_id: 'Área', cnis_clave: 'Tipo de equipo (CNIS)', nivel_tecnologico: 'Nivel tecnológico',
  clasificacion: 'Clasificación / grupo (imagenología, quirófano…)', criticidad: 'Criticidad' };
const CRITICIDAD = { 1: '1 · soporte de vida', 2: '2 · diagnóstico o tratamiento', 3: '3 · apoyo' };
const cumple = (c) => (e) => Object.entries(c).every(([k, v]) =>
  String(k === 'clasificacion' ? e.cat_cnis?.clasificacion : e[k]) === String(v));
const pct = (a, b) => b ? `${Math.round(100 * a / b)} %` : '';

// Reduce la foto antes de subirla (máximo 1600 px por lado, JPEG): ahorra datos móviles y espacio.
async function reducirFoto(archivo) {
  const img = await createImageBitmap(archivo);
  const k = Math.min(1, 1600 / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.8));
}
const campoFoto = '<label>Foto <input name="foto" type="file" accept="image/*" capture="environment" required></label>';
// pedir() devuelve FormData como objeto: el archivo llega como File.
async function subirFoto(visitaId, archivo, prefijo) {
  if (!(archivo instanceof File) || !archivo.size) throw new Error('Tome la foto del equipo');
  return api.subirFotoValidacion(`${visitaId}/${prefijo}-${Date.now()}.jpg`, await reducirFoto(archivo));
}

export async function montarValidacion(raiz, ctx) {
  const unidades = Object.fromEntries(ctx.unidades.map(u => [u.clues, u.nombre]));
  const areas = Object.fromEntries(ctx.areas.map(a => [a.id, a.nombre]));

  async function lista() {
    raiz.onclick = null;
    raiz.innerHTML = `
      <h2>Validación de inventarios</h2>
      <p class="sutil">${ctx.central
        ? 'La muestra puede ser aleatoria (de todo el inventario de la unidad) o definida por área, tipo de equipo, nivel tecnológico, clasificación o criticidad. Al sortear se da más peso a los equipos más críticos, de mayor nivel tecnológico y de mayor costo.'
        : 'Resultados de las visitas de validación ya cerradas.'}</p>
      ${ctx.central ? '<div class="filtros"><button type="button" id="v-nueva">Nueva visita</button></div>' : ''}
      <div style="overflow:auto"><table id="tabla-visitas"></table></div>`;
    const visitas = await intentar(() => api.listarVisitas());
    $('#tabla-visitas', raiz).innerHTML = visitas.length === 0 ? '<tr><td class="sutil">Sin visitas.</td></tr>' :
      '<thead><tr><th>Folio</th><th>Fecha</th><th>Unidad</th><th>Muestra</th><th>Avance</th><th>Encontrados</th><th>Estado</th><th></th></tr></thead><tbody>' +
      visitas.map(v => {
        const m = v.visita_equipos || [], hechos = m.filter(x => x.resultado !== 'pendiente').length, enc = m.filter(x => x.resultado === 'encontrado').length;
        return `<tr data-id="${v.id}"><td>${esc(v.folio)}</td><td>${esc(fecha(v.fecha))}</td><td>${esc(unidades[v.clues] || v.clues)}</td>
          <td>${m.length} equipos (${esc(v.porcentaje)} %)${v.tipo_muestra === 'definida' ? '<br><span class="etiqueta">Definida</span>' : ''}</td><td>${hechos} de ${m.length}</td><td>${enc} · ${pct(enc, m.length)}</td>
          <td><span class="etiqueta estado-${v.estado === 'cerrada' ? 'resuelto' : 'en_atencion'}">${v.estado === 'cerrada' ? 'Cerrada' : 'En curso'}</span></td>
          <td><button data-accion="abrir" class="secundario">Abrir</button></td></tr>`;
      }).join('') + '</tbody>';
    $('#tabla-visitas', raiz).onclick = (ev) => { if (ev.target.dataset.accion === 'abrir') detalle(Number(ev.target.closest('tr').dataset.id)); };
    if (ctx.central) $('#v-nueva', raiz).onclick = nueva;
  }

  async function nueva() {
    let equipos = [];
    const d = await pedir('Nueva visita de validación', `
      <label>Unidad <select name="clues" required>${opciones(unidades, '', 'Elegir…')}</select></label>
      <label>Fecha de la visita <input name="fecha" type="date" required value="${new Date().toISOString().slice(0, 10)}"></label>
      <fieldset class="tipo-muestra"><legend>Tipo de muestra</legend>
        <label class="opcion"><input type="radio" name="tipo" value="aleatoria" checked> Aleatoria: se sortea entre todo el inventario de la unidad</label>
        <label class="opcion"><input type="radio" name="tipo" value="definida"> Definida: solo los equipos que cumplan los criterios</label>
      </fieldset>
      <fieldset id="v-criterios" hidden><legend>Criterios (se combinan; deje en "Cualquiera" lo que no importe)</legend>
        <p class="sutil" id="v-sin-unidad">Elija primero la unidad para ver sus áreas y equipos.</p>
        ${Object.entries(CRITERIOS).map(([k, t]) => `<label>${esc(t)} <select name="c_${k}" disabled><option value="">Cualquiera</option></select></label>`).join('')}
      </fieldset>
      <label>Porcentaje a validar <input name="porcentaje" type="number" min="1" max="100" step="1" value="10" required></label>
      <p class="sutil" id="v-cuenta"></p>`, 'Crear visita', (dlg) => {
      const f = dlg.querySelector('form');
      const definida = () => f.tipo.value === 'definida';
      const criterios = () => Object.fromEntries(Object.keys(CRITERIOS).map(k => [k, f['c_' + k].value]).filter(([, v]) => v));
      const cuenta = () => {
        if (!f.clues.value) { $('#v-cuenta', dlg).textContent = ''; return; }
        const total = definida() ? equipos.filter(cumple(criterios())).length : equipos.length;
        const n = Math.ceil(total * (Number(f.porcentaje.value) || 0) / 100);
        $('#v-cuenta', dlg).textContent = total === 0
          ? (definida() ? 'Ningún equipo activo cumple esos criterios.' : 'La unidad no tiene equipos activos.')
          : `${total} equipo(s) ${definida() ? 'cumplen los criterios' : 'en el inventario'}; la muestra será de ${n}.`
            + (Number(f.porcentaje.value) === 100 ? ' Se validarán todos.' : ' Se sortean dando más peso a los más críticos, de mayor tecnología y costo.');
      };
      const llenar = () => {
        const presentes = { area_id: {}, cnis_clave: {}, nivel_tecnologico: {}, clasificacion: {}, criticidad: {} };
        for (const e of equipos) {
          if (e.area_id) presentes.area_id[e.area_id] = areas[e.area_id] ?? e.area_id;
          if (e.cnis_clave) presentes.cnis_clave[e.cnis_clave] = `${e.cat_cnis?.nombre || e.nombre_original} (${e.cnis_clave})`;
          if (e.nivel_tecnologico) presentes.nivel_tecnologico[e.nivel_tecnologico] = NIVELES[e.nivel_tecnologico];
          if (e.cat_cnis?.clasificacion) presentes.clasificacion[e.cat_cnis.clasificacion] = e.cat_cnis.clasificacion;
          if (e.criticidad) presentes.criticidad[e.criticidad] = CRITICIDAD[e.criticidad] ?? e.criticidad;
        }
        for (const k of Object.keys(CRITERIOS)) {
          const orden = Object.fromEntries(Object.entries(presentes[k]).sort((a, b) => String(a[1]).localeCompare(String(b[1]), 'es')));
          const sel = f['c_' + k];
          sel.innerHTML = opciones(orden, '', 'Cualquiera');
          sel.disabled = !f.clues.value;
          if (k === 'clasificacion' && f.clues.value && !Object.keys(orden).length) sel.innerHTML = '<option value="">Sin clasificación en el catálogo</option>';
        }
        $('#v-sin-unidad', dlg).hidden = !!f.clues.value;
        cuenta();
      };
      f.onchange = async (ev) => {
        if (ev.target.name === 'clues') {
          equipos = f.clues.value ? await intentar(() => api.equiposParaMuestra(f.clues.value)) : [];
          llenar();
        }
        $('#v-criterios', dlg).hidden = !definida();
        cuenta();
      };
      f.oninput = cuenta;
    });
    if (!d) return;
    const criterios = d.tipo === 'definida'
      ? Object.fromEntries(Object.keys(CRITERIOS).filter(k => d['c_' + k]).map(k => [k, ['area_id', 'criticidad'].includes(k) ? Number(d['c_' + k]) : d['c_' + k]]))
      : null;
    if (criterios && !Object.keys(criterios).length) return avisar('Elija al menos un criterio o use la muestra aleatoria');
    const id = await intentar(() => api.crearVisita(d.clues, d.fecha, Number(d.porcentaje), criterios), 'Visita creada');
    await detalle(id);
  }

  async function detalle(id) {
    const { visita: v, muestra, sobrantes } = await intentar(() => api.detalleVisita(id));
    const nombres = v.criterios?.cnis_clave ? await api.nombresCnis([v.criterios.cnis_clave]).catch(() => ({})) : {};
    const textoCriterio = (k, val) => ({ area_id: areas[val], cnis_clave: nombres[val] ? `${nombres[val]} (${val})` : val,
      nivel_tecnologico: NIVELES[val], criticidad: CRITICIDAD[val] }[k] ?? val);
    const descripcionMuestra = v.tipo_muestra === 'definida'
      ? `muestra definida del ${esc(v.porcentaje)} % de los equipos con ` +
        Object.entries(v.criterios).map(([k, val]) => `${esc(CRITERIOS[k].split(' (')[0].toLowerCase())}: <strong>${esc(textoCriterio(k, val))}</strong>`).join(', ')
      : `muestra aleatoria del ${esc(v.porcentaje)} %`;
    const abierta = v.estado === 'en_curso' && ctx.central;
    const enc = muestra.filter(x => x.resultado === 'encontrado').length, nl = muestra.filter(x => x.resultado === 'no_localizado').length;
    const difs = muestra.filter(x => x.resultado === 'encontrado' && (x.estado_encontrado !== x.estado_registrado || (x.area_encontrada && x.area_encontrada !== x.area_registrada)));
    const equipo = (e) => `${esc(e?.folio)} · ${esc(e?.nombre_original)}<br><span class="sutil">${esc([e?.marca, e?.modelo].filter(Boolean).join(' '))}${e?.serie ? ' · S/N ' + esc(e.serie) : ''}</span>`;
    const cambio = (antes, despues, mapa) => despues && despues !== antes ? `${esc(mapa[antes] ?? '—')} → <strong>${esc(mapa[despues])}</strong>` : esc(mapa[antes] ?? '');
    raiz.innerHTML = `
      <p><button type="button" id="v-volver" class="enlace">← Todas las visitas</button></p>
      <h2>${esc(v.folio)} · ${esc(unidades[v.clues] || v.clues)}</h2>
      <p class="sutil">${esc(fecha(v.fecha))} · planeó ${esc(v.creada_por_nombre)} · ${descripcionMuestra}
        ${v.cerrada_en ? ' · cerrada el ' + esc(fecha(v.cerrada_en)) : ''}</p>
      <div class="resumen">
        <div><strong>${muestra.length}</strong><span>en la muestra</span></div>
        <div><strong>${enc}</strong><span>encontrados (${pct(enc, muestra.length)})</span></div>
        <div><strong>${nl}</strong><span>no localizados</span></div>
        <div><strong>${difs.length}</strong><span>con estado o área distintos</span></div>
        <div><strong>${sobrantes.length}</strong><span>no estaban en el inventario</span></div>
      </div>
      ${v.observaciones ? `<p class="motivo">${esc(v.observaciones)}</p>` : ''}
      ${abierta ? '<p class="sutil">Al cerrar la visita, lo pendiente cuenta como no localizado y el estado y área encontrados se actualizan en el inventario.</p>' : ''}
      <h3>Equipos de la muestra</h3>
      <div style="overflow:auto"><table id="tabla-muestra"><thead><tr><th>Equipo</th><th>Área</th><th>Estado</th><th>Resultado</th><th>Nota</th><th></th></tr></thead><tbody>
      ${muestra.map(x => `<tr data-id="${x.equipo_id}"><td class="equipo">${equipo(x.equipos)}</td>
        <td>${cambio(x.area_registrada, x.area_encontrada, areas)}</td><td>${cambio(x.estado_registrado, x.estado_encontrado, ESTADOS)}</td>
        <td><span class="etiqueta estado-${x.resultado === 'encontrado' ? 'resuelto' : x.resultado === 'no_localizado' ? 'abierto' : 'pendiente'}">${RESULTADOS[x.resultado]}</span></td>
        <td class="motivo">${esc(x.nota)}</td>
        <td><div class="acciones">${x.foto ? `<button data-foto="${esc(x.foto)}" class="secundario">Ver foto</button>` : ''}
          ${abierta ? '<button data-accion="encontrado">Encontrado</button><button data-accion="no_localizado" class="secundario">No localizado</button>' : ''}</div></td></tr>`).join('')}
      </tbody></table></div>
      <h3>Equipos que no estaban en el inventario</h3>
      ${abierta ? '<div class="filtros"><button type="button" id="v-sobrante" class="secundario">Registrar equipo no inventariado</button></div>' : ''}
      <div style="overflow:auto"><table id="tabla-sobrantes">${sobrantes.length === 0 ? '<tr><td class="sutil">Ninguno.</td></tr>' :
        '<thead><tr><th>Equipo</th><th>Área</th><th>Estado</th><th>Registró</th><th></th></tr></thead><tbody>' + sobrantes.map(s => `<tr data-id="${s.id}">
        <td class="equipo">${esc(s.nombre)}<br><span class="sutil">${esc([s.marca, s.modelo].filter(Boolean).join(' '))}${s.serie ? ' · S/N ' + esc(s.serie) : ''}</span></td>
        <td>${esc(areas[s.area_id] ?? '')}</td><td>${esc(ESTADOS[s.estado])}</td><td>${esc(s.registrado_por_nombre)}</td>
 <td><div class="acciones"><button data-foto="${esc(s.foto)}" class="secundario">Ver foto</button>
          ${s.folio_alta ? `<span class="etiqueta">Alta ${esc(s.folio_alta)}</span>` : (ctx.central && v.estado === 'cerrada' ? '<button data-accion="alta">Dar de alta</button>' : '')}</div></td></tr>`).join('') + '</tbody>'}</table></div>
      ${abierta ? '<div class="filtros"><button type="button" id="v-cerrar">Cerrar visita</button></div>' : ''}`;

    $('#v-volver', raiz).onclick = lista;
    raiz.onclick = async (ev) => {
      const b = ev.target;
      if (b.dataset.foto) return verFoto(b.dataset.foto);
      const fila = b.closest('tr');
      if (b.dataset.accion === 'encontrado') {
        const x = muestra.find(m => m.equipo_id === Number(fila.dataset.id));
        const d = await pedir(`Encontrado: ${x.equipos?.folio}`, `
          <label>Estado en que se encontró <select name="estado">${opciones(ESTADOS, x.estado_encontrado || x.estado_registrado)}</select></label>
          <label>Área donde se encontró <select name="area_id">${opciones(areas, x.area_encontrada || x.area_registrada || '', 'Sin área')}</select></label>
          ${campoFoto}<label>Nota <textarea name="nota">${esc(x.nota ?? '')}</textarea></label>`);
        if (!d) return;
        await intentar(async () => api.validarEquipo(id, x.equipo_id, 'encontrado', d.estado, Number(d.area_id) || null,
          await subirFoto(id, d.foto, x.equipo_id), d.nota), 'Equipo validado');
        return detalle(id);
      }
      if (b.dataset.accion === 'no_localizado') {
        const d = await pedir('No localizado', '<label>Nota <textarea name="nota" placeholder="Opcional: dónde se buscó, a quién se preguntó"></textarea></label>', 'Marcar como no localizado');
        if (!d) return;
        await intentar(() => api.validarEquipo(id, Number(fila.dataset.id), 'no_localizado', null, null, null, d.nota), 'Marcado como no localizado');
        return detalle(id);
      }
      if (b.dataset.accion === 'alta') {
        const folio = await intentar(() => api.altaDeSobrante(Number(fila.dataset.id)));
        avisar(`Equipo dado de alta con folio ${folio}`);
        return detalle(id);
      }
      if (b.id === 'v-sobrante') {
        const d = await pedir('Equipo no inventariado', `
          <label>Nombre del equipo <input name="nombre" required></label>
          <label>Marca <input name="marca"></label><label>Modelo <input name="modelo"></label><label>Serie <input name="serie"></label>
          <label>Área <select name="area_id">${opciones(areas, '', 'Sin área')}</select></label>
          <label>Estado <select name="estado">${opciones(ESTADOS, 'funcional')}</select></label>
          ${campoFoto}<label>Nota <textarea name="nota"></textarea></label>`);
        if (!d) return;
        await intentar(async () => api.registrarSobrante(id, { ...d, area_id: Number(d.area_id) || null,
          foto: await subirFoto(id, d.foto, 's') }), 'Equipo registrado');
        return detalle(id);
      }
      if (b.id === 'v-cerrar') {
        const pend = muestra.filter(m => m.resultado === 'pendiente').length;
        const d = await pedir('Cerrar visita', `${pend ? `<p class="error">Quedan ${pend} equipos pendientes; contarán como no localizados.</p>` : ''}
          <p>Los estados y áreas encontrados se actualizarán en el inventario. La unidad y su región verán el resultado.</p>
          <label>Observaciones <textarea name="observaciones"></textarea></label>`, 'Cerrar visita');
        if (!d) return;
        await intentar(() => api.cerrarVisita(id, d.observaciones), 'Visita cerrada');
        return detalle(id);
      }
    };
  }

  async function verFoto(ruta) {
    const blob = await intentar(() => api.fotoValidacion(ruta));
    const url = URL.createObjectURL(blob);
    await pedir('Foto', `<img class="foto" src="${url}" alt="Foto de validación">`, 'Cerrar');
    URL.revokeObjectURL(url);
  }

  await lista();
}
