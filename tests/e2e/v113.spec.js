const { test, expect } = require('@playwright/test');
const { instalarMock, entrar, accionEquipo } = require('./mock');

// Largos como los de la base real: nombres con toda la especificación, series e inventarios larguísimos, y datos vacíos.
const NOMBRE = 'MONITOR DE SIGNOS VITALES CON PANTALLA A COLOR, ECG Y SPO2; '.repeat(100);
const SERIE = 'SN' + '0123456789'.repeat(24);
async function preparar(page) {
  const s = await instalarMock(page);
  Object.assign(s.equipos[1], { nombre_original: NOMBRE, cnis_clave: null, serie: SERIE, num_inventario: 'I480800166-'.repeat(9), marca: 'MARCA '.repeat(18), modelo: 'MODELO '.repeat(15), nivel_tecnologico: null, criticidad: null });
  Object.assign(s.equipos[2], { serie: '', num_inventario: '', marca: '', modelo: '', area_id: null });
  s.unidades[0].nombre = 'CENTRO DE SALUD CON SERVICIOS AMPLIADOS DE VILLA DE LAS FLORES 1';
  return s;
}
const sobra = (page) => page.evaluate(() => {
  const c = document.querySelector('#vista-inventario .desplazable');
  return { tabla: c.scrollWidth - c.clientWidth, pagina: document.documentElement.scrollWidth - innerWidth };
});

for (const [correo, ancho] of [['admin@test', 1366], ['admin@test', 1093], ['coord@test', 1366], ['regional.centro@test', 1366], ['unidad.a@test', 1366], ['admin@test', 390], ['unidad.a@test', 390]]) {
  test(`v1.13: el inventario cabe a lo ancho con datos larguísimos (${correo}, ${ancho} px)`, async ({ page }) => {
    await preparar(page);
    await page.setViewportSize({ width: ancho, height: 700 });
    await entrar(page, correo);
    expect(await sobra(page)).toEqual({ tabla: 0, pagina: 0 });
    const alto = (await page.locator('#tabla tr', { hasText: 'EM-000002' }).boundingBox()).height;
    expect(alto).toBeLessThan(ancho < 700 ? 280 : 70);
  });
}

test('v1.13: ningún dato se pierde: lo recortado está completo en la ayuda y lo agrupado sigue en el renglón', async ({ page }) => {
  await preparar(page);
  await entrar(page, 'coord@test');
  const largo = page.locator('#tabla tr', { hasText: 'EM-000002' });
  await expect(largo.locator('.c-equipo .dos-renglones')).toHaveAttribute('title', NOMBRE);
  await expect(largo.locator('.c-serie .recorte').first()).toHaveAttribute('title', `Serie: ${SERIE}`);
  await expect(largo).toContainText('Pendiente CNIS');
  const normal = page.locator('#tabla tr', { hasText: 'EM-000001' });
  for (const t of ['Ventilador volumétrico', 'Hamilton · C1', 'A-VENT-1', 'Inv. INV-001', 'CENTRO DE SALUD', 'Alta', 'Crit. 1', '$900,000.00']) await expect(normal).toContainText(t);
  await expect(page.locator('#tabla tr', { hasText: 'EM-000003' })).toContainText('Sin serie');
});

test('v1.13: el menú Más tiene las acciones de cada nivel y se cierra al desplazarse', async ({ page }) => {
  const s = await preparar(page);
  await page.setViewportSize({ width: 1366, height: 420 });
  await entrar(page, 'coord@test');
  const fila = page.locator('#tabla tr', { hasText: 'EM-000002' });
  await fila.getByRole('button', { name: 'Más acciones' }).click();
  const menu = fila.locator('.menu-acciones');
  await expect(menu.getByRole('button')).toHaveText(['Reportar falla', 'Prestar', 'Pedir sustitución', 'Comenzar proceso de baja', 'Eliminar']);
  const caja = await menu.boundingBox();
  expect(caja.y).toBeGreaterThanOrEqual(0); expect(caja.y + caja.height).toBeLessThanOrEqual(420);
  await page.evaluate(() => { document.querySelector('#vista-inventario .desplazable').scrollTop = 20; });
  await expect(menu).toBeHidden();
  await accionEquipo(fila, 'Eliminar');
  await expect(menu).toBeHidden();
  await page.locator('dialog').getByLabel('Motivo').fill('Duplicado');
  await page.locator('dialog').getByRole('button', { name: 'Eliminar' }).click();
  await expect(page.locator('#aviso')).toContainText('Equipo eliminado del inventario');
  expect(s.equipos[1].estado_registro).toBe('baja');
});

for (const ancho of [1366, 800, 390]) test(`v1.13: Pendientes cabe a lo ancho y el nombre largo se puede leer completo (${ancho} px)`, async ({ page }) => {
  await preparar(page);
  await page.setViewportSize({ width: ancho, height: 700 });
  await entrar(page, 'coord@test');
  await page.getByRole('button', { name: 'Pendientes', exact: true }).click();
  const fila = page.locator('#tabla-pend tbody tr', { hasText: 'EM-000002' });
  await expect(fila).toContainText('SLTEST000001');
  expect(await page.evaluate(() => { const c = document.querySelector('#tabla-pend').parentElement; return [c.scrollWidth - c.clientWidth, document.documentElement.scrollWidth - innerWidth]; })).toEqual([0, 0]);
  expect((await fila.boundingBox()).height).toBeLessThan(200);
  await fila.getByRole('button', { name: 'Ver completo' }).click();
  expect(await fila.locator('.dos-renglones').evaluate(e => e.scrollHeight - e.clientHeight)).toBe(0);
  expect((await fila.boundingBox()).height).toBeGreaterThan(400);
  await fila.getByRole('button', { name: 'Ver menos' }).click();
  expect((await fila.boundingBox()).height).toBeLessThan(200);
});
