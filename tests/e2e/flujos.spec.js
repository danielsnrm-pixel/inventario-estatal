const { test, expect } = require('@playwright/test');
const path = require('path');
const fs = require('fs');
const os = require('os');
const XLSX = require('xlsx');
const { instalarMock, entrar, salir, accionEquipo } = require('./mock');

test('la unidad solicita un cambio de serie y Coordinación lo autoriza', async ({ page }) => {
  const s = await instalarMock(page);
  await entrar(page, 'unidad.a@test');
  await accionEquipo(page.locator('tr', { hasText: 'A-VENT-1' }), 'Solicitar cambio');
  await page.getByLabel('Valor correcto').fill('A-VENT-9');
  await page.getByLabel('Motivo').fill('Placa ilegible');
  await page.getByRole('button', { name: 'Enviar solicitud' }).click();
  await expect(page.locator('#aviso')).toContainText('Solicitud enviada');
  expect(s.equipos[0].serie).toBe('A-VENT-1');

  await salir(page);
  await entrar(page, 'coord@test');
  await page.getByRole('button', { name: 'Solicitudes' }).click();
  await page.locator('#tabla-sol tr', { hasText: 'A-VENT-9' }).getByRole('button', { name: 'Autorizar' }).click();
  await page.locator('dialog').getByRole('button', { name: 'Autorizar' }).click();
  await expect(page.locator('#aviso')).toContainText('Cambio autorizado');
  expect(s.equipos[0].serie).toBe('A-VENT-9');
});

test('"Dar de alta" solo aparece cuando Coordinación habilita a la unidad', async ({ page }) => {
  const s = await instalarMock(page);
  await entrar(page, 'unidad.a@test');
  await expect(page.getByRole('button', { name: 'Dar de alta equipo' })).toHaveCount(0);
  await salir(page);

  await entrar(page, 'coord@test');
  await page.getByRole('button', { name: 'Administración' }).click();
  await page.getByLabel('Altas Hospital de Prueba A').check();
  await expect(page.locator('#aviso')).toHaveText('Altas habilitadas');
  expect(s.unidades[0].puede_dar_altas).toBe(true);
  await salir(page);

  await entrar(page, 'unidad.a@test');
  await page.getByRole('button', { name: 'Dar de alta equipo' }).click();
  await page.getByLabel('Nombre del equipo').fill('Oxímetro');
  await page.locator('dialog').getByRole('button', { name: 'Dar de alta' }).click();
  await expect(page.locator('#aviso')).toContainText('pendiente de clave CNIS');
  await expect(page.locator('#tabla tr', { hasText: 'Oxímetro' })).toContainText('Pendiente CNIS');
});

test('la unidad A presta un equipo y la unidad B lo ve en préstamo', async ({ page }) => {
  await instalarMock(page);
  await entrar(page, 'unidad.a@test');
  await accionEquipo(page.locator('tr', { hasText: 'A-MON-1' }), 'Prestar');
  await page.getByLabel('Unidad que lo recibe').selectOption('SLTEST000002');
  await page.getByLabel('Motivo').fill('Contingencia');
  await page.getByRole('button', { name: 'Registrar préstamo' }).click();
  await expect(page.locator('#aviso')).toHaveText('Préstamo registrado');
  const propia = page.locator('#tabla tr', { hasText: 'A-MON-1' });
  await expect(propia).toContainText('Prestado a Centro de Salud Prueba B');
  await propia.getByRole('button', { name: 'Más acciones' }).click();
  await expect(propia.getByRole('button', { name: 'Solicitar cambio' })).toBeVisible();
  await expect(propia.getByRole('button', { name: 'Prestar' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await salir(page);

  await entrar(page, 'unidad.b@test');
  const fila = page.locator('#tabla tr', { hasText: 'A-MON-1' });
  await expect(fila).toContainText('En préstamo de Hospital de Prueba A');
  await expect(fila.getByLabel('Estado')).toHaveCount(0);
});

test('el administrador importa el inventario de una unidad nueva y la región la ve en su lista', async ({ page }) => {
  const s = await instalarMock(page);
  const hoja = XLSX.utils.json_to_sheet([
    { nombre_original: 'BASCULA', estado: 'funcional', serie: 'N-1', costo: '$9,000' },
    { nombre_original: 'MONITOR', estado: 'roto', serie: 'N-2' },
    { nombre_original: 'REFRIGERADOR', estado: 'funcional', serie: 'N-3', propiedad: 'Comodato' },
  ]);
  const libro = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(libro, hoja, 'Carga');
  const archivo = path.join(os.tmpdir(), 'carga_unidad.xlsx'); XLSX.writeFile(libro, archivo);

  await entrar(page, 'admin@test');
  await page.getByRole('button', { name: 'Administración' }).click();
  const f = page.locator('#form-imp');
  await f.getByLabel('CLUES').fill('slnueva00001');
  await f.getByLabel('Nombre de la unidad').fill('Centro de Salud Nuevo');
  await f.getByLabel('Centro de salud u hospital').selectOption('centro_salud');
  await f.getByLabel('Municipio').fill('Soledad');
  await f.getByLabel('Oficina regional').selectOption({ label: 'Centro' });
  await f.locator('#archivo').setInputFiles(archivo);
  await f.getByRole('button', { name: 'Registrar unidad e importar' }).click();
  await expect(page.locator('#resultado-imp')).toContainText('SLNUEVA00001 registrada en la región Centro');
  await expect(page.locator('#resultado-imp')).toContainText('2 aceptado(s), 1 rechazado(s)');
  await expect(page.locator('#resultado-imp')).toContainText('Renglón 3: Estado inválido');
  expect(s.equipos.find(e => e.serie === 'N-1').propiedad).toBe('propio');
  expect(s.equipos.find(e => e.serie === 'N-3').propiedad).toBe('comodato');
  fs.unlinkSync(archivo);

  // Una CLUES ya registrada precarga sus datos y avisa si cambia de región.
  await f.getByLabel('CLUES').fill('SLTEST000003');
  await f.getByLabel('CLUES').dispatchEvent('change');
  await expect(f.getByLabel('Nombre de la unidad')).toHaveValue('Hospital de Prueba C');
  await f.getByLabel('Oficina regional').selectOption({ label: 'Centro' });
  await expect(page.locator('#nota-unidad')).toContainText('ya registrada en la región Huasteca Norte');
  await expect(page.locator('#nota-unidad')).toContainText('Se moverá a la región Centro');

  await salir(page);
  await entrar(page, 'regional.centro@test');
  await page.getByRole('button', { name: 'Unidades' }).click();
  const tabla = page.locator('#tabla-unidades');
  await expect(tabla).toContainText('Centro de Salud Nuevo');
  await expect(tabla).toContainText('Hospital de Prueba A');
  await expect(tabla).not.toContainText('Hospital de Prueba C');
  await expect(page.locator('#tabla-regiones')).toContainText('2 de 10');
  await expect(page.locator('#tabla-regiones')).not.toContainText('Huasteca');
});

test('Coordinación ve todas las unidades y captura cuántas supervisa cada región', async ({ page }) => {
  const s = await instalarMock(page);
  await entrar(page, 'coord@test');
  await page.getByRole('button', { name: 'Unidades' }).click();
  await expect(page.locator('#tabla-unidades')).toContainText('Hospital de Prueba C');
  await expect(page.locator('#conteo-unidades')).toHaveText('3 unidad(es)');
  await page.getByLabel('Región').selectOption({ label: 'Huasteca Norte' });
  await expect(page.locator('#conteo-unidades')).toHaveText('1 unidad(es)');
  const esperados = page.getByLabel('Hospitales esperados Huasteca Norte');
  await esperados.fill('4'); await esperados.dispatchEvent('change');
  await expect.poll(() => s.oficinas[1].hospitales_esperados).toBe(4);
});

test('la unidad no ve la pestaña Unidades', async ({ page }) => {
  await instalarMock(page);
  await entrar(page, 'unidad.a@test');
  await expect(page.getByRole('button', { name: 'Unidades' })).toBeHidden();
});

test('la región consulta y carga su directorio de personal y de proveedores', async ({ page }) => {
  const s = await instalarMock(page);
  await entrar(page, 'regional.centro@test');
  await page.getByRole('button', { name: 'Directorios' }).click();
  const personal = page.locator('#tabla-personal');
  await expect(personal).toContainText('Ana Pérez');
  await expect(personal).not.toContainText('Luis Gómez');
  await expect(page.locator('#tabla-prov')).toContainText('Biomédica del Centro');

  await page.getByRole('button', { name: 'Agregar persona' }).click();
  const d = page.locator('dialog');
  await d.getByLabel('Unidad').selectOption({ label: 'Centro de Salud Prueba B' });
  await d.getByLabel('Nombre').fill('Rosa Díaz');
  await d.getByLabel('Puesto').fill('Enfermera jefa');
  await d.getByLabel('Teléfono').fill('444 555 1234');
  await d.getByLabel('Correo').fill('rosa@test.mx');
  await d.getByRole('button', { name: 'Guardar' }).click();
  await expect(personal).toContainText('Rosa Díaz');
  await expect(personal).toContainText('Enfermera jefa');

  await page.getByRole('button', { name: 'Agregar proveedor' }).click();
  await d.getByLabel('Nombre o razón social').fill('Rayos X SLP');
  await d.getByLabel('Servicio que ofrece').fill('Mantenimiento de equipo de imagenología');
  await d.getByLabel('Teléfono').fill('444 300 0000');
  await d.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.locator('#tabla-prov')).toContainText('Rayos X SLP');

  await page.locator('#tabla-personal tr', { hasText: 'Ana Pérez' }).getByRole('button', { name: 'Editar' }).click();
  await d.getByLabel('Estado').selectOption('false');
  await d.getByRole('button', { name: 'Guardar' }).click();
  await expect(personal).not.toContainText('Ana Pérez');
  expect(s.personal.find(p => p.nombre === 'Ana Pérez').activo).toBe(false);
});

test('la unidad no ve la pestaña Directorios', async ({ page }) => {
  await instalarMock(page);
  await entrar(page, 'unidad.a@test');
  await expect(page.getByRole('button', { name: 'Directorios' })).toBeHidden();
});
