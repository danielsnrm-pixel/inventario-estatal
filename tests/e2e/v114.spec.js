const { test, expect } = require('@playwright/test');
const XLSX = require('xlsx');
const { instalarMock, entrar, salir, accionEquipo } = require('./mock');

// v1.14.0: necesidades de equipo (sustitución, ampliación, nueva tecnología) y su enlace con dictamen y proyecto.
const pestana = (page, name) => page.locator('#pestanas').getByRole('button', { name, exact: true }).click();
const tabla = (page) => page.locator('#tabla-necesidades');

test('v1.14: una sustitución de punta a punta: petición, dictamen, aprobación, proyecto y seguimiento', async ({ page }) => {
  const s = await instalarMock(page);
  s.proyectos.push({ id: 50, folio: 'PS-0001', nombre: 'Monitores 2027', ejercicio: 2027, estado: 'en_gestion', creado_en: '2026-12-15T00:00:00Z' });
  const d = page.locator('dialog');
  await entrar(page, 'unidad.a@test');
  await accionEquipo(page.locator('#tabla tr', { hasText: 'EM-000002' }), 'Pedir sustitución');
  await expect(d).toContainText('A-MON-1');
  await expect(d).toContainText('se inicia el dictamen de baja');
  // Los datos del equipo ya vienen puestos.
  await expect(d.getByLabel('Equipo que lo sustituye')).toHaveValue('Monitor de signos vitales');
  await expect(d).toContainText('Clave CNIS 531.002');
  await d.getByLabel('Justificación').fill('Pantalla rota, sin refacción');
  await d.getByRole('button', { name: 'Enviar petición' }).click();
  await expect(page.locator('#aviso')).toContainText('Petición NE-00001 enviada; la revisará su oficina regional');
  expect(s.necesidades[0]).toMatchObject({ tipo: 'sustitucion', equipo_id: 2, cnis_clave: '531.002', estado: 'enviada' });
  expect(s.bajas[0]).toMatchObject({ equipo_id: 2, estado: 'solicitada', motivo: 'Pantalla rota, sin refacción' });
  await pestana(page, 'Necesidades');
  await expect(tabla(page)).toContainText('SB-00001');
  await expect(tabla(page).getByRole('button', { name: 'Revisar' })).toHaveCount(0);
  // En Bajas se ve la petición y ya no se ofrece pedirla otra vez.
  await pestana(page, 'Bajas');
  await expect(page.locator('#tabla-bajas')).toContainText('NE-00001 · Por revisar en la región');
  await expect(page.locator('#tabla-bajas').getByRole('button', { name: 'Pedir sustitución' })).toHaveCount(0);
  await salir(page);

  await entrar(page, 'regional.centro@test');
  await pestana(page, 'Necesidades');
  await tabla(page).getByRole('button', { name: 'Revisar' }).click();
  await expect(d.getByLabel('Resultado').locator('option')).toHaveText(['Elegir…', 'Dar visto bueno y enviar a Coordinación', 'Regresar a la unidad para corrección']);
  await d.getByLabel('Resultado').selectOption('revisada');
  await d.getByRole('button', { name: 'Guardar' }).click();
  await expect(tabla(page)).toContainText('Por decidir en Coordinación');
  await salir(page);

  await entrar(page, 'coord@test');
  await pestana(page, 'Necesidades');
  await tabla(page).getByRole('button', { name: 'Revisar' }).click();
  await expect(d).toContainText('Aprobar la petición no autoriza la baja');
  await d.getByLabel('Resultado').selectOption('aprobada');
  await d.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.locator('#n-resumen')).toContainText('Aprobadas sin proyecto: 1');
  expect(s.bajas[0].estado).toBe('solicitada');
  await tabla(page).getByRole('button', { name: 'Agregar a proyecto' }).click();
  await d.getByLabel('Proyecto').selectOption('50');
  await d.getByRole('button', { name: 'Guardar' }).click();
  await expect(tabla(page)).toContainText('PS-0001 · Monitores 2027');
  expect(s.proyectoEquipos).toMatchObject([{ equipo_id: 2, proyecto_id: 50 }]);
  await tabla(page).getByRole('button', { name: 'Ver', exact: true }).click();
  await expect(d.locator('ul.notas li')).toHaveCount(3);
  await d.getByRole('button', { name: 'Cerrar' }).click();
  await pestana(page, 'Proyectos');
  await page.locator('#tabla-proyectos').getByRole('button', { name: 'Ver y editar' }).click();
  await expect(d).toContainText('NE-00001');
  await expect(d).toContainText('SB-00001');
  await d.getByRole('button', { name: 'Cancelar' }).click();
  await salir(page);

  await entrar(page, 'unidad.a@test');
  await pestana(page, 'Necesidades');
  await page.getByRole('button', { name: 'Seguimiento de sustituciones' }).click();
  const seg = page.locator('#tabla-seguimiento');
  for (const t of ['EM-000002', 'NE-00001', 'Aprobada', 'SB-00001', 'PS-0001 · Monitores 2027', 'Terminar el dictamen y enviarlo a revisión']) await expect(seg).toContainText(t);
  await page.locator('#s-falta').selectOption('proyecto');
  await expect(seg).toContainText('Sin equipos a sustituir');
  await page.locator('#s-falta').selectOption('dictamen');
  s.bajas[0].estado = 'autorizada'; s.equipos[1].estado_registro = 'baja';
  await page.getByRole('button', { name: 'Seguimiento de sustituciones' }).click();
  await expect(seg).toContainText('Sigue el proyecto (en gestión)');
  const [desc] = await Promise.all([page.waitForEvent('download'), page.locator('#s-excel').click()]);
  const [fila] = XLSX.utils.sheet_to_json(Object.values(XLSX.readFile(await desc.path()).Sheets)[0]);
  expect(fila).toMatchObject({ Folio: 'EM-000002', Petición: 'NE-00001', Dictamen: 'SB-00001', Proyecto: 'PS-0001', 'Estado del dictamen': 'Autorizada' });
  // Y también desde el expediente del equipo.
  await seg.getByRole('button', { name: 'Expediente' }).click();
  await expect(page.locator('.ficha')).toContainText('NE-00001 · Aprobada');
  await expect(page.locator('.ficha')).toContainText('SB-00001 · Autorizada');
});

test('v1.14: ampliación con el catálogo CNIS; la región la regresa y la unidad la corrige', async ({ page }) => {
  const s = await instalarMock(page), d = page.locator('dialog');
  await entrar(page, 'unidad.a@test');
  await pestana(page, 'Necesidades');
  await page.getByRole('button', { name: 'Pedir equipo' }).click();
  await d.getByRole('radio', { name: 'Ampliar un servicio' }).check();
  await d.getByRole('button', { name: 'Continuar' }).click();
  await d.locator('[name="area_id"]').selectOption({ label: 'Urgencias' });
  await d.getByLabel('Equipo que necesita').pressSequentially('ventilador volumetrico'); // sin acento
  await d.locator('#ne-sugerencias button').click();
  await expect(d).toContainText('Clave CNIS 531.001');
  await d.getByLabel('Cantidad').fill('3');
  await d.getByLabel('Justificación').fill('Más camas');
  await d.getByRole('button', { name: 'Enviar petición' }).click();
  await expect(tabla(page)).toContainText('Ventilador volumétrico');
  expect(s.necesidades[0]).toMatchObject({ tipo: 'ampliacion', clues: 'SLTEST000001', area_id: 1, cnis_clave: '531.001', cantidad: 3 });
  expect(s.bajas).toHaveLength(0);
  await salir(page);

  await entrar(page, 'regional.centro@test');
  await pestana(page, 'Necesidades');
  await tabla(page).getByRole('button', { name: 'Revisar' }).click();
  await d.getByLabel('Resultado').selectOption('devuelta');
  await d.getByRole('button', { name: 'Guardar' }).click();
  await expect(d).toBeVisible(); // regresar sin nota no se envía
  await d.getByLabel('Nota').fill('Indique cuántas camas');
  await d.getByRole('button', { name: 'Guardar' }).click();
  await expect(tabla(page)).toContainText('Por corregir en la unidad');
  await salir(page);

  await entrar(page, 'unidad.a@test');
  await pestana(page, 'Necesidades');
  await tabla(page).getByRole('button', { name: 'Corregir' }).click();
  await expect(d).toContainText('Se regresó por: Indique cuántas camas');
  await expect(d.getByLabel('Cantidad')).toHaveValue('3');
  await d.getByLabel('Justificación').fill('4 camas nuevas en urgencias');
  await d.getByRole('button', { name: 'Enviar de nuevo' }).click();
  await expect(tabla(page)).toContainText('Por revisar en la región');
  expect(s.necesidades[0]).toMatchObject({ justificacion: '4 camas nuevas en urgencias', cnis_clave: '531.001', area_id: 1 });
  await tabla(page).getByRole('button', { name: 'Cancelar' }).click();
  await d.getByLabel('Por qué se cancela').fill('Ya no se requiere');
  await d.getByRole('button', { name: 'Cancelar petición' }).click();
  await expect(tabla(page)).toContainText('Sin peticiones de equipo');
});

test('v1.14: nueva tecnología fuera del catálogo; Coordinación la pide por la unidad y la pone en un proyecto', async ({ page }) => {
  const s = await instalarMock(page), d = page.locator('dialog');
  s.proyectos.push({ id: 50, folio: 'PS-0001', nombre: 'Imagen 2027', ejercicio: 2027, estado: 'planeacion', creado_en: '2026-12-15T00:00:00Z' });
  await entrar(page, 'coord@test');
  await pestana(page, 'Necesidades');
  await page.getByRole('button', { name: 'Pedir equipo' }).click();
  await d.getByRole('radio', { name: 'Nueva tecnología' }).check();
  await d.getByRole('button', { name: 'Continuar' }).click();
  await d.locator('[name="clues"]').selectOption({ label: 'Hospital de Prueba A' });
  await d.locator('[name="area_id"]').selectOption({ label: 'Urgencias' });
  await d.getByLabel('Para qué').selectOption({ label: 'Ampliar la cartera de servicios' });
  await d.getByLabel('Equipo que necesita').fill('Tomógrafo de 64 cortes');
  await expect(d).toContainText('Sin clave CNIS');
  await d.getByLabel('Justificación').fill('Hoy se refiere a otra unidad');
  await d.getByRole('button', { name: 'Enviar petición' }).click();
  await expect(tabla(page)).toContainText('Por decidir en Coordinación');
  await tabla(page).getByRole('button', { name: 'Revisar' }).click();
  await d.getByLabel('Resultado').selectOption('aprobada');
  await d.getByRole('button', { name: 'Guardar' }).click();
  await tabla(page).getByRole('button', { name: 'Agregar a proyecto' }).click();
  await d.getByLabel('Proyecto').selectOption('50');
  await d.getByRole('button', { name: 'Guardar' }).click();
  await expect(tabla(page).getByRole('button', { name: 'Cambiar proyecto' })).toBeVisible();
  await salir(page);
  // La unidad ve el proyecto que atiende su petición, sin costos ni edición.
  await entrar(page, 'unidad.a@test');
  await pestana(page, 'Proyectos');
  await expect(page.locator('#tabla-proyectos')).toContainText('+ 1 por ampliación o nuevos');
  await page.locator('#tabla-proyectos').getByRole('button', { name: 'Ver equipos' }).click();
  await expect(d).toContainText('Tomógrafo de 64 cortes');
  await expect(d.locator('input[type="checkbox"]')).toHaveCount(0);
  await d.getByRole('button', { name: 'Cerrar' }).click();
  await salir(page);
  await entrar(page, 'coord@test');
  await pestana(page, 'Proyectos');
  await page.locator('#tabla-proyectos').getByRole('button', { name: 'Ver y editar' }).click();
  await d.getByLabel('Quitar NE-00001').check();
  await d.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.locator('#aviso')).toContainText('Proyecto guardado');
  expect(s.necesidades[0].proyecto_id).toBe(null);
});

test('v1.14: desde Bajas se pide la sustitución y se enlaza al dictamen que ya existe', async ({ page }) => {
  const s = await instalarMock(page), d = page.locator('dialog');
  s.bajas.push({ id: 90, folio: 'SB-00001', equipo_id: 3, clues: 'SLTEST000001', motivo: 'Sin refacciones', estado: 'autorizada', estado_equipo_anterior: 'no_funcional', dictamen: {}, solicitada_por_nombre: 'X', solicitada_en: '2026-12-10T00:00:00Z', cerrada_en: '2026-12-12T00:00:00Z' });
  s.equipos[2].estado_registro = 'baja';
  await entrar(page, 'unidad.a@test');
  await pestana(page, 'Bajas');
  await page.locator('#b-estado').selectOption('todas');
  await page.locator('#tabla-bajas').getByRole('button', { name: 'Pedir sustitución' }).click();
  await expect(d).toContainText('SB-00001 (Autorizada). Se enlaza a esta petición.');
  await expect(d.getByLabel('Justificación')).toHaveValue('Sin refacciones');
  await d.getByRole('button', { name: 'Enviar petición' }).click();
  await expect(page.locator('#tabla-bajas')).toContainText('NE-00001');
  expect(s.bajas).toHaveLength(1);
  // Buscándolo: el que ya se pidió no se puede elegir otra vez.
  await accionEquipoPedido(page, d);
});
async function accionEquipoPedido(page, d) {
  await pestana(page, 'Inventario');
  await accionEquipo(page.locator('#tabla tr', { hasText: 'EM-000001' }), 'Pedir sustitución');
  await d.getByLabel('Justificación').fill('x');
  await d.getByRole('button', { name: 'Enviar petición' }).click();
  await expect(page.locator('#aviso')).toContainText('NE-00002');
  await pestana(page, 'Necesidades');
  await page.getByRole('button', { name: 'Pedir equipo' }).click();
  await d.getByRole('radio', { name: 'Sustituir un equipo' }).check();
  await d.getByRole('button', { name: 'Continuar' }).click();
  await d.getByLabel('Buscar equipo').fill('EM-000001');
  await d.getByRole('button', { name: 'Buscar' }).click();
  await expect(d.locator('#cb-resultados')).toContainText('Ya pedido');
  await d.getByLabel('Buscar equipo').fill('EM-000002');
  await d.getByRole('button', { name: 'Buscar' }).click();
  await d.getByRole('button', { name: 'Elegir' }).click();
  await expect(d.getByLabel('Equipo que lo sustituye')).toHaveValue('Monitor de signos vitales');
}

for (const ancho of [1366, 390]) test(`v1.14: las ventanas de petición no se cortan (${ancho} px)`, async ({ page }) => {
  const s = await instalarMock(page);
  s.equipos[1].nombre_original = 'MONITOR DE SIGNOS VITALES CON TODOS LOS ACCESORIOS '.repeat(3);
  await page.setViewportSize({ width: ancho, height: 800 });
  await entrar(page, 'unidad.a@test');
  await accionEquipo(page.locator('#tabla tr', { hasText: 'EM-000002' }), 'Pedir sustitución');
  const d = page.locator('dialog');
  await d.getByLabel('Equipo que lo sustituye').pressSequentially(' ');
  expect(await d.evaluate(e => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
});

for (const usuario of ['unidad.a@test', 'coord@test']) test(`v1.14: Peticiones y Seguimiento caben a lo ancho (${usuario}, 1366 px)`, async ({ page }) => {
  const s = await instalarMock(page), largo = 'Sustitución de equipo médico en 4 establecimientos de segundo nivel y 2 de tercer nivel';
  s.equipos[0].nombre_original = 'VENTILADOR VOLUMÉTRICO ADULTO PEDIÁTRICO NEONATAL CON HUMIDIFICADOR';
  s.proyectos.push({ id: 50, folio: 'PS-0001', nombre: largo, ejercicio: 2027, estado: 'en_adquisicion', creado_en: '2026-12-15T00:00:00Z' });
  s.proyectoEquipos.push({ equipo_id: 1, proyecto_id: 50 });
  s.bajas.push({ id: 90, folio: 'SB-00001', equipo_id: 1, clues: 'SLTEST000001', motivo: 'x', estado: 'en_revision', dictamen: {}, solicitada_en: '2026-12-10T00:00:00Z' });
  s.necesidades.push({ id: 91, folio: 'NE-00001', tipo: 'sustitucion', clues: 'SLTEST000001', area_id: 2, equipo_id: 1, equipo_requerido: 'Ventilador volumétrico adulto, pediátrico y neonatal', cantidad: 1, justificacion: 'x', estado: 'aprobada', solicitada_por_nombre: 'X', solicitada_en: '2026-12-10T00:00:00Z' },
    { id: 92, folio: 'NE-00002', tipo: 'nueva_tecnologia', clues: 'SLTEST000001', area_id: 2, equipo_id: null, equipo_requerido: 'Tomógrafo', cantidad: 1, finalidad: 'actualizacion', justificacion: 'x', estado: 'revisada', solicitada_por_nombre: 'X', solicitada_en: '2026-12-10T00:00:00Z' });
  await page.setViewportSize({ width: 1366, height: 700 });
  await entrar(page, usuario);
  await pestana(page, 'Necesidades');
  const sobra = () => page.locator('.desplazable:visible').evaluate(e => e.scrollWidth - e.clientWidth);
  await expect(tabla(page)).toContainText('NE-00002');
  expect(await sobra()).toBeLessThanOrEqual(0);
  await page.getByRole('button', { name: 'Seguimiento de sustituciones' }).click();
  await expect(page.locator('#tabla-seguimiento')).toContainText('Coordinación revisa el dictamen');
  expect(await sobra()).toBeLessThanOrEqual(0);
});
