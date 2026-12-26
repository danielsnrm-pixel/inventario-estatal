// Capturas de Necesidades de equipo (v1.14.0) con datos ficticios. Uso: OUT=carpeta npx playwright test -c demo necesidades
const { test } = require('@playwright/test');
const path = require('path');
const { instalarMock, accionEquipo, entrar, salir } = require('../tests/e2e/mock');
const datos = require('./datos');
const OUT = process.env.OUT || path.join(__dirname, 'capturas');
const VACIO = Object.fromEntries(['solicitudes', 'prestamos', 'bajas', 'pasosBaja', 'proyectos', 'proyectoEquipos', 'necesidades', 'pasosNecesidad', 'contratos', 'equipoContratos',
  'servicios', 'fallas', 'notasFalla', 'visitas', 'muestra', 'sobrantes', 'avisos', 'avisosLeidos', 'vales', 'insumos', 'alertas', 'atenciones'].map(k => [k, []]).concat([['frecuencias', {}], ['sig', 100]]));
test.use({ viewport: { width: 1500, height: 820 }, deviceScaleFactor: 1.5 });

test('capturas de necesidades', async ({ page }) => {
  test.setTimeout(60000);
  const s = await instalarMock(page, { ...VACIO, ...datos() });
  const foto = async (n) => { await page.waitForTimeout(250); await page.locator('#aviso').evaluate(a => a.classList.remove('visible')); await page.waitForTimeout(250); await page.screenshot({ path: path.join(OUT, n) }); };
  const d = page.locator('dialog'), ir = (t) => page.locator('#pestanas').getByRole('button', { name: t, exact: true }).click();
  const correo = (nivel) => Object.keys(s.usuarios).find(k => s.usuarios[k].nivel === nivel);
  const unidad = s.usuarios[correo('unidad')], area = (i) => s.areas[i % s.areas.length].id;
  const propios = s.equipos.filter(e => e.clues === unidad.clues && e.estado_registro === 'activo');
  const otros = s.equipos.filter(e => e.clues !== unidad.clues && e.estado_registro === 'activo');
  const fecha = (n) => new Date(Date.now() - n * 86400000).toISOString();
  s.proyectos.push({ id: 901, folio: 'PS-0004', nombre: 'Sustitución de equipo de terapia intensiva 2027', ejercicio: 2027, estado: 'en_gestion', creado_en: fecha(40) },
    { id: 902, folio: 'PS-0007', nombre: 'Ampliación de servicios hospitalarios 2027', ejercicio: 2027, estado: 'planeacion', creado_en: fecha(20) });
  const pet = (o) => { const e = s.equipos.find(x => x.id === o.equipo_id); const id = ++s.sig;
    s.necesidades.push({ id, folio: `NE-${String(s.necesidades.length + 1).padStart(5, '0')}`, tipo: 'sustitucion', clues: e?.clues ?? unidad.clues, area_id: e?.area_id ?? area(0), equipo_id: null,
      equipo_requerido: e ? s.cnis[e.cnis_clave] || e.nombre_original : '', cnis_clave: e?.cnis_clave ?? null, cantidad: 1, finalidad: null, justificacion: 'Equipo con fallas frecuentes y sin refacciones', proyecto_id: null,
      solicitada_por_nombre: unidad.nombre, solicitada_en: fecha(o.hace ?? 3), ...o });
    s.pasosNecesidad.push({ necesidad_id: id, estado: 'enviada', nota: null, autor_nombre: unidad.nombre, hecho_en: fecha(o.hace ?? 3) }); };
  const baja = (e, estado) => s.bajas.push({ id: ++s.sig, folio: `SB-${String(s.bajas.length + 1).padStart(5, '0')}`, equipo_id: e.id, clues: e.clues, motivo: 'Sin refacciones', estado, estado_equipo_anterior: 'no_funcional', dictamen: {}, solicitada_por_nombre: 'Unidad', solicitada_en: fecha(9), cerrada_en: null });
  baja(propios[1], 'autorizada'); pet({ equipo_id: propios[1].id, estado: 'aprobada', hace: 12 }); s.proyectoEquipos.push({ equipo_id: propios[1].id, proyecto_id: 901 });
  baja(propios[2], 'en_revision'); pet({ equipo_id: propios[2].id, estado: 'aprobada', hace: 8 });
  baja(otros[0], 'en_dictamen'); pet({ equipo_id: otros[0].id, estado: 'enviada', hace: 2 });
  pet({ tipo: 'ampliacion', area_id: area(1), equipo_requerido: 'Monitor de signos vitales', cantidad: 4, justificacion: 'Se abrieron 4 camas nuevas y se comparten los monitores', estado: 'aprobada', proyecto_id: 902, hace: 15 });
  pet({ tipo: 'nueva_tecnologia', area_id: area(2), equipo_requerido: 'Ultrasonido portátil para punto de atención', cantidad: 1, finalidad: 'ampliar_cartera', justificacion: 'Hoy se refiere a los pacientes a otro hospital', estado: 'revisada', hace: 4 });
  s.proyectoEquipos.push({ equipo_id: otros[1].id, proyecto_id: 901 });

  await entrar(page, correo('unidad'));
  await page.locator('#tabla tbody tr').nth(3).getByRole('button', { name: 'Más acciones' }).click(); await foto('1_unidad_menu_mas.png');
  await page.locator('#tabla tbody tr').nth(3).getByRole('button', { name: 'Pedir sustitución' }).click();
  await d.getByLabel('Justificación').fill('Falla repetida y el fabricante ya no surte la refacción'); await foto('2_unidad_pedir_sustitucion.png');
  await d.getByRole('button', { name: 'Enviar petición' }).click(); await d.waitFor({ state: 'detached' });
  await ir('Necesidades'); await page.getByRole('button', { name: 'Pedir equipo' }).click(); await foto('3_unidad_que_necesita.png');
  await d.getByRole('radio', { name: 'Ampliar un servicio' }).check(); await d.getByRole('button', { name: 'Continuar' }).click();
  await d.locator('[name="area_id"]').selectOption({ index: 1 }); await d.getByLabel('Equipo que necesita').pressSequentially('monitor'); await foto('4_unidad_ampliacion.png');
  await d.getByRole('button', { name: 'Cancelar' }).click(); await foto('5_unidad_peticiones.png');
  await salir(page);
  await entrar(page, correo('oficina_regional')); await ir('Necesidades');
  await page.locator('#tabla-necesidades').getByRole('button', { name: 'Revisar' }).first().click(); await foto('6_region_revisar.png');
  await d.getByRole('button', { name: 'Cancelar' }).click(); await salir(page);
  await entrar(page, correo('coordinacion')); await ir('Necesidades'); await foto('7_coordinacion_peticiones.png');
  await page.getByRole('button', { name: 'Seguimiento de sustituciones' }).click(); await foto('8_seguimiento_sustituciones.png');
  await ir('Proyectos'); await page.locator('#tabla-proyectos tr', { hasText: 'PS-0004' }).getByRole('button').click(); await foto('9_proyecto.png');
  await d.getByRole('button', { name: 'Cancelar' }).click(); await ir('Bajas'); await foto('10_bajas.png');
});
