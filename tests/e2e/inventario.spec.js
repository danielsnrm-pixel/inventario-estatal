const { test, expect } = require('@playwright/test');
const XLSX = require('xlsx');
const { instalarMock, entrar } = require('./mock');

test('la unidad ve solo su inventario y sin costos', async ({ page }) => {
  await instalarMock(page);
  await entrar(page, 'unidad.a@test');
  await expect(page.locator('#tabla tbody tr')).toHaveCount(3);
  await expect(page.locator('#tabla')).not.toContainText('C-DESF-1');
  await expect(page.locator('#tabla th', { hasText: 'Costo' })).toHaveCount(0);
});

test('filtrar por estado', async ({ page }) => {
  await instalarMock(page);
  await entrar(page, 'unidad.a@test');
  await page.locator('select[name="estado"]').selectOption('no_funcional');
  await expect(page.locator('#tabla tbody tr')).toHaveCount(1);
  await expect(page.locator('#tabla tbody')).toContainText('A-MON-1');
});

test('cambiar estado persiste al recargar la vista', async ({ page }) => {
  const s = await instalarMock(page);
  await entrar(page, 'unidad.a@test');
  await page.locator('tr', { hasText: 'A-VENT-1' }).getByLabel('Estado').selectOption('espera_baja');
  await expect(page.locator('#aviso')).toHaveText('Cambio guardado');
  expect(s.equipos.find(e => e.serie === 'A-VENT-1').estado).toBe('espera_baja');
  await page.getByRole('button', { name: 'Inventario' }).click();
  await expect(page.locator('tr', { hasText: 'A-VENT-1' }).getByLabel('Estado')).toHaveValue('espera_baja');
});

test('descargar Excel con lo filtrado', async ({ page }) => {
  await instalarMock(page);
  await entrar(page, 'unidad.a@test');
  await page.locator('select[name="criticidad"]').selectOption('1');
  await expect(page.locator('#tabla tbody tr')).toHaveCount(2);
  await page.getByRole('button', { name: 'Descargar Excel' }).click();
  const d = page.locator('dialog');
  await expect(d).toContainText('Criticidad: 1');
  await expect(d.getByLabel(/Solo los que cumplen el filtro/)).toBeChecked();
  const [descarga] = await Promise.all([page.waitForEvent('download'), d.getByRole('button', { name: 'Descargar' }).click()]);
  expect(descarga.suggestedFilename()).toMatch(/_filtrado_/);
  const libro = XLSX.readFile(await descarga.path());
  const filas = XLSX.utils.sheet_to_json(libro.Sheets[libro.SheetNames[0]]);
  expect(filas).toHaveLength(2);
  expect(Object.keys(filas[0])).not.toContain('Costo');

  // Con el mismo filtro puede pedir todo el inventario de la unidad.
  await page.getByRole('button', { name: 'Descargar Excel' }).click();
  await d.getByLabel(/Todos los equipos de la unidad/).check();
  const [todo] = await Promise.all([page.waitForEvent('download'), d.getByRole('button', { name: 'Descargar' }).click()]);
  expect(XLSX.utils.sheet_to_json(XLSX.readFile(await todo.path()).Sheets.Inventario)).toHaveLength(3);
});

test('Coordinación descarga solo lo filtrado de varias unidades', async ({ page }) => {
  await instalarMock(page);
  await entrar(page, 'coord@test');
  await page.locator('input[name="texto"]').fill('desfibrilador');
  await expect(page.locator('#tabla tbody tr')).toHaveCount(2);
  await page.getByRole('button', { name: 'Descargar Excel' }).click();
  const d = page.locator('dialog');
  await d.getByPlaceholder('Buscar unidad…').fill('hospital');
  await expect(d.getByLabel('Centro de Salud Prueba B')).toBeHidden();
  await d.getByLabel('Hospital de Prueba C').check();
  const [descarga] = await Promise.all([page.waitForEvent('download'), d.getByRole('button', { name: 'Descargar' }).click()]);
  const filas = XLSX.utils.sheet_to_json(XLSX.readFile(await descarga.path()).Sheets.Inventario);
  expect(filas.map(f => f.Serie)).toEqual(['C-DESF-1']);
  expect(descarga.suggestedFilename()).toMatch(/^inventario_SLTEST000003_filtrado_/);
});

test('coordinación ve todas las unidades y la columna de costo', async ({ page }) => {
  await instalarMock(page);
  await entrar(page, 'coord@test');
  await expect(page.locator('#tabla tbody tr')).toHaveCount(4);
  await expect(page.locator('#tabla th', { hasText: 'Costo' })).toHaveCount(1);
  await expect(page.locator('tr', { hasText: 'A-VENT-1' })).toContainText('900,000');
});
