const { test, expect } = require('@playwright/test');
const { instalarMock, entrar, salir } = require('./mock');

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

test('la unidad reporta una falla, la región la consulta y Coordinación la resuelve', async ({ page }) => {
  const s = await instalarMock(page);
  await entrar(page, 'unidad.a@test');
  await page.getByRole('button', { name: 'Herramientas' }).click();
  await page.getByRole('button', { name: 'Reportes de falla' }).click();
  await page.getByRole('button', { name: 'Reportar falla' }).click();
  const d = page.locator('dialog');
  // Solo aparecen los equipos de alta tecnología de la unidad.
  await expect(d.getByLabel('Equipo').locator('option')).toHaveCount(2);
  await d.getByLabel('Equipo').selectOption({ label: 'EM-000001 · VENTILADOR · Hamilton C1 · S/N A-VENT-1' });
  await d.getByLabel('¿Qué falla presenta?').fill('Alarma de presión alta constante');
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
  await d.getByLabel('Estado').selectOption('resuelto');
  await d.getByLabel('Proveedor que atiende').fill('Biomédica del Centro');
  await d.getByLabel('Nota').fill('Se cambió el sensor de presión');
  await d.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.locator('#aviso')).toContainText('Seguimiento guardado');
  expect(s.fallas[0]).toMatchObject({ estado: 'resuelto', proveedor: 'Biomédica del Centro' });
  // Por defecto solo se listan los pendientes.
  await expect(page.locator('#tabla-fallas')).toContainText('Sin reportes');
});
