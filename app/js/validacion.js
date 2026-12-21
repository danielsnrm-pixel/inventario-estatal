import * as api from './api.js';
import * as local from './sinconexion.js';
import { $, esc, opciones, pedir, intentar, avisar, ESTADOS, ESTADOS_ASIGNABLES, NIVELES, hoy } from './ui.js';
import { imprimirHoja, firmas } from './impresion.js';

// Visitas de validación por muestreo.
// Coordinación y administrador planean la visita (con internet), registran el recorrido y la cierran (con internet);
// la unidad y su región ven el resultado solo cuando la visita está cerrada.
// El recorrido funciona sin señal: cada visita en curso que se abre se guarda en el equipo, lo capturado
// (resultado, foto, nota, equipos no inventariados) queda en cola y se envía solo al volver la conexión.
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
// pedir() devuelve FormData como objeto: el archivo llega como File. La foto se reduce aquí y se guarda con lo capturado.
async function prepararFoto(visitaId, archivo, prefijo) {
  if (!(archivo instanceof File) || !archivo.size) throw new Error('Tome la foto del equipo');
  return { foto: `${visitaId}/${prefijo}-${Date.now()}.jpg`, fotoBlob: await reducirFoto(archivo) };
}
// Lo capturado y aún no enviado se muestra encima de lo que dice la base.
const aplicarPendientes = (muestra, pend) => muestra.map(m => {
  const p = pend.findLast(x => x.tipo === 'validar' && x.equipo === m.equipo_id);
  return p ? { ...m, resultado: p.resultado, estado_encontrado: p.estado, area_encontrada: p.area_id, nota: p.nota,
    foto: p.foto && `local:${p.id}`, porEnviar: true } : m;
});
const describir = (p, muestra) => p.tipo === 'sobrante' ? `Equipo no inventariado "${p.datos.nombre}"`
  : `${muestra?.find(m => m.equipo_id === p.equipo)?.equipos?.folio ?? 'Equipo ' + p.equipo} (${RESULTADOS[p.resultado].toLowerCase()})`;
const porEnviar = '<span class="etiqueta estado-en_atencion" title="Guardado en este equipo; se enviará al volver la conexión">Por enviar</span>';

// Reporte de una visita (v1.9.0): unidad, fecha, quién planeó y quién validó, la muestra, cuántos equipos coincidieron,
// cuáles tuvieron diferencias (y en qué), cuáles no se localizaron y los equipos que no estaban en el inventario.
// Sale en PDF con membrete (impresión del navegador) y en Excel con una hoja por apartado.
function reporteVisita({ v, muestra, sobrantes, difs, muestraTexto, unidad, areas }) {
  const cerrada = v.estado === 'cerrada';
  const sinDif = muestra.filter(x => x.resultado === 'encontrado' && !difs.includes(x));
  const noLoc = muestra.filter(x => x.resultado === 'no_localizado'), pend = muestra.filter(x => x.resultado === 'pendiente');
  const validaron = [...new Set(muestra.map(x => x.validado_por_nombre).filter(Boolean))];
  const nombreEq = (e) => [e?.nombre_original, [e?.marca, e?.modelo].filter(Boolean).join(' ')].filter(Boolean).join(' · ');
  const dif = (x) => [
    x.estado_encontrado !== x.estado_registrado ? `Estado: ${ESTADOS[x.estado_registrado] ?? '—'} → ${ESTADOS[x.estado_encontrado] ?? '—'}` : '',
    x.area_encontrada && x.area_encontrada !== x.area_registrada ? `Área: ${areas[x.area_registrada] ?? 'Sin área'} → ${areas[x.area_encontrada] ?? x.area_encontrada}` : '',
  ].filter(Boolean);
  const resultado = (x) => x.resultado === 'encontrado' ? (difs.includes(x) ? 'Con diferencias' : 'Coincide') : RESULTADOS[x.resultado];
  const cifras = [
    ['Equipos en la muestra', muestra.length, ''],
    ['Coinciden con el inventario', sinDif.length, pct(sinDif.length, muestra.length)],
    ['Encontrados con diferencias', difs.length, pct(difs.length, muestra.length)],
    ['No localizados', noLoc.length, pct(noLoc.length, muestra.length)],
    ...(pend.length ? [['Pendientes de validar', pend.length, pct(pend.length, muestra.length)]] : []),
    ['Equipos que no estaban en el inventario', sobrantes.length, ''],
  ];
  const datos = [['Folio', v.folio], ['Unidad', `${unidad} (${v.clues})`], ['Fecha de la visita', fecha(v.fecha)],
    ['Estado', cerrada ? `Cerrada el ${fecha(v.cerrada_en)}` : 'En curso (reporte preliminar)'], ['Planeó', v.creada_por_nombre],
    ['Validaron', validaron.join(', ') || '—'], ['Muestra', muestraTexto]];
  const archivo = `reporte_validacion_${v.folio}`;

  const tabla = (cab, filas) => filas.length
    ? `<div class="a-lo-ancho"><table class="historial"><thead><tr>${cab.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${filas.map(f => `<tr>${f.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
    : '<p class="sutil">Ninguno.</p>';
  const eqHtml = (e) => `<strong>${esc(e?.folio)}</strong> ${esc(nombreEq(e))}${e?.serie ? `<br><span class="sutil">S/N ${esc(e.serie)}</span>` : ''}`;
  const pdf = () => imprimirHoja(`Reporte de validación · ${v.folio}`, archivo, `
    <h3>Datos de la visita</h3><dl class="datos">${datos.map(([t, d]) => `<dt>${esc(t)}</dt><dd>${esc(d)}</dd>`).join('')}</dl>
    <h3>Resultado</h3>${tabla(['Concepto', 'Equipos', '%'], cifras.map(([t, n, p]) => [esc(t), `<strong>${n}</strong>`, esc(p)]))}
    ${v.observaciones ? `<h3>Observaciones</h3><p>${esc(v.observaciones)}</p>` : ''}
    <h3>Equipos encontrados con diferencias</h3>${tabla(['Equipo', 'Qué cambió', 'Nota'], difs.map(x => [eqHtml(x.equipos), dif(x).map(esc).join('<br>'), esc(x.nota ?? '')]))}
    <h3>Equipos no localizados</h3>${tabla(['Equipo', 'Área registrada', 'Estado registrado', 'Nota'],
      noLoc.map(x => [eqHtml(x.equipos), esc(areas[x.area_registrada] ?? ''), esc(ESTADOS[x.estado_registrado] ?? ''), esc(x.nota ?? '')]))}
    ${pend.length ? `<h3>Equipos pendientes de validar</h3>${tabla(['Equipo', 'Área registrada'], pend.map(x => [eqHtml(x.equipos), esc(areas[x.area_registrada] ?? '')]))}` : ''}
    <h3>Equipos que no estaban en el inventario</h3>${tabla(['Equipo', 'Área', 'Estado', 'Alta'],
      sobrantes.map(s => [`${esc(s.nombre)}<br><span class="sutil">${esc([s.marca, s.modelo].filter(Boolean).join(' '))}${s.serie ? ' · S/N ' + esc(s.serie) : ''}</span>`,
        esc(areas[s.area_id] ?? ''), esc(ESTADOS[s.estado] ?? ''), esc(s.folio_alta ? `Folio ${s.folio_alta}` : 'Sin alta')]))}
    <h3>Muestra completa</h3>${tabla(['Equipo', 'Resultado', 'Validó', 'Fecha'],
      muestra.map(x => [eqHtml(x.equipos), esc(resultado(x)), esc(x.validado_por_nombre ?? ''), esc(fecha(x.validado_en))]))}
    ${firmas([[validaron.join(', '), 'Validó'], ['', 'Responsable de la unidad'], ['', 'Coordinación']])}`,
  [`${unidad} (${v.clues}) · visita del ${fecha(v.fecha)}`, ...(cerrada ? [] : ['PRELIMINAR: la visita sigue en curso'])]);

  const excel = () => api.descargarLibro([
    { nombre: 'Resumen', filas: [...datos.map(([t, d]) => ({ Concepto: t, Valor: d })), { Concepto: '', Valor: '' },
      ...cifras.map(([t, n, p]) => ({ Concepto: t, Valor: n, Porcentaje: p })),
      ...(v.observaciones ? [{ Concepto: 'Observaciones', Valor: v.observaciones }] : [])] },
    { nombre: 'Muestra', filas: muestra.map(x => ({ Folio: x.equipos?.folio, Equipo: x.equipos?.nombre_original, Marca: x.equipos?.marca, Modelo: x.equipos?.modelo,
      Serie: x.equipos?.serie, Resultado: resultado(x), 'Área registrada': areas[x.area_registrada] ?? '', 'Área encontrada': x.area_encontrada ? areas[x.area_encontrada] ?? '' : '',
      'Estado registrado': ESTADOS[x.estado_registrado] ?? '', 'Estado encontrado': ESTADOS[x.estado_encontrado] ?? '', Diferencias: x.resultado === 'encontrado' ? dif(x).join('; ') : '',
      Nota: x.nota ?? '', Validó: x.validado_por_nombre ?? '', 'Fecha de validación': fecha(x.validado_en) })) },
    { nombre: 'No inventariados', filas: sobrantes.map(s => ({ Equipo: s.nombre, Marca: s.marca, Modelo: s.modelo, Serie: s.serie, Área: areas[s.area_id] ?? '',
      Estado: ESTADOS[s.estado] ?? '', Nota: s.nota ?? '', Registró: s.registrado_por_nombre, 'Folio de alta': s.folio_alta ?? '' })) },
  ], `${archivo}.xlsx`);
  return { pdf, excel };
}

// La app avisa cuando envió lo pendiente (al volver la señal) para refrescar la visita abierta.
let refrescar = null;
document.addEventListener('sincronizado', () => refrescar?.());

export async function montarValidacion(raiz, ctx) {
  const unidades = Object.fromEntries(ctx.unidades.map(u => [u.clues, u.nombre]));
  const areas = Object.fromEntries(ctx.areas.map(a => [a.id, a.nombre]));
  const usuario = ctx.perfil.user_id;
  const sinRed = () => ctx.sinConexion || !navigator.onLine;

  // Aviso de lo guardado en este equipo que falta enviar, con lo que la base rechazó (para corregir o descartar).
  async function avisoPendientes(visitaId, muestra) {
    if (!ctx.central) return '';
    const pend = await local.pendientes(usuario, visitaId), errores = pend.filter(p => p.error);
    if (!pend.length) return '';
    return `<div class="pendientes-envio" role="status"><p><strong>${pend.length - errores.length ? `${pend.length - errores.length} cambio(s) guardados en este equipo, por enviar.` : 'Cambios que no se pudieron enviar.'}</strong>
      ${pend.length - errores.length ? 'Se envían solos al volver la conexión.' : ''} <button type="button" data-accion="enviar" class="secundario">Enviar ahora</button></p>
      ${errores.map(p => `<p class="error">${esc(describir(p, muestra))}: ${esc(p.error)} <button type="button" data-descartar="${p.id}" class="secundario">Descartar</button></p>`).join('')}</div>`;
  }
  // Intenta enviar lo pendiente y dice qué pasó. Devuelve el resultado de la sincronización.
  async function enviar(exito) {
    const r = await local.sincronizar(usuario);
    if (r.sinRed) avisar('Sin conexión: quedó guardado en este equipo y se enviará al volver la señal');
    else if (r.errores) avisar('Hay cambios que la base no aceptó; revise el aviso en rojo');
    else if (exito) avisar(exito);
    return r;
  }
  async function botonesPendientes(b, volver) {
    if (b.dataset.accion === 'enviar') { await enviar('Cambios enviados'); await volver(); return true; }
    if (b.dataset.descartar) {
      if (!(await pedir('Descartar cambio', '<p>Se borrará de este equipo lo capturado (y su foto). No se puede deshacer.</p>', 'Descartar'))) return true;
      await local.descartarPendiente(Number(b.dataset.descartar)); await volver(); return true;
    }
    return false;
  }

  async function lista() {
    raiz.onclick = null;
    refrescar = null;
    raiz.innerHTML = `
      <h2>Validación de inventarios</h2>
      ${ctx.sinConexion ? '<p class="pendientes-envio"><strong>Sin conexión.</strong> Solo se muestran las visitas guardadas en este equipo; lo que capture se enviará al volver la señal.</p>' : ''}
      <p class="sutil">${ctx.central
        ? 'La muestra puede ser aleatoria (de todo el inventario de la unidad) o definida por área, tipo de equipo, nivel tecnológico, clasificación o criticidad. Al sortear se da más peso a los equipos más críticos, de mayor nivel tecnológico y de mayor costo.'
        : 'Resultados de las visitas de validación ya cerradas.'}</p>
      ${ctx.central && !ctx.sinConexion ? '<div class="filtros"><button type="button" id="v-nueva">Nueva visita</button></div>' : ''}
      <div id="v-pendientes"></div>
      <div class="desplazable"><table id="tabla-visitas"></table></div>`;
    let visitas = sinRed() ? null : await api.listarVisitas().catch(e => { if (!local.esErrorDeRed(e)) { avisar(e.message); throw e; } return null; });
    if (!visitas) {
      // Sin red: las visitas en curso guardadas en este equipo.
      visitas = ctx.central ? (await local.visitasGuardadas(usuario)).map(g => ({ ...g.visita, visita_equipos: g.muestra, guardada: true })) : [];
      if (!ctx.sinConexion && navigator.onLine) avisar('Sin conexión: se muestran las visitas guardadas en este equipo');
    }
    const pend = ctx.central ? await local.pendientes(usuario) : [];
    visitas = visitas.map(v => ({ ...v, visita_equipos: aplicarPendientes(v.visita_equipos || [], pend.filter(p => p.visita === v.id)) }));
    $('#v-pendientes', raiz).innerHTML = await avisoPendientes(null);
    $('#tabla-visitas', raiz).innerHTML = visitas.length === 0 ? '<tr><td class="sutil">Sin visitas.</td></tr>' :
      '<thead><tr><th>Folio</th><th>Fecha</th><th>Unidad</th><th>Muestra</th><th>Avance</th><th>Encontrados</th><th>Estado</th><th></th></tr></thead><tbody>' +
      visitas.map(v => {
        const m = v.visita_equipos || [], hechos = m.filter(x => x.resultado !== 'pendiente').length, enc = m.filter(x => x.resultado === 'encontrado').length;
        return `<tr data-id="${v.id}"><td>${esc(v.folio)}</td><td>${esc(fecha(v.fecha))}</td><td>${esc(unidades[v.clues] || v.clues)}</td>
          <td>${m.length} equipos (${esc(v.porcentaje)} %)${v.tipo_muestra === 'definida' ? '<br><span class="etiqueta">Definida</span>' : ''}</td><td>${hechos} de ${m.length}</td><td>${enc} · ${pct(enc, m.length)}</td>
          <td><span class="etiqueta estado-${v.estado === 'cerrada' ? 'resuelto' : 'en_atencion'}">${v.estado === 'cerrada' ? 'Cerrada' : 'En curso'}</span>${pend.some(p => p.visita === v.id) ? porEnviar : ''}</td>
          <td><button data-accion="abrir" class="secundario">Abrir</button></td></tr>`;
      }).join('') + '</tbody>';
    $('#tabla-visitas', raiz).onclick = (ev) => { if (ev.target.dataset.accion === 'abrir') detalle(Number(ev.target.closest('tr').dataset.id)); };
    $('#v-pendientes', raiz).onclick = (ev) => botonesPendientes(ev.target, lista);
    if (ctx.central && !ctx.sinConexion) $('#v-nueva', raiz).onclick = nueva;
  }

  async function nueva() {
    let equipos = [];
    const d = await pedir('Nueva visita de validación', `
      <label>Unidad <select name="clues" required>${opciones(unidades, '', 'Elegir…')}</select></label>
      <label>Fecha de la visita <input name="fecha" type="date" required value="${hoy()}"></label>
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
    // Con internet se lee de la base y, si está en curso, se guarda en el equipo para seguir sin señal.
    let datos = null;
    if (!sinRed()) {
      try { datos = await api.detalleVisita(id); } catch (e) { if (!local.esErrorDeRed(e)) { avisar(e.message); throw e; } }
    }
    const copiaLocal = !datos;
    if (datos && ctx.central) {
      await (datos.visita.estado === 'en_curso' ? local.guardarVisita(usuario, datos) : local.olvidarVisita(usuario, id)).catch(() => {});
    }
    datos ??= ctx.central ? await local.leerVisita(usuario, id) : null;
    if (!datos) return avisar('Sin conexión, y esta visita no está guardada en este equipo');
    const pend = ctx.central ? await local.pendientes(usuario, id) : [];
    const v = datos.visita, muestra = aplicarPendientes(datos.muestra, pend);
    const sobrantes = [...datos.sobrantes, ...pend.filter(p => p.tipo === 'sobrante').map(p => ({ ...p.datos, id: `p${p.id}`,
      foto: `local:${p.id}`, registrado_por_nombre: ctx.perfil.nombre, porEnviar: true }))];
    refrescar = () => { if (raiz.isConnected && !document.querySelector('dialog[open]')) detalle(id); };
    const nombres = v.criterios?.cnis_clave ? await api.nombresCnis([v.criterios.cnis_clave]).catch(() => ({})) : {};
    const textoCriterio = (k, val) => ({ area_id: areas[val], cnis_clave: nombres[val] ? `${nombres[val]} (${val})` : val,
      nivel_tecnologico: NIVELES[val], criticidad: CRITICIDAD[val] }[k] ?? val);
    const descripcionMuestra = v.tipo_muestra === 'definida'
      ? `muestra definida del ${esc(v.porcentaje)} % de los equipos con ` +
        Object.entries(v.criterios).map(([k, val]) => `${esc(CRITERIOS[k].split(' (')[0].toLowerCase())}: <strong>${esc(textoCriterio(k, val))}</strong>`).join(', ')
      : `muestra aleatoria del ${esc(v.porcentaje)} %`;
    const muestraTexto = v.tipo_muestra === 'definida'
      ? `Definida, ${v.porcentaje} % de los equipos con ` + Object.entries(v.criterios).map(([k, val]) => `${CRITERIOS[k].split(' (')[0].toLowerCase()}: ${textoCriterio(k, val)}`).join(', ')
      : `Aleatoria, ${v.porcentaje} % del inventario de la unidad`;
    const abierta = v.estado === 'en_curso' && ctx.central;
    const enc = muestra.filter(x => x.resultado === 'encontrado').length, nl = muestra.filter(x => x.resultado === 'no_localizado').length;
    const difs = muestra.filter(x => x.resultado === 'encontrado' && (x.estado_encontrado !== x.estado_registrado || (x.area_encontrada && x.area_encontrada !== x.area_registrada)));
    const reporte = () => reporteVisita({ v, muestra, sobrantes, difs, muestraTexto, unidad: unidades[v.clues] || v.clues, areas });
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
      ${abierta ? `<p class="sutil">${copiaLocal ? '<strong>Sin conexión:</strong> se muestra la copia guardada en este equipo. Puede seguir capturando.'
        : 'Guardada en este equipo: si se pierde la señal, puede seguir capturando y se enviará después.'}</p>` : ''}
      <div class="filtros"><button type="button" id="v-pdf" class="secundario">Reporte en PDF</button>
        <button type="button" id="v-excel" class="secundario">Reporte en Excel</button>
        ${v.estado === 'cerrada' ? '' : '<span class="sutil">La visita sigue en curso: el reporte saldrá como preliminar.</span>'}</div>
      <div id="v-pendientes">${await avisoPendientes(id, datos.muestra)}</div>
      ${abierta ? '<p class="sutil">Al cerrar la visita, lo pendiente cuenta como no localizado y el estado y área encontrados se actualizan en el inventario.</p>' : ''}
      <h3>Equipos de la muestra</h3>
      <div class="desplazable"><table id="tabla-muestra"><thead><tr><th>Equipo</th><th>Área</th><th>Estado</th><th>Resultado</th><th>Nota</th><th></th></tr></thead><tbody>
      ${muestra.map(x => `<tr data-id="${x.equipo_id}"><td class="equipo">${equipo(x.equipos)}</td>
        <td>${cambio(x.area_registrada, x.area_encontrada, areas)}</td><td>${cambio(x.estado_registrado, x.estado_encontrado, ESTADOS)}</td>
        <td><span class="etiqueta estado-${x.resultado === 'encontrado' ? 'resuelto' : x.resultado === 'no_localizado' ? 'abierto' : 'pendiente'}">${RESULTADOS[x.resultado]}</span>${x.porEnviar ? porEnviar : ''}</td>
        <td class="motivo">${esc(x.nota)}</td>
        <td><div class="acciones">${x.foto ? `<button data-foto="${esc(x.foto)}" class="secundario">Ver foto</button>` : ''}
          ${abierta ? '<button data-accion="encontrado">Encontrado</button><button data-accion="no_localizado" class="secundario">No localizado</button>' : ''}</div></td></tr>`).join('')}
      </tbody></table></div>
      <h3>Equipos que no estaban en el inventario</h3>
      ${abierta ? '<div class="filtros"><button type="button" id="v-sobrante" class="secundario">Registrar equipo no inventariado</button></div>' : ''}
      <div class="desplazable"><table id="tabla-sobrantes">${sobrantes.length === 0 ? '<tr><td class="sutil">Ninguno.</td></tr>' :
        '<thead><tr><th>Equipo</th><th>Área</th><th>Estado</th><th>Registró</th><th></th></tr></thead><tbody>' + sobrantes.map(s => `<tr data-id="${s.id}">
        <td class="equipo">${esc(s.nombre)}<br><span class="sutil">${esc([s.marca, s.modelo].filter(Boolean).join(' '))}${s.serie ? ' · S/N ' + esc(s.serie) : ''}</span></td>
        <td>${esc(areas[s.area_id] ?? '')}</td><td>${esc(ESTADOS[s.estado])}</td><td>${esc(s.registrado_por_nombre)}</td>
 <td><div class="acciones">${s.porEnviar ? porEnviar : ''}<button data-foto="${esc(s.foto)}" class="secundario">Ver foto</button>
          ${s.porEnviar ? '' : s.folio_alta ? `<span class="etiqueta">Alta ${esc(s.folio_alta)}</span>` : (ctx.central && v.estado === 'cerrada' ? '<button data-accion="alta">Dar de alta</button>' : '')}</div></td></tr>`).join('') + '</tbody>'}</table></div>
      ${abierta ? '<div class="filtros"><button type="button" id="v-cerrar">Cerrar visita</button></div>' : ''}`;

    $('#v-volver', raiz).onclick = lista;
    $('#v-pdf', raiz).onclick = () => reporte().pdf();
    $('#v-excel', raiz).onclick = () => reporte().excel();
    raiz.onclick = async (ev) => {
      const b = ev.target;
      if (b.dataset.foto) return verFoto(b.dataset.foto);
      if (await botonesPendientes(b, () => detalle(id))) return;
      const fila = b.closest('tr');
      // Lo capturado se guarda primero en el equipo y luego se intenta enviar: con o sin señal no se pierde.
      const capturar = async (p, exito) => {
        const nuevo = await local.agregarPendiente(usuario, { visita: id, ...p });
        const r = await local.sincronizar(usuario);
        const quedo = await local.pendiente(nuevo);
        avisar(quedo?.error ? `No se pudo enviar: ${quedo.error}` : quedo ? 'Sin señal: quedó guardado en este equipo y se enviará al volver la conexión' : exito);
        if (r.errores && !quedo?.error) avisar('Hay cambios que la base no aceptó; revise el aviso en rojo');
        return detalle(id);
      };
      if (b.dataset.accion === 'encontrado') {
        const x = muestra.find(m => m.equipo_id === Number(fila.dataset.id));
        const d = await pedir(`Encontrado: ${x.equipos?.folio}`, `
          <label>Estado en que se encontró <select name="estado" required>${opciones(ESTADOS_ASIGNABLES, x.estado_encontrado || x.estado_registrado, 'Elegir…')}</select></label>
          <label>Área donde se encontró <select name="area_id">${opciones(areas, x.area_encontrada || x.area_registrada || '', 'Sin área')}</select></label>
          ${campoFoto}<label>Nota <textarea name="nota">${esc(x.nota ?? '')}</textarea></label>`);
        if (!d) return;
        const foto = await intentar(() => prepararFoto(id, d.foto, x.equipo_id));
        return capturar({ tipo: 'validar', equipo: x.equipo_id, resultado: 'encontrado', estado: d.estado,
          area_id: Number(d.area_id) || null, nota: d.nota || null, ...foto }, 'Equipo validado');
      }
      if (b.dataset.accion === 'no_localizado') {
        const d = await pedir('No localizado', '<label>Nota <textarea name="nota" placeholder="Opcional: dónde se buscó, a quién se preguntó"></textarea></label>', 'Marcar como no localizado');
        if (!d) return;
        return capturar({ tipo: 'validar', equipo: Number(fila.dataset.id), resultado: 'no_localizado', estado: null, area_id: null,
          nota: d.nota || null, foto: null, fotoBlob: null }, 'Marcado como no localizado');
      }
      if (b.dataset.accion === 'alta') {
        if (sinRed()) return avisar('Para dar de alta el equipo necesita conexión a internet');
        const folio = await intentar(() => api.altaDeSobrante(Number(fila.dataset.id)));
        avisar(`Equipo dado de alta con folio ${folio}`);
        return detalle(id);
      }
      if (b.id === 'v-sobrante') {
        const d = await pedir('Equipo no inventariado', `
          <label>Nombre del equipo <input name="nombre" required></label>
          <label>Marca <input name="marca"></label><label>Modelo <input name="modelo"></label><label>Serie <input name="serie"></label>
          <label>Área <select name="area_id">${opciones(areas, '', 'Sin área')}</select></label>
          <label>Estado <select name="estado">${opciones(ESTADOS_ASIGNABLES, 'funcional')}</select></label>
          ${campoFoto}<label>Nota <textarea name="nota"></textarea></label>`);
        if (!d) return;
        const foto = await intentar(() => prepararFoto(id, d.foto, 's'));
        const { foto: _archivo, ...datos } = d;
        return capturar({ tipo: 'sobrante', datos: { ...datos, area_id: Number(d.area_id) || null }, ...foto }, 'Equipo registrado');
      }
      if (b.id === 'v-cerrar') {
        // Para cerrar se necesita internet y que todo lo capturado ya esté en la base.
        if ((await local.pendientes(usuario, id)).length) {
          const r = await local.sincronizar(usuario);
          if ((await local.pendientes(usuario, id)).length) {
            await detalle(id);
            return avisar(r.sinRed ? 'Para cerrar la visita necesita conexión: aún hay cambios guardados en este equipo sin enviar'
              : 'Antes de cerrar, corrija o descarte los cambios que la base no aceptó');
          }
        }
        if (sinRed()) return avisar('Para cerrar la visita necesita conexión a internet');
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
    const blob = ruta.startsWith('local:') ? (await local.pendiente(Number(ruta.slice(6))))?.fotoBlob
      : await intentar(() => api.fotoValidacion(ruta).catch(e => { throw local.esErrorDeRed(e) ? new Error('Sin conexión: la foto se podrá ver al volver la señal') : e; }));
    if (!blob) return avisar('La foto ya se envió; ábrala de nuevo con conexión');
    const url = URL.createObjectURL(blob);
    await pedir('Foto', `<img class="foto" src="${url}" alt="Foto de validación">`, 'Cerrar');
    URL.revokeObjectURL(url);
  }

  await lista();
}
