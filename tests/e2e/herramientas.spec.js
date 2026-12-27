const { test, expect } = require('@playwright/test');
const { instalarMock, entrar, salir } = require('./mock');

test('la unidad busca una clave CNIS sin acentos y no ve costos', async ({ page }) => {
  await instalarMock(page);
  await entrar(page, 'unidad.a@test');
  await page.getByRole('button', { name: 'Herramientas' }).click();
  await page.locator('#vista-herramientas').getByLabel('Catálogo').selectOption('inventario');
  await expect(page.locator('#tabla-cnis tbody tr')).toHaveCount(3);
  await page.locator('#vista-herramientas').getByLabel('Buscar').fill('volumetrico');
  await expect(page.locator('#tabla-cnis tbody tr')).toHaveCount(1);
  await expect(page.locator('#tabla-cnis')).toContainText('531.001');
  await expect(page.locator('#tabla-cnis')).not.toContainText('Costo');
  await page.locator('#vista-herramientas').getByLabel('Buscar').fill('');
  await page.locator('#vista-herramientas').getByLabel('Criticidad').selectOption('1');
  await expect(page.locator('#tabla-cnis tbody tr')).toHaveCount(2);
});

test('Coordinación ve el costo de referencia en el buscador CNIS', async ({ page }) => {
  await instalarMock(page);
  await entrar(page, 'coord@test');
  await page.getByRole('button', { name: 'Herramientas' }).click();
  await page.locator('#vista-herramientas').getByLabel('Buscar').fill('531.001');
  await expect(page.locator('#tabla-cnis')).toContainText('Costo de referencia');
  await expect(page.locator('#tabla-cnis')).toContainText('850,000');
});

test('la unidad reporta una falla, la región la ve y Coordinación la resuelve', async ({ page }) => {
  const s = await instalarMock(page);
  await entrar(page, 'unidad.a@test');
  await page.getByRole('button', { name: 'Herramientas' }).click();
  await page.getByRole('button', { name: 'Reportes de falla' }).click();
  await page.getByRole('button', { name: 'Reportar falla' }).click();
  const d = page.locator('dialog');
  // Desde la 0036 se reporta todo el equipo médico de la unidad, no solo el de alta tecnología.
  await expect(d.getByLabel('Equipo').locator('option')).toHaveCount(4);
  await d.getByLabel('Equipo').selectOption({ label: 'EM-000001 · VENTILADOR · Hamilton C1 · S/N A-VENT-1' });
  await d.getByLabel('¿Qué falla presenta?').fill('Alarma de presión alta constante');
  await d.getByLabel('Nombre de quien reporta').fill('Enf. Ruiz');
  await d.getByRole('button', { name: 'Enviar reporte' }).click();
  await expect(page.locator('#aviso')).toContainText('Reporte RF-00001 registrado');
  await expect(page.locator('#tabla-fallas')).toContainText('Alarma de presión alta constante');
  await page.locator('#tabla-fallas tr', { hasText: 'RF-00001' }).getByRole('button', { name: 'Seguimiento' }).click();
  await d.getByLabel('Agregar nota').fill('Se apagó y se cambió a otro ventilador');
  await d.getByRole('button', { name: 'Agregar nota' }).click();
  await expect(page.locator('#aviso')).toContainText('Nota agregada');
  await salir(page);

  await entrar(page, 'regional.centro@test');
  await page.getByRole('button', { name: 'Herramientas' }).click();
  await page.getByRole('button', { name: 'Reportes de falla' }).click();
  await expect(page.locator('#tabla-fallas')).toContainText('RF-00001');
  await expect(page.getByRole('button', { name: 'Reportar falla' })).toHaveCount(0);
  await salir(page);

  await entrar(page, 'coord@test');
  await page.getByRole('button', { name: 'Herramientas' }).click();
  await page.getByRole('button', { name: 'Reportes de falla' }).click();
  await page.locator('#tabla-fallas tr', { hasText: 'RF-00001' }).getByRole('button', { name: 'Seguimiento' }).click();
  await expect(d).toContainText('Se apagó y se cambió a otro ventilador');
  await d.getByLabel('¿Qué sigue?').selectOption('resolver');
  await d.getByLabel('Proveedor que atiende').fill('Biomédica del Centro');
  await d.getByLabel('Diagnóstico').fill('Sensor de presión dañado');
  await d.getByLabel('Acciones realizadas').fill('Se cambió el sensor de presión');
  await d.getByLabel('Técnico responsable').fill('Téc. Lara');
  await d.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.locator('#aviso')).toContainText('SV-00001');
  expect(s.fallas[0]).toMatchObject({ estado: 'resuelto', proveedor: 'Biomédica del Centro' });
  // Por defecto solo se listan los pendientes.
  await expect(page.locator('#tabla-fallas')).toContainText('Sin reportes');
});

// PNG de 2×2 px para simular la foto tomada con el teléfono.
const FOTO = { name: 'foto.png', mimeType: 'image/png',
  buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==', 'base64') };

test('Coordinación valida una muestra con foto y la unidad ve el resultado al cerrar', async ({ page }) => {
  const s = await instalarMock(page);
  await entrar(page, 'coord@test');
  await page.getByRole('button', { name: 'Herramientas' }).click();
  await page.getByRole('button', { name: 'Validación de inventarios' }).click();
  await page.getByRole('button', { name: 'Nueva visita' }).click();
  const d = page.locator('dialog');
  await d.locator('select[name="clues"]').selectOption('SLTEST000001');
  await d.getByLabel('Porcentaje a validar').fill('60');
  await expect(d.locator('#v-cuenta')).toContainText('3 equipo(s) en el inventario; la muestra será de 2');
  await d.getByRole('button', { name: 'Crear visita' }).click();
  await expect(page.locator('#tabla-muestra tbody tr')).toHaveCount(2);

  // El ventilador se encuentra en otra área y sin funcionar.
  await page.locator('#tabla-muestra tr', { hasText: 'EM-000001' }).getByRole('button', { name: 'Encontrado' }).click();
  await d.getByLabel('Estado en que se encontró').selectOption('no_funcional');
  await d.getByLabel('Área donde se encontró').selectOption({ label: 'Urgencias' });
  await d.getByRole('button', { name: 'Guardar' }).click();
  // Sin foto el formulario no se envía.
  await expect(d).toBeVisible();
  await d.getByLabel('Foto').setInputFiles(FOTO);
  await d.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.locator('#aviso')).toContainText('Equipo validado');
  expect(Object.keys(s.fotos)[0]).toMatch(/^\d+\/1-\d+\.jpg$/);

  await page.getByRole('button', { name: 'Registrar equipo no inventariado' }).click();
  await d.getByLabel('Nombre del equipo').fill('Electrocardiógrafo');
  await d.getByLabel('Foto').setInputFiles(FOTO);
  await d.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.locator('#tabla-sobrantes')).toContainText('Electrocardiógrafo');

  await page.getByRole('button', { name: 'Cerrar visita' }).click();
  await expect(d).toContainText('Quedan 1 equipos pendientes');
  await d.getByRole('button', { name: 'Cerrar visita' }).click();
  await expect(page.locator('#aviso')).toContainText('Visita cerrada');
  expect(s.equipos[0]).toMatchObject({ estado: 'no_funcional', area_id: 1 });
  await page.locator('#tabla-sobrantes').getByRole('button', { name: 'Dar de alta' }).click();
  await expect(page.locator('#tabla-sobrantes')).toContainText('Alta EM-');
  await salir(page);

  await entrar(page, 'unidad.a@test');
  await page.getByRole('button', { name: 'Herramientas' }).click();
  await page.getByRole('button', { name: 'Validación de inventarios' }).click();
  await expect(page.getByRole('button', { name: 'Nueva visita' })).toHaveCount(0);
  await page.locator('#tabla-visitas').getByRole('button', { name: 'Abrir' }).click();
  await expect(page.locator('.resumen')).toContainText('50 %');
  await page.locator('#tabla-muestra tr', { hasText: 'EM-000001' }).getByRole('button', { name: 'Ver foto' }).click();
  await expect(d.locator('img.foto')).toBeVisible();
});

test('la unidad no ve una visita en curso', async ({ page }) => {
  const s = await instalarMock(page);
  s.visitas.push({ id: 900, folio: 'VV-00009', clues: 'SLTEST000001', fecha: '2026-12-13', porcentaje: 10, estado: 'en_curso', creada_por_nombre: 'Coordinación' });
  await entrar(page, 'unidad.a@test');
  await page.getByRole('button', { name: 'Herramientas' }).click();
  await page.getByRole('button', { name: 'Validación de inventarios' }).click();
  await expect(page.locator('#tabla-visitas')).toContainText('Sin visitas');
});

test('Coordinación define la muestra por criterios', async ({ page }) => {
  const s = await instalarMock(page);
  await entrar(page, 'coord@test');
  await page.getByRole('button', { name: 'Herramientas' }).click();
  await page.getByRole('button', { name: 'Validación de inventarios' }).click();
  await page.getByRole('button', { name: 'Nueva visita' }).click();
  const d = page.locator('dialog');
  await d.locator('select[name="clues"]').selectOption('SLTEST000001');
  await d.getByLabel(/Definida/).check();
  // Solo ofrece lo que existe en la unidad.
  await expect(d.getByLabel(/Clasificación/).locator('option')).toHaveText(['Cualquiera', 'EQUIPO ELECTROMÉDICO', 'QUIRÓFANO/UNIDAD DE CUIDADOS INTENSIVOS']);
  await d.getByLabel(/Clasificación/).selectOption('EQUIPO ELECTROMÉDICO');
  await d.getByLabel('Criticidad').selectOption('1');
  await d.getByLabel('Porcentaje a validar').fill('100');
  await expect(d.locator('#v-cuenta')).toContainText('1 equipo(s) cumplen los criterios; la muestra será de 1. Se validarán todos.');
  await d.getByRole('button', { name: 'Crear visita' }).click();
  await expect(page.locator('#tabla-muestra tbody tr')).toHaveCount(1);
  await expect(page.locator('#tabla-muestra')).toContainText('EM-000003');
  await expect(page.locator('main')).toContainText('muestra definida del 100 % de los equipos con clasificación / grupo: EQUIPO ELECTROMÉDICO, criticidad: 1 · soporte de vida');
  expect(s.visitas[0].criterios).toEqual({ clasificacion: 'EQUIPO ELECTROMÉDICO', criticidad: 1 });
  await page.getByRole('button', { name: /Todas las visitas/ }).click();
  await expect(page.locator('#tabla-visitas')).toContainText('Definida');
});
