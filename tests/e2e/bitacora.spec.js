const { test, expect } = require('@playwright/test');
const { instalarMock, entrar } = require('./mock');

test('el administrador consulta la bitácora con filtros y la descarga', async ({ page }) => {
  const s = await instalarMock(page);
  await entrar(page, 'admin@test');
  await page.getByRole('button', { name: 'Bitácora' }).click();
  const tabla = page.locator('#tabla-bitacora');
  await expect(tabla.locator('tbody tr')).toHaveCount(2);
  await expect(tabla).toContainText('EM-000001');
  await expect(tabla).toContainText('estado: funcional → no_funcional');
  await expect(tabla).toContainText('Cambio autorizado');
  await expect(page.locator('#b-resumen')).toHaveText('Movimientos 1–2 de 2');
  await page.locator('#vista-bitacora').getByLabel('Acción').selectOption('alta');
  await page.getByRole('button', { name: 'Buscar', exact: true }).click();
  await expect(tabla.locator('tbody tr')).toHaveCount(1);
  await expect(tabla).toContainText('Biomédica del Centro');
  expect(s.consultasBitacora.at(-1).p_accion).toBe('alta');
  const descarga = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Descargar Excel' }).click();
  expect((await descarga).suggestedFilename()).toMatch(/^bitacora_\d{4}-\d{2}-\d{2}\.xlsx$/);
});

for (const email of ['coord@test', 'regional.centro@test', 'unidad.a@test']) {
  test(`${email} no ve la bitácora ni descarga su código`, async ({ page }) => {
    const pedidos = [];
    page.on('request', r => pedidos.push(r.url()));
    await instalarMock(page);
    await entrar(page, email);
    await expect(page.locator('#pestanas')).not.toContainText('Bitácora');
    await expect(page.locator('#vista-bitacora')).toHaveCount(0);
    for (const b of await page.locator('#pestanas button:visible').all()) await b.click();
    expect(pedidos.some(u => u.includes('bitacora'))).toBe(false);
  });
}
