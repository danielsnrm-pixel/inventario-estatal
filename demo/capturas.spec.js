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
  const codigo = page.getByLabel('Código');
  await Promise.race([page.locator('#tabla tbody tr').first().waitFor(), codigo.waitFor()]);
  if (await codigo.isVisible()) {
    await codigo.fill('123456');
    await page.getByRole('button', { name: 'Verificar' }).click();
    await page.locator('#tabla tbody tr').first().waitFor();
  }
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
    { nombre_original: 'MONITOR', estado: 'funcional', serie: 'NEW-1' },
    { nombre_original: 'BOMBA INFUSION', estado: 'funcional', serie: 'NEW-2' },
    { nombre_original: 'REFRIGERADOR BIOLOGICOS', estado: 'funcional', serie: 'NEW-3' },
    { nombre_original: 'DESFIBRILADOR', estado: 'descompuesto', serie: 'NEW-4' },
  ]);
  const libro = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(libro, hoja, 'Carga');
  const f = path.join(os.tmpdir(), 'CS_CIUDAD_FERNANDEZ.xlsx'); XLSX.writeFile(libro, f);
  const form = page.locator('#form-imp');
  await form.getByLabel('CLUES').fill('SPDEMO000007');
  await form.getByLabel('Nombre de la unidad').fill('Centro de Salud Ciudad Fernández');
  await form.getByLabel('Centro de salud u hospital').selectOption('centro_salud');
  await form.getByLabel('Tipo (opcional)').fill('Centro de Salud');
  await form.getByLabel('Nivel de atención').selectOption('Primer nivel');
  await form.getByLabel('Municipio').fill('Ciudad Fernández');
  await form.getByLabel('Oficina regional').selectOption({ label: 'Zona Media' });
  await form.locator('#archivo').setInputFiles(f);
  await form.scrollIntoViewIfNeeded();
  await foto(page, '14_admin_importar_inventario.png');
  await form.getByRole('button', { name: 'Registrar unidad e importar' }).click();
  await page.locator('#resultado-imp').getByText('aceptado').waitFor();
  await page.locator('#resultado-imp').scrollIntoViewIfNeeded();
  await foto(page, '15_admin_unidad_registrada.png');
  await page.getByRole('button', { name: 'Salir' }).click(); await page.locator('#form-login').waitFor();

  await entrar(page, 'regional.media@demo');
  await page.getByRole('button', { name: 'Unidades' }).click(); await page.waitForTimeout(300);
  await foto(page, '16_region_sus_unidades.png');
  await page.getByRole('button', { name: 'Directorios' }).click(); await page.waitForTimeout(300);
  await foto(page, '18_region_directorios.png');
  await page.getByRole('button', { name: 'Tablero' }).click(); await page.locator('#cifras .cifra').first().waitFor(); await page.waitForTimeout(300);
  await foto(page, '23_region_tablero.png');
  await page.getByRole('button', { name: 'Salir' }).click(); await page.locator('#form-login').waitFor();

  await entrar(page, 'coordinacion@demo');
  await page.getByRole('button', { name: 'Unidades' }).click(); await page.waitForTimeout(300);
  await foto(page, '17_coordinacion_todas_las_unidades.png');
  await page.getByRole('button', { name: 'Tablero' }).click(); await page.locator('#cifras .cifra').first().waitFor(); await page.waitForTimeout(300);
  await foto(page, '22_tablero_estatal.png');
  await page.getByRole('button', { name: 'Salir' }).click(); await page.locator('#form-login').waitFor();

  // Seguridad: activar 2FA (cuenta nueva de Coordinación) y gestión de usuarios.
  await page.getByLabel('Correo').fill('subcoordinacion@demo');
  await page.getByLabel('Contraseña').fill('••••••••');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await page.getByRole('heading', { name: 'Active la verificación en dos pasos' }).waitFor();
  await foto(page, '19_activar_2fa.png');
  await page.getByRole('button', { name: 'Salir' }).click(); await page.locator('#form-login').waitFor();
  await entrar(page, 'admin@demo');
  await page.getByRole('button', { name: 'Administración' }).click(); await page.waitForTimeout(400);
  await page.getByLabel('Mostrar').first().selectOption('todos'); await page.waitForTimeout(200);
  await foto(page, '20_admin_usuarios.png');
  await page.getByRole('button', { name: 'Invitar usuario' }).click();
  const dlg = page.locator('dialog');
  await dlg.getByLabel('Nombre completo').fill('Jorge Hernández');
  await dlg.getByLabel('Correo').fill('biomedica.hgr@demo.mx');
  await dlg.locator('select[name="clues"]').selectOption({ label: 'Hospital General Rioverde' });
  await foto(page, '21_admin_invitar_usuario.png');
  await dlg.getByRole('button', { name: 'Cancelar' }).click();

  // Catálogos: carga de las claves CNIS desde la hoja CAT_CNIS del libro INV2026.
  const cat = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(cat, XLSX.utils.aoa_to_sheet([['NOMBRE CNIS', 'CLAVE CNIS', 'TIPO DE BIEN', 'NIVEL', 'CLASIFICACIÓN'],
    ['NO APLICA / NO ESTÁ EN CNIS', null, null, null, null],
    ['ACELERADOR LINEAL DE ALTA ENERGIA', '531.005.0017', null, 'ALTA', 'EQUIPO DE RADIOTERAPIA'],
    ['MONITOR DE SIGNOS VITALES INTERMEDIO', '531.619.0403', 'EQUIPO MÉDICO', 'MYB', 'EQUIPO ELECTROMÉDICO']]), 'CAT_CNIS');
  const fc = path.join(os.tmpdir(), 'INV2026_catalogos.xlsx'); XLSX.writeFile(cat, fc);
  await page.getByLabel('Archivo de Claves CNIS y su clasificación').setInputFiles(fc);
  await page.locator('#resultado-catalogo').getByText('nuevo').waitFor();
  await page.locator('#seccion-catalogos').scrollIntoViewIfNeeded();
  await foto(page, '24_admin_catalogos.png');
});
