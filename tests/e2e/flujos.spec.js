const { test, expect } = require('@playwright/test');
const path = require('path');
const fs = require('fs');
const os = require('os');
const XLSX = require('xlsx');
const { instalarMock, entrar, salir } = require('./mock');

test('la unidad solicita un cambio de serie y Coordinación lo autoriza', async ({ page }) => {
  const s = await instalarMock(page);
  await entrar(page, 'unidad.a@test');
  await page.locator('tr', { hasText: 'A-VENT-1' }).getByRole('button', { name: 'Solicitar cambio' }).click();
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
  await page.locator('tr', { hasText: 'A-MON-1' }).getByRole('button', { name: 'Prestar' }).click();
  await page.getByLabel('Unidad que lo recibe').selectOption('SLTEST000002');
  await page.getByLabel('Motivo').fill('Contingencia');
  await page.getByRole('button', { name: 'Registrar préstamo' }).click();
  await expect(page.locator('#aviso')).toHaveText('Préstamo registrado');
  const propia = page.locator('#tabla tr', { hasText: 'A-MON-1' });
  await expect(propia).toContainText('Prestado a Centro de Salud Prueba B');
  await expect(propia.getByRole('button', { name: 'Prestar' })).toHaveCount(0);
  await salir(page);

  await entrar(page, 'unidad.b@test');
  const fila = page.locator('#tabla tr', { hasText: 'A-MON-1' });
  await expect(fila).toContainText('En préstamo de Hospital de Prueba A');
  await expect(fila.getByLabel('Estado')).toHaveCount(0);
});

test('el administrador importa un archivo y ve aceptados y rechazados', async ({ page }) => {
  await instalarMock(page);
  const hoja = XLSX.utils.json_to_sheet([
    { clues: 'SLTEST000001', nombre_original: 'ELECTROCAUTERIO', estado: 'funcional', serie: 'Q-1', costo: '$350,000' },
    { clues: 'SLFALSA00001', nombre_original: 'X', estado: 'funcional' },
    { clues: 'SLTEST000001', nombre_original: 'VENTILADOR', estado: 'funcional', serie: 'A-VENT-1' },
    { clues: 'SLTEST000001', nombre_original: 'MONITOR', estado: 'roto', serie: 'Q-9' },
  ]);
  const libro = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(libro, hoja, 'Carga');
  const archivo = path.join(os.tmpdir(), 'carga_prueba.xlsx'); XLSX.writeFile(libro, archivo);

  await entrar(page, 'admin@test');
  await page.getByRole('button', { name: 'Administración' }).click();
  await page.locator('#archivo').setInputFiles(archivo);
  await expect(page.locator('#resultado-imp')).toContainText('1 aceptado(s), 3 rechazado(s)');
  await expect(page.locator('#resultado-imp')).toContainText('Renglón 3: CLUES inexistente');
  await expect(page.locator('#resultado-imp')).toContainText('Renglón 5: Estado inválido');
  fs.unlinkSync(archivo);
});
