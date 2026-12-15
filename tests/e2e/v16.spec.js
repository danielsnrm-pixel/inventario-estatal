const { test, expect } = require('@playwright/test');
const { instalarMock, entrar, salir } = require('./mock');

test('v1.6: comenzar proceso desde Bajas buscando el equipo; la unidad sube el dictamen del proveedor', async ({ page }) => {
  const s = await instalarMock(page);
  await entrar(page, 'unidad.a@test');
  await page.getByRole('button', { name: 'Bajas' }).click();
  await page.getByRole('button', { name: 'Comenzar proceso de baja' }).click();
  const d = page.locator('dialog');
  await d.getByLabel('Buscar equipo').fill('Zoll');
  await d.getByRole('button', { name: 'Buscar' }).click();
  // La unidad solo encuentra lo suyo: el desfibrilador de la otra unidad no aparece.
  await expect(d.locator('#cb-resultados tbody tr')).toHaveCount(1);
  await expect(d).not.toContainText('C-DESF-1');
  await d.getByRole('button', { name: 'Elegir' }).click();
  await expect(d.locator('#cb-elegido')).toContainText('A-DES-1');
  await expect(d.locator('#cb-elegido')).toContainText('531.003');
  await d.getByLabel('Revisé los datos y son correctos').check();
  await d.getByLabel('Motivo de la baja').fill('No descarga');
  await d.getByRole('button', { name: 'Comenzar proceso' }).click();
  await expect(page.locator('#aviso')).toContainText('Proceso de baja SB-00001 iniciado');
  await expect(page.locator('#tabla-bajas')).toContainText('EM-000003');

  await page.locator('#tabla-bajas').getByRole('button', { name: 'Subir dictamen' }).click();
  await d.getByLabel('Archivo').setInputFiles({ name: 'dictamen proveedor.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 prueba') });
  await d.getByLabel('Quién lo expidió').fill('Biomédica del Centro');
  await d.getByRole('button', { name: 'Subir dictamen' }).click();
  await expect(page.locator('#aviso')).toContainText('Dictamen subido');
  const b = s.bajas[0];
  expect(b.archivo_dictamen).toMatch(new RegExp(`^${b.id}/dictamen/\\d+-dictamen_proveedor\\.pdf$`));
  expect(s.archivosBaja[b.archivo_dictamen]).toBeTruthy();
  await expect(page.locator('#tabla-bajas')).toContainText('Archivo de proveedor');
  await page.locator('#tabla-bajas').getByRole('button', { name: 'Enviar a revisión' }).click();
  await d.getByRole('button', { name: 'Enviar a revisión' }).click();
  await expect(page.locator('#tabla-bajas')).toContainText('En revisión');

  // Pide la cancelación; la confirma la región.
  await page.locator('#tabla-bajas').getByRole('button', { name: 'Pedir cancelación' }).click();
  await d.getByLabel('Por qué pide la cancelación').fill('El proveedor sí lo reparó');
  await d.getByRole('button', { name: 'Pedir cancelación' }).click();
  await expect(page.locator('#tabla-bajas')).toContainText('Cancelación pedida');
  await page.locator('#tabla-bajas').getByRole('button', { name: 'Ver estado' }).click();
  await expect(d).toContainText('Pidió la cancelación: El proveedor sí lo reparó');
  await d.getByRole('button', { name: 'Cerrar' }).click();
  await salir(page);

  await entrar(page, 'regional.centro@test');
  await page.getByRole('button', { name: 'Bajas' }).click();
  await page.locator('#tabla-bajas').getByRole('button', { name: 'Cancelar proceso' }).click();
  await expect(d).toContainText('El proveedor sí lo reparó');
  await d.getByLabel('Nota').fill('Se confirma');
  await d.getByRole('button', { name: 'Cancelar proceso' }).click();
  await expect(page.locator('#aviso')).toContainText('Proceso cancelado');
  expect(s.equipos[2].estado).toBe('funcional');
});

test('v1.6: la unidad crea el dictamen formato B con antecedentes automáticos, fotos y PDF', async ({ page }) => {
  const s = await instalarMock(page);
  s.fallas.push({ id: 70, folio: 'RF-00001', equipo_id: 2, clues: 'SLTEST000001', descripcion: 'No enciende la pantalla', fuera_servicio: true, estado: 'abierto',
    reportado_por_nombre: 'Usuario Unidad A', reportado_en: new Date(Date.now() - 10 * 86400000).toISOString() });
  await entrar(page, 'unidad.a@test');
  await page.locator('#tabla tr', { hasText: 'EM-000002' }).getByRole('button', { name: 'Comenzar proceso de baja' }).click();
  const d = page.locator('dialog');
  await d.getByLabel('Revisé los datos y son correctos').check();
  await d.getByLabel('Motivo de la baja').fill('Pantalla dañada');
  await d.getByRole('button', { name: 'Comenzar proceso' }).click();
  await page.getByRole('button', { name: 'Bajas' }).click();
  await page.locator('#tabla-bajas').getByRole('button', { name: 'Crear dictamen (formato B)' }).click();
  // Secciones 1 y 2 automáticas.
  await expect(d).toContainText('A-MON-1');
  await expect(d).toContainText('RF-00001');
  await expect(d.locator('.resumen')).toContainText('1Fallas en 24 meses');
  await d.getByLabel('Hallazgos (diagnóstico técnico)').fill('Tarjeta de video quemada');
  await d.getByLabel('Costo estimado de la reparación (MXN)').fill('60000');
  await d.getByLabel('Costo de referencia de un equipo nuevo (MXN)').fill('100000');
  await d.getByRole('checkbox', { name: 'Reparación incosteable' }).check();
  await d.getByLabel('Causa principal').selectOption('incosteable');
  await d.getByLabel('Fundamento').fill('La reparación supera el 50% del valor de uno nuevo');
  await d.getByLabel('Prioridad').selectOption('alta');
  await d.getByLabel('Foto 1').setInputFiles({ name: 'general.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('foto') });
  await d.getByLabel('Director o responsable de la unidad').fill('Dra. Responsable');
  await d.getByRole('button', { name: 'Guardar dictamen' }).click();
  await expect(page.locator('#aviso')).toContainText('Dictamen guardado');
  const dic = s.bajas[0].dictamen;
  expect(dic).toMatchObject({ formato: 'B', resultado: 'procede', causas: ['incosteable'], causa_principal: 'incosteable', prioridad: 'alta',
    costo_reparacion: 60000, costo_nuevo: 100000, identificacion: { folio: 'EM-000002', serie: 'A-MON-1' }, antecedentes: { fallas: 1 } });
  expect(dic.fotos).toHaveLength(1);
  expect(dic.fotos[0].ruta).toMatch(new RegExp(`^${s.bajas[0].id}/fotos/`));
  expect(dic.firmas).toMatchObject({ elaboro: 'Usuario Unidad A', responsable: 'Dra. Responsable' });

  // PDF: se arma la hoja de impresión con las 9 secciones.
  await page.evaluate(() => { window.print = () => { window._impreso = document.getElementById('impresion').innerText; }; });
  await page.locator('#tabla-bajas').getByRole('button', { name: 'PDF del dictamen' }).click();
  await expect.poll(() => page.evaluate(() => window._impreso || '')).toContain('9. Firmas');
  const hoja = await page.evaluate(() => window._impreso);
  expect(hoja).toContain('Dictamen técnico de baja · SB-00001');
  expect(hoja).toContain('60% de un equipo nuevo');
  expect(hoja).toContain('Dra. Responsable');
});
