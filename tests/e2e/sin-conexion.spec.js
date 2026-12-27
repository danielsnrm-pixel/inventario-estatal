const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const { instalarMock, entrar } = require('./mock');

// PNG de 2×2 px para simular la foto tomada con el teléfono.
const FOTO = { name: 'foto.png', mimeType: 'image/png',
  buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==', 'base64') };

async function sinSenal(page, s, apagada = true) {
  s.sinRed = apagada;
  await page.context().setOffline(apagada);
}

// Coordinación crea una visita del 100 % de la unidad A (3 equipos) y la abre.
async function visitaAbierta(page) {
  await page.getByRole('button', { name: 'Herramientas' }).click();
  await page.getByRole('button', { name: 'Validación de inventarios' }).click();
  await page.getByRole('button', { name: 'Nueva visita' }).click();
  const d = page.locator('dialog');
  await d.locator('select[name="clues"]').selectOption('SLTEST000001');
  await d.getByLabel('Porcentaje a validar').fill('100');
  await d.getByRole('button', { name: 'Crear visita' }).click();
  await expect(page.locator('#tabla-muestra tbody tr')).toHaveCount(3);
  await expect(page.locator('main')).toContainText('Guardada en este equipo');
  return d;
}

test('sin señal el recorrido se guarda en el equipo y se envía solo al volver la conexión', async ({ page }) => {
  const s = await instalarMock(page);
  await entrar(page, 'coord@test');
  const d = await visitaAbierta(page);
  await sinSenal(page, s);

  await page.locator('#tabla-muestra tr', { hasText: 'EM-000001' }).getByRole('button', { name: 'Encontrado' }).click();
  await d.getByLabel('Estado en que se encontró').selectOption('no_funcional');
  await d.getByLabel('Foto').setInputFiles(FOTO);
  await d.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.locator('#aviso')).toContainText('quedó guardado en este equipo');
  const fila = page.locator('#tabla-muestra tr', { hasText: 'EM-000001' });
  await expect(fila).toContainText('Encontrado');
  await expect(fila).toContainText('Por enviar');
  // La foto tomada sin señal se puede ver.
  await fila.getByRole('button', { name: 'Ver foto' }).click();
  await expect(d.locator('img.foto')).toBeVisible();
  await d.getByRole('button', { name: 'Cerrar' }).click();

  await page.locator('#tabla-muestra tr', { hasText: 'EM-000002' }).getByRole('button', { name: 'No localizado' }).click();
  await d.getByRole('button', { name: 'Marcar como no localizado' }).click();
  await page.getByRole('button', { name: 'Registrar equipo no inventariado' }).click();
  await d.getByLabel('Nombre del equipo').fill('Electrocardiógrafo');
  await d.getByLabel('Foto').setInputFiles(FOTO);
  await d.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.locator('#tabla-sobrantes')).toContainText('Electrocardiógrafo');
  await expect(page.locator('.pendientes-envio')).toContainText('3 cambio(s) guardados en este equipo');

  // Cerrar necesita conexión.
  await page.getByRole('button', { name: 'Cerrar visita' }).click();
  await expect(page.locator('#aviso')).toContainText('necesita conexión');
  expect(s.muestra.every(m => m.resultado === 'pendiente')).toBe(true);
  expect(s.sobrantes).toHaveLength(0);

  await sinSenal(page, s, false);
  await expect(page.locator('#aviso')).toContainText('Se enviaron 3 cambio(s)');
  await expect(page.locator('.pendientes-envio')).toHaveCount(0);
  await expect(page.locator('#tabla-muestra')).not.toContainText('Por enviar');
  expect(s.muestra.find(m => m.equipo_id === 1)).toMatchObject({ resultado: 'encontrado', estado_encontrado: 'no_funcional' });
  expect(s.muestra.find(m => m.equipo_id === 2)).toMatchObject({ resultado: 'no_localizado' });
  expect(s.sobrantes).toMatchObject([{ nombre: 'Electrocardiógrafo' }]);
  expect(Object.keys(s.fotos)).toHaveLength(2);

  await page.getByRole('button', { name: 'Cerrar visita' }).click();
  await d.getByRole('button', { name: 'Cerrar visita' }).click();
  await expect(page.locator('#aviso')).toContainText('Visita cerrada');
});

test('la app abre sin internet con las visitas guardadas y vuelve a la plataforma completa con la señal', async ({ page }) => {
  const s = await instalarMock(page);
  await entrar(page, 'coord@test');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await visitaAbierta(page);
  await sinSenal(page, s);
  await page.reload();

  await expect(page.locator('#usuario')).toContainText('Sin conexión');
  await expect(page.getByRole('button', { name: 'Inventario' })).toBeHidden();
  await expect(page.locator('main')).toContainText('Solo se muestran las visitas guardadas en este equipo');
  await expect(page.getByRole('button', { name: 'Nueva visita' })).toHaveCount(0);
  await page.locator('#tabla-visitas').getByRole('button', { name: 'Abrir' }).click();
  await expect(page.locator('main')).toContainText('se muestra la copia guardada en este equipo');
  const d = page.locator('dialog');
  await page.locator('#tabla-muestra tr', { hasText: 'EM-000003' }).getByRole('button', { name: 'No localizado' }).click();
  await d.getByRole('button', { name: 'Marcar como no localizado' }).click();
  await expect(page.locator('#tabla-muestra tr', { hasText: 'EM-000003' })).toContainText('Por enviar');

  await sinSenal(page, s, false);
  await expect(page.locator('#aviso')).toContainText('Se enviaron 1 cambio(s)');
  expect(s.muestra.find(m => m.equipo_id === 3)).toMatchObject({ resultado: 'no_localizado' });
  await page.getByRole('button', { name: 'Usar la plataforma completa' }).click();
  await expect(page.getByRole('button', { name: 'Inventario' })).toBeVisible();
  await expect(page.locator('#usuario')).not.toContainText('Sin conexión');
});

test('lo que la base rechaza al volver la señal queda marcado y se puede descartar', async ({ page }) => {
  const s = await instalarMock(page);
  await entrar(page, 'coord@test');
  const d = await visitaAbierta(page);
  await sinSenal(page, s);
  await page.locator('#tabla-muestra tr', { hasText: 'EM-000002' }).getByRole('button', { name: 'No localizado' }).click();
  await d.getByRole('button', { name: 'Marcar como no localizado' }).click();
  // Mientras tanto alguien cerró la visita desde otro equipo.
  s.visitas[0].estado = 'cerrada';
  await sinSenal(page, s, false);
  await page.locator('.pendientes-envio').getByRole('button', { name: 'Enviar ahora' }).click();
  await expect(page.locator('.pendientes-envio .error')).toContainText('La visita ya está cerrada');
  await page.locator('.pendientes-envio').getByRole('button', { name: 'Descartar' }).click();
  await d.getByRole('button', { name: 'Descartar' }).click();
  await expect(page.locator('.pendientes-envio')).toHaveCount(0);
});

test('la lista de archivos que se guardan para usar sin internet está completa y con la versión actual', () => {
  const app = path.join(__dirname, '../../app');
  const sw = fs.readFileSync(path.join(app, 'sw.js'), 'utf8');
  const archivos = [];
  const recorrer = (dir) => fs.readdirSync(dir, { withFileTypes: true }).forEach(e => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) recorrer(p); else archivos.push(path.relative(app, p).split(path.sep).join('/'));
  });
  recorrer(app);
  for (const a of archivos.filter(a => a !== 'sw.js' && !a.startsWith('datos/cnis/'))) expect(sw, `falta ${a} en app/sw.js`).toContain(`'${a}'`);
  const { version } = require('../../package.json');
  expect(sw).toContain(`const VERSION = '${version}'`);
});
