const { test, expect } = require('@playwright/test');
const path = require('path');
const fs = require('fs');
const os = require('os');
const XLSX = require('xlsx');
const { instalarMock, entrar, salir } = require('./mock');

function excel(hojas, nombre) {
  const libro = XLSX.utils.book_new();
  for (const [h, filas] of Object.entries(hojas)) XLSX.utils.book_append_sheet(libro, XLSX.utils.aoa_to_sheet(filas), h);
  const archivo = path.join(os.tmpdir(), nombre); XLSX.writeFile(libro, archivo);
  return archivo;
}

test('tablero: totales por región y estado, y críticos que no funcionan, según el nivel', async ({ page }) => {
  const s = await instalarMock(page);
  s.equipos[3].estado = 'no_funcional'; // desfibrilador de la unidad C (Huasteca Norte)
  await entrar(page, 'coord@test');
  await page.getByRole('button', { name: 'Tablero' }).click();
  await expect(page.locator('h2').first()).toHaveText('Tablero estatal');
  const cifras = page.locator('#cifras');
  await expect(cifras.locator('.cifra', { hasText: 'Equipos activos' })).toContainText('4');
  await expect(cifras.locator('.cifra', { hasText: 'Funcionando' })).toContainText('50%');
  await expect(cifras.locator('.cifra', { hasText: 'Críticos sin funcionar' })).toContainText('1');
  const region = page.locator('#t-region');
  await expect(region.locator('tr', { hasText: 'Centro' })).toContainText('2 de 12');
  await expect(region.locator('tbody tr').last()).toHaveText(/^Total\s*3\s*2\s*2\s*0\s*0\s*4\s*50%$/);
  await expect(page.locator('#t-nivel')).toContainText('Mediana');
  await expect(page.locator('#t-criticos')).toContainText('C-DESF-1');
  await expect(page.locator('#t-criticos')).toContainText('Huasteca Norte');
  const descarga = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Descargar Excel' }).click();
  expect((await descarga).suggestedFilename()).toMatch(/^criticos_no_funcionales_/);

  await salir(page);
  await entrar(page, 'regional.centro@test');
  await page.getByRole('button', { name: 'Tablero' }).click();
  await expect(page.locator('h2').first()).toHaveText('Tablero de mi región');
  await expect(page.locator('#t-region')).not.toContainText('Huasteca');
  await expect(page.locator('#t-criticos')).toContainText('No hay equipo crítico fuera de servicio');

  await salir(page);
  await entrar(page, 'unidad.a@test');
  await page.getByRole('button', { name: 'Tablero' }).click();
  await expect(page.locator('h2').first()).toHaveText('Tablero de mi unidad');
  await expect(page.locator('#cifras .cifra', { hasText: 'Equipos activos' })).toContainText('3');
  await expect(page.locator('#t-region')).not.toContainText('Unidades registradas');
});

test('el administrador carga catálogos desde Excel y el registro de unidades usa el catálogo de CLUES', async ({ page }) => {
  const s = await instalarMock(page);
  const regiones = excel({ REGIONES: [['Nombre', 'Centros de salud', 'Hospitales'], ['Altiplano', 30, 2], ['centro', 12, 3]] }, 'regiones.xlsx');
  // Hojas como vienen en el libro INV2026: la de CNIS se elige por su nombre aunque no sea la primera.
  const cnis = excel({ INSTRUCCIONES: [['x']], CAT_CNIS: [['NOMBRE CNIS', 'CLAVE CNIS', 'TIPO DE BIEN', 'NIVEL', 'CLASIFICACIÓN'],
    ['NO APLICA / NO ESTÁ EN CNIS', null, null, null, null], ['ACELERADOR LINEAL', '531.005.0017', null, 'ALTA', 'RADIOTERAPIA']] }, 'inv2026.xlsx');
  const clues = excel({ CAT_UNIDADES: [['NOMBRE DE LA UNIDAD', 'CLUES', 'Región'], ['ACAYO', 'SPIMB000771', 'Altiplano'], ['SIN CLAVE', null, null]] }, 'clues.xlsx');

  await entrar(page, 'admin@test');
  await page.getByRole('button', { name: 'Administración' }).click();
  await expect(page.locator('#estado-catalogos')).toContainText('3 claves CNIS y 1 CLUES');
  await page.getByLabel('Archivo de Oficinas regionales').setInputFiles(regiones);
  await expect(page.locator('#resultado-catalogo')).toContainText('1 nuevo(s), 1 actualizado(s), 0 rechazado(s)');
  expect(s.oficinas.find(o => o.nombre === 'Centro').centros_salud_esperados).toBe(12);
  await expect(page.locator('#form-imp select[name=oficina_id] option', { hasText: 'Altiplano' })).toHaveCount(1);

  await page.getByLabel('Archivo de Claves CNIS y su clasificación').setInputFiles(cnis);
  await expect(page.locator('#resultado-catalogo')).toContainText('(hoja CAT_CNIS): 1 nuevo(s)');
  await expect(page.locator('#resultado-catalogo')).toContainText('Renglón 2: Clave CNIS inválida');
  expect(s.nivelCnis['531.005.0017']).toEqual({ nivel: 'ALTA', criticidad: undefined });

  await page.getByLabel('Archivo de Catálogo de CLUES').setInputFiles(clues);
  await expect(page.locator('#resultado-catalogo')).toContainText('1 nuevo(s), 0 actualizado(s), 1 rechazado(s)');
  await expect(page.locator('#estado-catalogos')).toContainText('4 claves CNIS y 2 CLUES');

  // Al escribir una CLUES del catálogo que aún no está registrada se llenan sus datos.
  const f = page.locator('#form-imp');
  await f.getByLabel('CLUES').fill('SPIMB000042');
  await f.getByLabel('CLUES').dispatchEvent('change');
  await expect(f.getByLabel('Nombre de la unidad')).toHaveValue('Hospital Básico Comunitario Aquismón');
  await expect(f.locator('select[name=categoria]')).toHaveValue('hospital');
  await expect(f.locator('select[name=oficina_id]')).toHaveValue('2');
  await expect(page.locator('#lista-clues option[value=SPIMB000771]')).toHaveCount(1);
  for (const a of [regiones, cnis, clues]) fs.unlinkSync(a);
});

test('la plantilla para las unidades se descarga desde Administración y Coordinación no ve la carga de catálogos', async ({ page, request }) => {
  await instalarMock(page);
  await entrar(page, 'admin@test');
  await page.getByRole('button', { name: 'Administración' }).click();
  const enlace = page.getByRole('link', { name: 'Plantilla de Excel para las unidades' });
  const r = await request.get(await enlace.getAttribute('href'));
  expect(r.ok()).toBe(true);
  const libro = XLSX.read(await r.body());
  expect(libro.SheetNames).toEqual(['INSTRUCCIONES', 'DATOS DE LA UNIDAD', 'INVENTARIO', 'LISTAS']);
  expect(XLSX.utils.sheet_to_json(libro.Sheets.INVENTARIO, { header: 1 })[0]).toEqual(['No.', 'Nombre del equipo', 'Marca', 'Modelo',
    'Número de serie', 'Número de inventario', 'Área', 'Estado', 'Año de adquisición', 'Costo', 'Observaciones', 'Propiedad']);
  await salir(page);
  await entrar(page, 'coord@test');
  await page.getByRole('button', { name: 'Administración' }).click();
  await expect(page.locator('#tabla-altas')).toBeVisible();
  await expect(page.locator('#seccion-catalogos')).toHaveCount(0);
});
