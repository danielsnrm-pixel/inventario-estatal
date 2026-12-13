const { test, expect } = require('@playwright/test');
const { instalarMock, entrar } = require('./mock');

test('la unidad busca una clave CNIS sin acentos y no ve costos', async ({ page }) => {
  await instalarMock(page);
  await entrar(page, 'unidad.a@test');
  await page.getByRole('button', { name: 'Herramientas' }).click();
  await expect(page.locator('#tabla-cnis tbody tr')).toHaveCount(4);
  await page.locator('#vista-herramientas').getByLabel('Buscar').fill('bascula');
  await expect(page.locator('#tabla-cnis tbody tr')).toHaveCount(1);
  await expect(page.locator('#tabla-cnis')).toContainText('531.004');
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
