const { test, expect } = require('@playwright/test');
const XLSX = require('xlsx');
const { instalarMock, entrar } = require('./mock');

const sinImprimir = (page) => page.evaluate(() => { window.print = () => { window._impreso = document.getElementById('impresion').innerText; }; });
const impreso = (page) => page.evaluate(() => window._impreso || '');
const FOTO = { name: 'foto.png', mimeType: 'image/png',
  buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==', 'base64') };

test('v1.9: reporte de la visita de validación en PDF y Excel', async ({ page }) => {
  const s = await instalarMock(page);
  await entrar(page, 'coord@test');
  await page.getByRole('button', { name: 'Herramientas' }).click();
  await page.getByRole('button', { name: 'Validación de inventarios' }).click();
  await page.getByRole('button', { name: 'Nueva visita' }).click();
  const d = page.locator('dialog');
  await d.locator('select[name="clues"]').selectOption('SLTEST000001');
  await d.getByLabel('Porcentaje a validar').fill('100');
  await d.getByRole('button', { name: 'Crear visita' }).click();
  await expect(page.locator('#tabla-muestra tbody tr')).toHaveCount(3);
  await sinImprimir(page);

  // Mientras sigue en curso el reporte sale como preliminar.
  await page.getByRole('button', { name: 'Reporte en PDF' }).click();
  await expect.poll(() => impreso(page)).toContain('PRELIMINAR');

  // EM-000001 se encuentra en otra área y sin funcionar; EM-000002 coincide; el tercero no se localiza.
  await page.locator('#tabla-muestra tr', { hasText: 'EM-000001' }).getByRole('button', { name: 'Encontrado' }).click();
  await d.getByLabel('Estado en que se encontró').selectOption('no_funcional');
  await d.getByLabel('Área donde se encontró').selectOption({ label: 'Urgencias' });
  await d.getByLabel('Foto').setInputFiles(FOTO);
  await d.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.locator('#aviso')).toContainText('Equipo validado');
  await page.locator('#tabla-muestra tr', { hasText: 'EM-000002' }).getByRole('button', { name: 'Encontrado' }).click();
  await d.getByLabel('Foto').setInputFiles(FOTO);
  await d.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.locator('#aviso')).toContainText('Equipo validado');
  await page.getByRole('button', { name: 'Registrar equipo no inventariado' }).click();
  await d.getByLabel('Nombre del equipo').fill('Electrocardiógrafo');
  await d.getByLabel('Serie').fill('ECG-77');
  await d.getByLabel('Foto').setInputFiles(FOTO);
  await d.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.locator('#tabla-sobrantes')).toContainText('Electrocardiógrafo');
  await page.getByRole('button', { name: 'Cerrar visita' }).click();
  await d.getByLabel('Observaciones').fill('Recorrido con el jefe de conservación');
  await d.getByRole('button', { name: 'Cerrar visita' }).click();
  await expect(page.locator('#aviso')).toContainText('Visita cerrada');
  await sinImprimir(page);

  await page.getByRole('button', { name: 'Reporte en PDF' }).click();
  await expect.poll(() => impreso(page)).toContain('Reporte de validación · VV-00001');
  const t = await impreso(page);
  expect(t).not.toContain('PRELIMINAR');
  expect(t).toMatch(/Coinciden con el inventario\s*1\s*33 %/);
  expect(t).toMatch(/Encontrados con diferencias\s*1/);
  expect(t).toMatch(/No localizados\s*1/);
  expect(t).toContain('Estado: Funcional → No funcional');
  expect(t).toContain('Urgencias');
  expect(t).toContain('ECG-77');
  expect(t).toContain('Recorrido con el jefe de conservación');
  expect(t).toContain('Responsable de la unidad');
  expect(t).toMatch(/Validaron\s*Coordinación/);

  const [descarga] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Reporte en Excel' }).click()]);
  expect(descarga.suggestedFilename()).toBe('reporte_validacion_VV-00001.xlsx');
  const libro = XLSX.readFile(await descarga.path());
  expect(libro.SheetNames).toEqual(['Resumen', 'Muestra', 'No inventariados']);
  const muestra = XLSX.utils.sheet_to_json(libro.Sheets.Muestra);
  expect(muestra).toHaveLength(3);
  expect(muestra.find(f => f.Folio === 'EM-000001')).toMatchObject({ Resultado: 'Con diferencias', 'Área encontrada': 'Urgencias', 'Estado encontrado': 'No funcional' });
  expect(muestra.find(f => f.Folio === 'EM-000002').Resultado).toBe('Coincide');
  expect(muestra.filter(f => f.Resultado === 'No localizado')).toHaveLength(1);
  expect(XLSX.utils.sheet_to_json(libro.Sheets['No inventariados'])[0]).toMatchObject({ Equipo: 'Electrocardiógrafo', Serie: 'ECG-77' });
  expect(s.visitas[0].estado).toBe('cerrada');
});
