const { test, expect } = require('@playwright/test');
const { instalarMock, entrar, salir } = require('./mock');

test('la oficina regional presta equipo de una de sus unidades y registra la devolución', async ({ page }) => {
  const s = await instalarMock(page);
  await entrar(page, 'regional.centro@test');
  const fila = page.locator('#tabla tr', { hasText: 'EM-000002' });
  await fila.getByRole('button', { name: 'Prestar' }).click();
  const d = page.locator('dialog');
  await d.getByLabel('Unidad que lo recibe').selectOption({ label: 'Hospital de Prueba C' });
  await d.getByLabel('Motivo').fill('Contingencia en urgencias');
  await d.getByRole('button', { name: 'Registrar préstamo' }).click();
  await expect(page.locator('#aviso')).toContainText('Préstamo registrado');
  expect(s.prestamos[0]).toMatchObject({ equipo_id: 2, clues_destino: 'SLTEST000003' });
  await page.getByRole('button', { name: 'Préstamos' }).click();
  await page.locator('#tabla-pre').getByRole('button', { name: 'Registrar devolución' }).click();
  await expect(page.locator('#aviso')).toContainText('Devolución registrada');
  expect(s.prestamos[0].devuelto_en).toBeTruthy();
});

test('baja: la unidad comienza el proceso, la región dictamina y Coordinación la autoriza', async ({ page }) => {
  const s = await instalarMock(page);
  await entrar(page, 'unidad.a@test');
  await page.locator('#tabla tr', { hasText: 'EM-000002' }).getByRole('button', { name: 'Comenzar proceso de baja' }).click();
  const d = page.locator('dialog');
  await expect(d).toContainText('A-MON-1');
  await d.getByLabel('Revisé los datos y son correctos').check();
  await d.getByLabel('Motivo de la baja').fill('Pantalla rota, sin refacción');
  await d.getByRole('button', { name: 'Comenzar proceso' }).click();
  await expect(page.locator('#aviso')).toContainText('Proceso de baja SB-00001 iniciado');
  expect(s.equipos[1].estado).toBe('espera_baja');
  await page.getByRole('button', { name: 'Bajas' }).click();
  await expect(page.locator('#tabla-bajas')).toContainText('Solicitada');
  // La unidad no cancela directo: la pide.
  await expect(page.locator('#tabla-bajas').getByRole('button', { name: 'Cancelar proceso' })).toHaveCount(0);
  await expect(page.locator('#tabla-bajas').getByRole('button', { name: 'Pedir cancelación' })).toHaveCount(1);
  await salir(page);

  await entrar(page, 'regional.centro@test');
  await page.getByRole('button', { name: 'Bajas' }).click();
  await page.locator('#tabla-bajas').getByRole('button', { name: 'Crear dictamen (formato B)' }).click();
  await d.getByRole('checkbox', { name: 'Sin refacciones o descontinuado' }).check();
  await d.getByLabel('Hallazgos (diagnóstico técnico)').fill('Panel LCD dañado; el fabricante ya no surte la pieza');
  await d.getByLabel('Fundamento').fill('Sin refacciones en el mercado');
  await d.getByRole('button', { name: 'Guardar dictamen' }).click();
  await expect(page.locator('#aviso')).toContainText('Dictamen guardado');
  await page.locator('#tabla-bajas').getByRole('button', { name: 'Enviar a revisión' }).click();
  await d.getByRole('button', { name: 'Enviar a revisión' }).click();
  await expect(page.locator('#aviso')).toContainText('Dictamen enviado a revisión');
  expect(s.bajas[0]).toMatchObject({ estado: 'en_revision', dictamen: { formato: 'B', causas: ['sin_refacciones'], resultado: 'procede' } });
  await salir(page);

  await entrar(page, 'coord@test');
  await page.getByRole('button', { name: 'Proyectos' }).click();
  await page.getByRole('button', { name: 'Nuevo proyecto' }).click();
  await page.locator('dialog').getByLabel('Nombre').fill('Sustitución de monitores 2027');
  await page.locator('dialog').getByLabel('Fuente de financiamiento').fill('Fondo estatal');
  await page.locator('dialog').getByRole('button', { name: 'Crear proyecto' }).click();
  await expect(page.locator('#aviso')).toContainText('Proyecto PS-0001 creado');
  await page.getByRole('button', { name: 'Bajas' }).click();
  await page.locator('#tabla-bajas').getByRole('button', { name: 'Ver estado' }).click();
  await d.getByLabel('Agregar a proyecto de sustitución').selectOption({ label: 'PS-0001 · Sustitución de monitores 2027' });
  await d.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.locator('#aviso')).toContainText('Equipo agregado al proyecto');
  await page.locator('#tabla-bajas').getByRole('button', { name: 'Revisar' }).click();
  await expect(d).toContainText('Panel LCD dañado');
  await d.getByLabel('Acción').selectOption({ label: 'Autorizar la baja (el equipo se elimina del inventario)' });
  await d.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.locator('#tabla-bajas')).toContainText('Sin equipos en proceso de baja');
  await page.locator('#b-estado').selectOption('todas');
  await expect(page.locator('#tabla-bajas')).toContainText('Autorizada');
  await expect(page.locator('#tabla-bajas')).toContainText('PS-0001 · Sustitución de monitores 2027');
  expect(s.equipos[1].estado_registro).toBe('baja');
  expect(s.pasosBaja.map(p => p.estado)).toEqual(['solicitada', 'en_dictamen', 'en_revision', 'autorizada']);
});

test('la unidad ve el proyecto de sustitución de su equipo, sin costos ni edición', async ({ page }) => {
  const s = await instalarMock(page);
  s.proyectos.push({ id: 50, folio: 'PS-0001', nombre: 'Ventiladores 2027', ejercicio: 2027, fuente_financiamiento: 'Fondo estatal', estado: 'autorizado', creado_en: '2026-12-15T00:00:00Z' },
    { id: 51, folio: 'PS-0002', nombre: 'Otro hospital', ejercicio: 2027, estado: 'planeacion', creado_en: '2026-12-15T00:00:00Z' });
  s.proyectoEquipos.push({ equipo_id: 1, proyecto_id: 50 }, { equipo_id: 4, proyecto_id: 51 });
  await entrar(page, 'unidad.a@test');
  await page.getByRole('button', { name: 'Proyectos' }).click();
  await expect(page.locator('#tabla-proyectos tbody tr')).toHaveCount(1);
  await expect(page.locator('#tabla-proyectos')).toContainText('Ventiladores 2027');
  await expect(page.locator('#tabla-proyectos')).not.toContainText('Costo');
  await expect(page.getByRole('button', { name: 'Nuevo proyecto' })).toHaveCount(0);
  await page.locator('#tabla-proyectos').getByRole('button', { name: 'Ver equipos' }).click();
  await expect(page.locator('dialog')).toContainText('EM-000001');
  await expect(page.locator('dialog input[name="nombre"]')).toHaveCount(0);
});
