const { test, expect } = require('@playwright/test');
const XLSX = require('xlsx');
const { instalarMock, entrar } = require('./mock');

// v1.12.0: los equipos sin clave CNIS salen de Administración y tienen su pestaña, por páginas.
const sinClave = (s, n) => { for (let i = 1; i <= n; i++) s.equipos.push({ id: 1000 + i, folio: `EM-${String(1000 + i).padStart(6, '0')}`,
  clues: i % 3 ? 'SLTEST000001' : 'SLTEST000003', nombre_original: 'CAMA', marca: 'Hill', modelo: 'H1', serie: `P-${i}`, num_inventario: `INV-P${i}`,
  cnis_clave: null, estado: 'funcional', estado_registro: 'activo' }); };

test('v1.12.0: la lista está en Pendientes, por páginas, y ya no en Administración', async ({ page }) => {
  const s = await instalarMock(page); sinClave(s, 2500);
  await entrar(page, 'coord@test');
  await page.getByRole('button', { name: 'Pendientes', exact: true }).click();
  const filas = page.locator('#tabla-pend tbody tr'), resumen = page.locator('#p-resumen');
  await expect(resumen).toHaveText('Equipos 1–100 de 2,500');
  await expect(filas).toHaveCount(100);
  await expect(page.locator('#p-anterior')).toBeDisabled();
  await page.locator('#p-siguiente').click();
  await expect(resumen).toHaveText('Equipos 101–200 de 2,500');
  await expect(filas.first()).toContainText('EM-001101');

  // Filtrar regresa a la primera página.
  await page.locator('#p-filtros select').selectOption('SLTEST000003');
  await expect(resumen).toHaveText('Equipos 1–100 de 833');
  await page.locator('#p-filtros input').fill('INV-P2499');
  await expect(resumen).toHaveText('Equipos 1–1 de 1');
  await expect(filas).toContainText('Hospital de Prueba C');
  await expect(page.locator('#p-siguiente')).toBeDisabled();
  await page.locator('#p-filtros input').fill('no existe');
  await expect(resumen).toHaveText('No hay equipos pendientes con esos filtros.');

  await page.getByRole('button', { name: 'Administración' }).click();
  await expect(page.locator('#tabla-altas')).toBeVisible();
  await expect(page.locator('#vista-admin')).not.toContainText('pendientes de clave CNIS');
});

test('v1.12.0: el Excel de pendientes trae todos, no solo la página', async ({ page }) => {
  const s = await instalarMock(page); sinClave(s, 2500);
  await entrar(page, 'admin@test');
  await page.getByRole('button', { name: 'Pendientes', exact: true }).click();
  const [d] = await Promise.all([page.waitForEvent('download'), page.locator('#p-excel').click()]);
  const libro = XLSX.readFile(await d.path());
  expect(XLSX.utils.sheet_to_json(libro.Sheets['Pendientes CNIS'])).toHaveLength(2500);
});

test('v1.12.0: unidad y oficina regional no ven la pestaña Pendientes', async ({ page }) => {
  await instalarMock(page);
  await entrar(page, 'unidad.a@test');
  await expect(page.locator('[data-vista="pendientes"]')).toBeHidden();
  await page.getByRole('button', { name: 'Salir' }).click();
  await entrar(page, 'regional.centro@test');
  await expect(page.locator('[data-vista="pendientes"]')).toBeHidden();
});
