const { test, expect } = require('@playwright/test');
const XLSX = require('xlsx');
const { instalarMock, entrar } = require('./mock');

const abrir = async (page, correo, preparar) => {
  const s = await instalarMock(page);
  preparar?.(s);
  await entrar(page, correo);
  await page.getByRole('button', { name: 'Herramientas' }).click();
  await expect(page.locator('#tabla-cnis tbody tr').first()).toBeVisible();
  return page.locator('#vista-herramientas');
};
const filas = (page) => page.locator('#tabla-cnis tbody tr:not(.ficha-cnis)');

test('CNIS completo: cada categoría abre con su total y muestra resultados', async ({ page }) => {
  const v = await abrir(page, 'unidad.a@test');
  const indice = require('../../app/datos/cnis/indice.json');
  await expect(v.getByLabel('Categoría').locator('option')).toHaveCount(9);
  for (const [id, n] of Object.entries(indice).filter(([id]) => id !== 'equipo_medico')) {
    await v.getByLabel('Categoría').selectOption(id);
    await expect(v.locator('#c-conteo')).toContainText(new RegExp(`^${n.toLocaleString('es-MX')} (clave|insumo)s`));
    await expect(filas(page)).toHaveCount(Math.min(n, 300));
    await expect(v.locator('#c-nota')).toContainText('Solo consulta');
  }
});

test('CNIS completo: busca por clave sin puntos y sin acentos, filtra y abre la ficha', async ({ page }) => {
  const v = await abrir(page, 'unidad.a@test');
  await v.getByLabel('Categoría').selectOption('medicamentos');
  await v.getByLabel('Buscar').fill('010000010100');
  await expect(filas(page)).toHaveCount(1);
  await page.getByRole('button', { name: 'ÁCIDO ACETILSALICÍLICO' }).click();
  await expect(page.locator('.ficha-cnis')).toContainText('Artritis reumatoide');
  await page.getByRole('button', { name: 'ÁCIDO ACETILSALICÍLICO' }).click();
  await expect(page.locator('.ficha-cnis')).toHaveCount(0);
  await v.getByLabel('Buscar').fill('acido acetilsalicilico');
  await v.getByLabel('Grupo terapéutico').selectOption('1: Analgesia');
  await expect(filas(page)).toHaveCount(2);
  // Una de las claves que solo están en la hoja en línea del buscador original.
  await v.getByLabel('Categoría').selectOption('material_curacion');
  await v.getByLabel('Buscar').fill('060.345.2053');
  await expect(page.locator('#tabla-cnis')).toContainText('urostomía');
});

test('CNIS completo: en equipo médico se distinguen las claves que no están en el inventario', async ({ page }) => {
  const v = await abrir(page, 'coord@test', (s) => {
    s.cnis['531.329.0032'] = 'ELECTRO DE PRUEBA'; s.catCnis.push({ clave: '531.329.0032', nombre: 'ELECTRO DE PRUEBA', nivel_tecnologico: 'mediana', criticidad: 2 }); s.costosCnis['531.329.0032'] = 45000;
  });
  // 721 del compendio + 3 claves de prueba que no existen en él; la que está en los dos sale una sola vez.
  await expect(v.locator('#c-conteo')).toContainText('724 claves');
  await v.getByLabel('Buscar').fill('531.329.0032');
  await expect(filas(page)).toHaveCount(1);
  await expect(filas(page)).toContainText('45,000');
  await expect(filas(page)).not.toContainText('Solo en el compendio');
  await page.getByRole('button', { name: 'ELECTRO DE PRUEBA' }).click();
  await expect(page.locator('.ficha-cnis')).toContainText('ELECTROCARDIÓGRAFO MULTICANAL');
  await v.getByLabel('Buscar').fill('');
  await v.getByLabel('Catálogo').selectOption('compendio');
  await expect(v.locator('#c-conteo')).toContainText('720 claves');
  await expect(filas(page).first()).toContainText('Solo en el compendio');
});

test('CNIS completo: el Excel respeta el filtro y no lleva costos para la unidad', async ({ page }) => {
  const v = await abrir(page, 'unidad.a@test');
  const bajar = async () => {
    const [d] = await Promise.all([page.waitForEvent('download'), v.getByRole('button', { name: 'Descargar Excel' }).click()]);
    const libro = XLSX.readFile(await d.path());
    return XLSX.utils.sheet_to_json(libro.Sheets[libro.SheetNames[0]]);
  };
  await v.getByLabel('Catálogo').selectOption('inventario');
  const equipo = await bajar();
  expect(equipo).toHaveLength(3);
  expect(Object.keys(equipo[0]).join()).not.toContain('Costo');
  await v.getByLabel('Categoría').selectOption('homeopaticos');
  await v.getByLabel('Buscar').fill('HO.01.01.001');
  await expect(filas(page)).toHaveCount(1);
  expect(await bajar()).toMatchObject([{ 'Clave CNIS': 'HO.01.01.001', Sustancia: 'Calcarea carbonica (CaCO3)' }]);
});

test.describe('sin el compendio', () => {
  test.use({ serviceWorkers: 'block' }); // si no, la descarga pasa por el service worker y la ruta no la intercepta
  test('CNIS completo: si no baja el compendio, el catálogo del inventario sigue funcionando', async ({ page }) => {
    await page.route('**/datos/cnis/*', r => r.abort());
    const v = await abrir(page, 'unidad.a@test');
    await expect(filas(page)).toHaveCount(3);
    await expect(v.locator('#c-nota')).toContainText('No se pudo descargar el compendio');
    await v.getByLabel('Categoría').selectOption('nutriologia');
    await expect(v.locator('#c-conteo')).toContainText('No se pudo descargar');
  });
});

test('CNIS completo: cabe a lo ancho en teléfono', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 });
  const v = await abrir(page, 'unidad.a@test');
  for (const id of ['auxiliares_diagnostico', 'osteosintesis', 'insumos_salud_publica']) {
    await v.getByLabel('Categoría').selectOption(id);
    await expect(filas(page).first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  }
});

test.describe('v1.15 con descarga lenta', () => {
  test.use({ serviceWorkers: 'block' }); // si no, la descarga la hace el service worker y no se puede retener
  test('v1.15: si el buscador termina de cargar tarde no pinta encima de la herramienta que ya se abrió', async ({ page }) => {
    await instalarMock(page);
    let soltar;
    const espera = new Promise(r => { soltar = r; });
    await page.route('**/datos/cnis/indice.json', async (ruta) => { await espera; await ruta.continue(); });
    await entrar(page, 'coord@test');
    await page.getByRole('button', { name: 'Herramientas' }).click();
    await page.getByRole('button', { name: 'Validación de inventarios' }).click();
    await expect(page.locator('#v-nueva')).toBeVisible();
    const llego = page.waitForResponse('**/datos/cnis/indice.json');
    soltar();
    await llego;
    await page.waitForTimeout(300);
    await expect(page.locator('#v-nueva')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Buscador de claves CNIS' })).toHaveCount(0);
  });
});
