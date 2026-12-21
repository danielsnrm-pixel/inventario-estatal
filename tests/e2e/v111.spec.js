const { test, expect } = require('@playwright/test');
const XLSX = require('xlsx');
const fs = require('fs'); const os = require('os'); const path = require('path');
const { instalarMock, entrar } = require('./mock');

// v1.11.0: los equipos sin estado entran como "Por verificar" y la unidad les pone su estado.
test('v1.11.0: importar sin estado y con series repetidas de equipos distintos', async ({ page }) => {
  const s = await instalarMock(page);
  const hoja = XLSX.utils.json_to_sheet([
    { nombre_original: 'OXIMETRO', serie: 'X-1', num_inventario: 'E7-148363' },
    { nombre_original: 'OXIMETRO', serie: 'X-1', num_inventario: 'E7-148355', estado: 'funcional' },
    { nombre_original: 'OXIMETRO', serie: 'X-1', num_inventario: 'E7 148355', estado: 'funcional' },
  ]);
  const libro = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(libro, hoja, 'Carga');
  const archivo = path.join(os.tmpdir(), 'carga_v111.xlsx'); XLSX.writeFile(libro, archivo);
  await entrar(page, 'admin@test');
  await page.getByRole('button', { name: 'Administración' }).click();
  const f = page.locator('#form-imp');
  await f.getByLabel('CLUES').fill('SLTEST000001');
  await f.getByLabel('CLUES').dispatchEvent('change');
  await expect(f.getByLabel('Nombre de la unidad')).toHaveValue('Hospital de Prueba A');
  await f.locator('#archivo').setInputFiles(archivo);
  await f.getByRole('button', { name: 'Registrar unidad e importar' }).click();
  await expect(page.locator('#resultado-imp')).toContainText('2 aceptado(s), 1 rechazado(s)');
  await expect(page.locator('#resultado-imp')).toContainText('Renglón 4: Serie repetida en la unidad');
  expect(s.equipos.filter(e => e.serie === 'X-1').map(e => e.estado)).toEqual(['por_verificar', 'funcional']);
  fs.unlinkSync(archivo);
});

test('v1.11.0: la unidad encuentra los equipos por verificar y les pone estado', async ({ page }) => {
  const s = await instalarMock(page);
  s.equipos.find(e => e.serie === 'A-VENT-1').estado = 'por_verificar';
  await entrar(page, 'unidad.a@test');
  await page.locator('select[name="estado"]').selectOption('por_verificar');
  await expect(page.locator('#tabla tbody tr')).toHaveCount(1);
  const sel = page.locator('tr', { hasText: 'A-VENT-1' }).getByLabel('Estado');
  await expect(sel.locator('option:checked')).toHaveText('Por verificar');
  await expect(sel.locator('option')).toHaveText(['Por verificar', 'Funcional', 'No funcional', 'En espera de baja']);
  await sel.selectOption('funcional');
  await expect(page.locator('#aviso')).toHaveText('Cambio guardado');
  expect(s.equipos.find(e => e.serie === 'A-VENT-1').estado).toBe('funcional');
});

test('v1.11.0: el tablero cuenta aparte los equipos por verificar', async ({ page }) => {
  const s = await instalarMock(page);
  s.equipos.find(e => e.serie === 'A-DES-1').estado = 'por_verificar';
  await entrar(page, 'coord@test');
  await page.getByRole('button', { name: 'Tablero' }).click();
  const cifra = page.locator('#cifras .cifra', { hasText: 'Por verificar' });
  await expect(cifra.locator('strong')).toHaveText('1');
  await expect(page.locator('#cifras .cifra', { hasText: 'Funcionando' }).locator('strong')).not.toHaveText(String(s.equipos.filter(e => e.estado !== 'no_funcional').length));
  await expect(page.locator('#t-criticos')).toContainText('Por verificar');
});
