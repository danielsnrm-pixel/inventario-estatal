const { test } = require('@playwright/test');
const path = require('path');
const { instalarMock } = require('../tests/e2e/mock');
const datos = require('./datos');
const OUT = process.env.OUT || path.join(__dirname, 'capturas');
const foto = (page, n) => page.screenshot({ path: path.join(OUT, n), fullPage: false });

async function entrar(page, email) {
  await page.goto('/');
  await page.getByLabel('Correo').fill(email);
  await page.getByLabel('Contraseña').fill('••••••••');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await page.locator('#tabla tbody tr').first().waitFor();
  await page.waitForTimeout(300);
}

test.use({ viewport: { width: 1920, height: 1000 }, deviceScaleFactor: 1.5 });

test('capturas', async ({ page }) => {
  await instalarMock(page, datos());
  await page.goto('/');
  await page.getByLabel('Correo').fill('biomedica.rioverde@demo');
  await foto(page, '01_inicio_sesion.png');

  await entrar(page, 'biomedica.rioverde@demo');
  await foto(page, '02_unidad_inventario.png');
  await page.locator('select[name="area_id"]').selectOption({ label: 'Terapia intensiva' });
  await page.waitForTimeout(400);
  await foto(page, '03_unidad_filtro_area.png');
  await page.locator('select[name="area_id"]').selectOption('');
  await page.waitForTimeout(400);
  await page.locator('tr', { hasText: 'EB-87410' }).getByRole('button', { name: 'Solicitar cambio' }).click();
  await page.getByLabel('Valor correcto').fill('EB-87416');
  await page.getByLabel('Motivo').fill('Placa de serie verificada en sitio; error de captura');
  await foto(page, '04_unidad_solicitar_cambio.png');
  await page.getByRole('button', { name: 'Cancelar' }).click();
  await page.locator('tr', { hasText: 'HC3-20418' }).getByRole('button', { name: 'Prestar' }).click();
  await page.getByLabel('Unidad que lo recibe').selectOption({ label: 'Centro de Salud Rayón' });
  await page.getByLabel('Motivo').fill('Apoyo temporal');
  await foto(page, '05_unidad_prestar_equipo.png');
  await page.getByRole('button', { name: 'Cancelar' }).click();
  await page.getByRole('button', { name: 'Dar de alta equipo' }).click();
  await page.getByLabel('Nombre del equipo').fill('Oxímetro de pulso');
  await page.getByLabel('Marca').fill('Nonin');
  await foto(page, '06_unidad_dar_de_alta.png');
  await page.getByRole('button', { name: 'Cancelar' }).click();
  await page.getByRole('button', { name: 'Préstamos' }).click(); await page.waitForTimeout(300);
  await foto(page, '07_unidad_prestamos.png');
  await page.getByRole('button', { name: 'Salir' }).click(); await page.locator('#form-login').waitFor();

  await entrar(page, 'regional.media@demo');
  await foto(page, '08_oficina_regional_inventario.png');
  await page.getByRole('button', { name: 'Salir' }).click(); await page.locator('#form-login').waitFor();

  await entrar(page, 'coordinacion@demo');
  await foto(page, '09_coordinacion_inventario_con_costos.png');
  await page.locator('select[name="nivel_tecnologico"]').selectOption('alta'); await page.waitForTimeout(400);
  await foto(page, '10_coordinacion_filtro_alta_tecnologia.png');
  await page.getByRole('button', { name: 'Solicitudes' }).click(); await page.waitForTimeout(300);
  await foto(page, '11_coordinacion_solicitudes.png');
  await page.locator('#tabla-sol tr', { hasText: 'EB-87416' }).getByRole('button', { name: 'Autorizar' }).click();
  await page.getByLabel('Comentario').fill('Verificado con fotografía de la placa');
  await foto(page, '12_coordinacion_autorizar.png');
  await page.getByRole('button', { name: 'Cancelar' }).click();
  await page.getByRole('button', { name: 'Administración' }).click(); await page.waitForTimeout(300);
  await foto(page, '13_coordinacion_administracion.png');
  await page.getByRole('button', { name: 'Salir' }).click(); await page.locator('#form-login').waitFor();

  await entrar(page, 'admin@demo');
  await page.getByRole('button', { name: 'Administración' }).click(); await page.waitForTimeout(300);
  const XLSX = require('xlsx'); const os = require('os');
  const hoja = XLSX.utils.json_to_sheet([
    { clues: 'SPDEMO000003', nombre_original: 'MONITOR', estado: 'funcional', serie: 'NEW-1' },
    { clues: 'SPDEMO000003', nombre_original: 'BOMBA INFUSION', estado: 'funcional', serie: 'NEW-2' },
    { clues: 'SPXXXX999999', nombre_original: 'VENTILADOR', estado: 'funcional', serie: 'NEW-3' },
    { clues: 'SPDEMO000003', nombre_original: 'DESFIBRILADOR', estado: 'descompuesto', serie: 'NEW-4' },
  ]);
  const libro = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(libro, hoja, 'Carga');
  const f = path.join(os.tmpdir(), 'HG_CIUDAD_VALLES.xlsx'); XLSX.writeFile(libro, f);
  await page.locator('#archivo').setInputFiles(f);
  await page.locator('#resultado-imp').getByText('aceptado').waitFor();
  await page.locator('#resultado-imp').scrollIntoViewIfNeeded();
  await foto(page, '14_admin_importar_inventario.png');
});
