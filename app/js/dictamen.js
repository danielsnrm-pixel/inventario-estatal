import * as api from './api.js';
import { esc, ESTADOS, NIVELES, opciones } from './ui.js';

// Dictamen técnico de baja, formato B (v1.6.0): "Dictamen completo con antecedentes". Se llena con un formulario;
// la identificación y los antecedentes (fallas y servicios de los últimos 24 meses) salen solos del expediente.
// Se guarda como objeto en solicitudes_baja.dictamen con formato 'B'. Las claves causas, diagnostico, resultado
// y recomendacion son las mismas que usaba el registro provisional de la v1.4, así el Excel y el expediente siguen igual.
export const CAUSAS_BAJA = {
  irreparable: 'Daño irreparable', incosteable: 'Reparación incosteable', sin_refacciones: 'Sin refacciones o descontinuado',
  obsolescencia: 'Obsolescencia tecnológica', vida_util: 'Vida útil cumplida', riesgo: 'Riesgo para el paciente o el operador',
};
export const RESULTADOS = { procede: 'Procede la baja', no_procede: 'No procede' };
const DISPONIBILIDAD = { disponibles: 'Refacciones disponibles', escasas: 'Refacciones escasas o con mucho tiempo de entrega',
  descontinuadas: 'Refacciones descontinuadas', sin_soporte: 'Sin soporte del fabricante' };
const PRIORIDAD = { alta: 'Alta', media: 'Media', baja: 'Baja' };
const TITULOS_FOTO = { general: 'Vista general', placa: 'Placa de datos (marca, modelo, serie)', dano: 'Daño o falla', otra: 'Otra' };
const PROPIEDAD = { propio: 'Propio', comodato: 'Comodato', arrendamiento: 'Arrendamiento' };
export const UMBRAL_INCOSTEABLE = 50; // % del costo de un equipo nuevo (propuesto; falta confirmarlo)
export const MAX_FOTOS = 4;

const fecha = (v) => v ? new Date(String(v).length === 10 ? v + 'T12:00:00' : v).toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: 'numeric' }) : '';
const dinero = (v) => v === '' || v == null ? '' : Number(v).toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });
const MS_DIA = 86400000;

// Identificación (foto del momento) y antecedentes de los últimos 24 meses, a partir del expediente.
export function datosAutomaticos(x) {
  const e = x.equipo, desde = new Date(Date.now() - 730 * MS_DIA);
  const reciente = (f) => f && new Date(f) >= desde;
  const fallas = x.fallas.filter(f => reciente(f.reportado_en));
  const servicios = x.servicios.filter(s => reciente(s.fecha + 'T12:00:00'));
  const diasFuera = fallas.filter(f => f.fuera_servicio).reduce((t, f) =>
    t + Math.max(0, Math.round(((f.resuelto_en ? new Date(f.resuelto_en) : new Date()) - new Date(f.reportado_en)) / MS_DIA)), 0);
  const vigente = x.contratos.find(c => !c.hasta);
  return {
    identificacion: {
      folio: e.folio, equipo: e.cat_cnis?.nombre || e.nombre_original, nombre_unidad: e.nombre_original, cnis: e.cnis_clave || '',
      marca: e.marca || '', modelo: e.modelo || '', serie: e.serie || '', inventario: e.num_inventario || '', anio: e.anio_adquisicion || '',
      unidad: e.unidades?.nombre || '', clues: e.clues, area: e.areas?.nombre || e.area_original || '',
      estado: ESTADOS[e.estado] || '', nivel: NIVELES[e.nivel_tecnologico] || '', criticidad: e.criticidad || '',
      propiedad: PROPIEDAD[e.propiedad] || '', contrato: vigente ? `${vigente.contratos.numero} · ${vigente.contratos.proveedor}` : '',
    },
    antecedentes: {
      desde: desde.toISOString().slice(0, 10), fallas: fallas.length, dias_fuera: diasFuera,
      preventivos: servicios.filter(s => s.tipo === 'preventivo').length, correctivos: servicios.filter(s => s.tipo === 'correctivo').length,
      detalle: [
        ...fallas.map(f => `${fecha(f.reportado_en)} · Falla ${f.folio}: ${f.descripcion}${f.fuera_servicio ? ' (fuera de servicio)' : ''}`),
        ...servicios.map(s => `${fecha(s.fecha)} · Servicio ${s.folio} (${s.tipo}) por ${s.realizado_por}${s.diagnostico ? ': ' + s.diagnostico : ''}`),
      ].sort().reverse(),
    },
  };
}

const ident = (i) => `<dl class="datos">
    <dt>Equipo</dt><dd>${esc(i.folio)} · ${esc(i.equipo)}${i.nombre_unidad && i.nombre_unidad !== i.equipo ? ` <span class="sutil">(${esc(i.nombre_unidad)})</span>` : ''}</dd>
    <dt>Clave CNIS</dt><dd>${esc(i.cnis) || '<span class="sutil">Sin clave</span>'}</dd>
    <dt>Marca / modelo / serie</dt><dd>${esc([i.marca, i.modelo].filter(Boolean).join(' ') || '—')} · S/N ${esc(i.serie || '—')}</dd>
    <dt>Número de inventario</dt><dd>${esc(i.inventario || '—')}</dd>
    <dt>Año de adquisición</dt><dd>${esc(i.anio || '—')}</dd>
    <dt>Unidad / área</dt><dd>${esc(i.unidad)} (${esc(i.clues)}) · ${esc(i.area || 'sin área')}</dd>
    <dt>Nivel tecnológico / criticidad</dt><dd>${esc(i.nivel || '—')} / ${esc(i.criticidad || '—')}</dd>
    <dt>Propiedad / contrato</dt><dd>${esc(i.propiedad || 'Sin dato')}${i.contrato ? ' · ' + esc(i.contrato) : ''}</dd></dl>`;
const antecedentes = (a) => `<div class="resumen">
    <div><strong>${a.fallas}</strong><span>Fallas en 24 meses</span></div>
    <div><strong>${a.dias_fuera}</strong><span>Días fuera de servicio</span></div>
    <div><strong>${a.preventivos}</strong><span>Preventivos</span></div>
    <div><strong>${a.correctivos}</strong><span>Correctivos</span></div></div>
    ${a.detalle.length ? `<ul class="notas">${a.detalle.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : '<p class="sutil">Sin fallas ni servicios registrados en la plataforma en los últimos 24 meses.</p>'}`;

export const porcentaje = (d) => Number(d.costo_reparacion) > 0 && Number(d.costo_nuevo) > 0
  ? Math.round(Number(d.costo_reparacion) * 100 / Number(d.costo_nuevo)) : null;

// Formulario (dentro de la ventana de pedir()). auto = datosAutomaticos(); dic = dictamen guardado.
export function formularioB(auto, dic = {}, perfil = {}) {
  const v = (k) => esc(dic[k] ?? '');
  const f = dic.firmas || {};
  const fotos = dic.fotos || [];
  return `<div class="dictamen-b">
    <p class="sutil">Formato B · Dictamen técnico de baja. Los datos de las secciones 1 y 2 salen del inventario y del expediente.</p>
    <h3>1. Identificación del equipo</h3>${ident(auto.identificacion)}
    <h3>2. Antecedentes (últimos 24 meses)</h3>${antecedentes(auto.antecedentes)}
    <label>Otros antecedentes (servicios externos, reparaciones previas, historial fuera de la plataforma) <textarea name="antecedentes_obs">${v('antecedentes_obs')}</textarea></label>
    <h3>3. Diagnóstico técnico</h3>
    <label>Pruebas realizadas <textarea name="pruebas">${v('pruebas')}</textarea></label>
    <label>Hallazgos (diagnóstico técnico) <textarea name="diagnostico" required>${v('diagnostico')}</textarea></label>
    <label>Componentes dañados <textarea name="componentes">${v('componentes')}</textarea></label>
    <h3>4. Análisis de reparación</h3>
    <label>Refacciones o trabajos necesarios <textarea name="refacciones">${v('refacciones')}</textarea></label>
    <label>Costo estimado de la reparación (MXN) <input name="costo_reparacion" type="number" min="0" step="0.01" value="${v('costo_reparacion')}"></label>
    <label>Costo de referencia de un equipo nuevo (MXN) <input name="costo_nuevo" type="number" min="0" step="0.01" value="${v('costo_nuevo')}"></label>
    <label>Cotización (proveedor, folio y fecha) <input name="cotizacion" value="${v('cotizacion')}"></label>
    <label>Disponibilidad de refacciones y soporte <select name="disponibilidad">${opciones(DISPONIBILIDAD, dic.disponibilidad ?? '', 'Sin dato')}</select></label>
    <p class="sutil">Umbral propuesto: si la reparación cuesta ${UMBRAL_INCOSTEABLE}% o más de un equipo nuevo, se considera incosteable.</p>
    <h3>5. Impacto en el servicio</h3>
    <label>Servicio o área afectada <input name="servicio_afectado" value="${v('servicio_afectado')}"></label>
    <label>Alternativa mientras se sustituye (préstamo, referencia, otro equipo) <textarea name="alternativa">${v('alternativa')}</textarea></label>
    <h3>6. Dictamen y fundamento</h3>
    <label>Resultado <select name="resultado">${opciones(RESULTADOS, dic.resultado ?? 'procede')}</select></label>
    <fieldset><legend>Causas</legend>${Object.entries(CAUSAS_BAJA).map(([k, t]) => `<label class="opcion"><input type="checkbox" name="causa_${k}"${(dic.causas || []).includes(k) ? ' checked' : ''}> ${esc(t)}</label>`).join('')}</fieldset>
    <label>Causa principal <select name="causa_principal">${opciones(CAUSAS_BAJA, dic.causa_principal ?? '', 'Elegir…')}</select></label>
    <label>Fundamento <textarea name="fundamento" required placeholder="Por qué procede o no la baja, con base en el diagnóstico y el análisis">${v('fundamento')}</textarea></label>
    <h3>7. Recomendación de sustitución</h3>
    <label>Equipo propuesto para sustituirlo <textarea name="recomendacion">${v('recomendacion')}</textarea></label>
    <label>Prioridad <select name="prioridad">${opciones(PRIORIDAD, dic.prioridad ?? '', 'Sin prioridad')}</select></label>
    <h3>8. Evidencia fotográfica</h3>
    ${fotos.length ? `<fieldset><legend>Fotos guardadas</legend>${fotos.map((x, i) => `<label class="opcion"><input type="checkbox" name="quitar_foto_${i}"> Quitar: ${esc(TITULOS_FOTO[x.titulo] || x.titulo)} · ${esc(x.nombre || '')}</label>`).join('')}</fieldset>` : ''}
    <p class="sutil">De 2 a ${MAX_FOTOS} fotos: vista general, placa de datos y daño (JPG o PNG, hasta 10 MB).</p>
    ${Array.from({ length: Math.max(0, MAX_FOTOS - fotos.length) }, (_, i) => `<div class="fila-foto">
      <label>Foto ${fotos.length + i + 1} <input type="file" name="foto_${i}" accept="image/jpeg,image/png,image/webp"></label>
      <label>Qué muestra <select name="foto_titulo_${i}">${opciones(TITULOS_FOTO, ['general', 'placa', 'dano', 'otra'][Math.min(fotos.length + i, 3)])}</select></label></div>`).join('')}
    <h3>9. Firmas</h3>
    <label>Elaboró (nombre) <input name="elaboro" required value="${esc(f.elaboro ?? perfil.nombre ?? '')}"></label>
    <label>Cargo de quien elaboró <input name="elaboro_cargo" value="${esc(f.elaboro_cargo ?? '')}" placeholder="Ingeniería Biomédica, jefe de conservación…"></label>
    <label>Director o responsable de la unidad <input name="responsable" value="${esc(f.responsable ?? '')}"></label>
    <label>Vo. Bo. Coordinación Estatal <input name="vobo" value="${esc(f.vobo ?? '')}"></label>
    <p class="sutil">Las firmas se ponen a mano en el PDF impreso.</p></div>`;
}

// Arma el objeto a guardar. fotos = lista final (ya subidas).
export function leerB(d, auto, fotos) {
  const t = (k) => (d[k] || '').trim();
  const num = (k) => d[k] === '' || d[k] == null ? null : Number(d[k]);
  return {
    formato: 'B', version: 1, elaborado_en: new Date().toISOString(),
    identificacion: auto.identificacion, antecedentes: auto.antecedentes, antecedentes_obs: t('antecedentes_obs'),
    pruebas: t('pruebas'), diagnostico: t('diagnostico'), componentes: t('componentes'),
    refacciones: t('refacciones'), costo_reparacion: num('costo_reparacion'), costo_nuevo: num('costo_nuevo'),
    cotizacion: t('cotizacion'), disponibilidad: d.disponibilidad || null,
    servicio_afectado: t('servicio_afectado'), alternativa: t('alternativa'),
    resultado: d.resultado, causas: Object.keys(CAUSAS_BAJA).filter(k => d['causa_' + k]), causa_principal: d.causa_principal || null,
    fundamento: t('fundamento'), recomendacion: t('recomendacion'), prioridad: d.prioridad || null,
    fotos,
    firmas: { elaboro: t('elaboro'), elaboro_cargo: t('elaboro_cargo'), responsable: t('responsable'), vobo: t('vobo') },
  };
}

// Vista del dictamen (seguimiento e impresión). urls: ruta de foto → URL local para mostrarla.
export function vistaDictamen(dic, urls = {}) {
  if (!dic || !Object.keys(dic).length) return '<p class="sutil">Sin dictamen todavía.</p>';
  const p = (t, v) => v ? `<p><strong>${t}:</strong> ${esc(v)}</p>` : '';
  if (dic.formato !== 'B') return `<p>${(dic.causas || []).map(c => `<span class="etiqueta">${esc(CAUSAS_BAJA[c] || c)}</span>`).join(' ')}</p>
    ${p('Diagnóstico', dic.diagnostico)}${p('Resultado', RESULTADOS[dic.resultado] || dic.resultado)}${p('Recomendación', dic.recomendacion)}`;
  const pct = porcentaje(dic), f = dic.firmas || {};
  return `<div class="dictamen-b">
    <h3>1. Identificación del equipo</h3>${ident(dic.identificacion || {})}
    <h3>2. Antecedentes (desde ${esc(fecha(dic.antecedentes?.desde))})</h3>${dic.antecedentes ? antecedentes(dic.antecedentes) : ''}${p('Otros antecedentes', dic.antecedentes_obs)}
    <h3>3. Diagnóstico técnico</h3>${p('Pruebas realizadas', dic.pruebas)}${p('Hallazgos', dic.diagnostico)}${p('Componentes dañados', dic.componentes)}
    <h3>4. Análisis de reparación</h3>${p('Refacciones o trabajos', dic.refacciones)}
      ${p('Costo estimado de reparación', dinero(dic.costo_reparacion))}${p('Costo de un equipo nuevo', dinero(dic.costo_nuevo))}
      ${pct != null ? `<p><strong>La reparación equivale al ${pct}% de un equipo nuevo</strong>${pct >= UMBRAL_INCOSTEABLE ? ' (supera el umbral de incosteabilidad)' : ''}</p>` : ''}
      ${p('Cotización', dic.cotizacion)}${p('Refacciones y soporte', DISPONIBILIDAD[dic.disponibilidad])}
    <h3>5. Impacto en el servicio</h3>${p('Servicio afectado', dic.servicio_afectado)}${p('Alternativa', dic.alternativa)}
    <h3>6. Dictamen y fundamento</h3><p><strong>${esc(RESULTADOS[dic.resultado] || '')}</strong></p>
      <p>${(dic.causas || []).map(c => `<span class="etiqueta">${esc(CAUSAS_BAJA[c] || c)}</span>`).join(' ')}</p>
      ${p('Causa principal', CAUSAS_BAJA[dic.causa_principal])}${p('Fundamento', dic.fundamento)}
    <h3>7. Recomendación de sustitución</h3>${p('Equipo propuesto', dic.recomendacion)}${p('Prioridad', PRIORIDAD[dic.prioridad])}
    <h3>8. Evidencia fotográfica</h3>${(dic.fotos || []).length ? `<div class="fotos-dictamen">${dic.fotos.map(x => `<figure>
      ${urls[x.ruta] ? `<img src="${esc(urls[x.ruta])}" alt="${esc(TITULOS_FOTO[x.titulo] || x.titulo)}">` : ''}<figcaption>${esc(TITULOS_FOTO[x.titulo] || x.titulo)}</figcaption></figure>`).join('')}</div>`
      : '<p class="sutil">Sin fotos.</p>'}
    <h3>9. Firmas</h3><div class="firmas">
      <div><span class="linea"></span>${esc(f.elaboro)}<br><span class="sutil">Elaboró${f.elaboro_cargo ? ' · ' + esc(f.elaboro_cargo) : ''}</span></div>
      <div><span class="linea"></span>${esc(f.responsable)}<br><span class="sutil">Director o responsable de la unidad</span></div>
      <div><span class="linea"></span>${esc(f.vobo)}<br><span class="sutil">Vo. Bo. Coordinación Estatal</span></div></div>
    <p class="sutil">Elaborado el ${esc(fecha(dic.elaborado_en))}.</p></div>`;
}

export async function urlsFotos(dic) {
  const urls = {};
  for (const x of dic?.fotos || []) {
    try { urls[x.ruta] = URL.createObjectURL(await api.archivoBaja(x.ruta)); } catch { /* sin foto */ }
  }
  return urls;
}

// PDF: hoja con membrete y la impresión del navegador ("Guardar como PDF"), igual que el expediente.
export async function imprimirDictamen(s) {
  const urls = await urlsFotos(s.dictamen);
  document.getElementById('impresion')?.remove();
  const hoja = document.createElement('div');
  hoja.id = 'impresion';
  hoja.innerHTML = `<header class="membrete"><strong>Dictamen técnico de baja · ${esc(s.folio)}</strong>
    <span>Plataforma de Inventario Estatal de Equipo Médico</span>
    <span>Motivo de la solicitud: ${esc(s.motivo)}</span>
    <span>Emitido el ${esc(new Date().toLocaleString('es-MX', { dateStyle: 'long', timeStyle: 'short' }))}</span></header>
    <section class="ficha">${vistaDictamen(s.dictamen, urls)}</section>`;
  document.body.append(hoja);
  await Promise.all([...hoja.querySelectorAll('img')].map(i => i.complete ? null : new Promise(r => { i.onload = i.onerror = r; })));
  document.body.classList.add('imprimiendo');
  const limpiar = () => {
    document.body.classList.remove('imprimiendo'); hoja.remove(); Object.values(urls).forEach(u => URL.revokeObjectURL(u));
    window.removeEventListener('afterprint', limpiar);
  };
  window.addEventListener('afterprint', limpiar);
  const titulo = document.title; document.title = `dictamen_${s.folio}`;
  window.print();
  document.title = titulo;
}
