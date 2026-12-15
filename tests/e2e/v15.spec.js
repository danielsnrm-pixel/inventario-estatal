const { test, expect } = require('@playwright/test');
const { instalarMock, entrar, salir } = require('./mock');

test('expediente: Coordinación registra el contrato, la unidad un mantenimiento y descarga el PDF', async ({ page }) => {
  const s = await instalarMock(page);
  s.fallas.push({ id: 90, folio: 'RF-00001', equipo_id: 1, clues: 'SLTEST000001', descripcion: 'Alarma de presión alta', fuera_servicio: true,
    estado: 'resuelto', proveedor: 'Servicios Médicos SA', reportado_por_nombre: 'Usuario Unidad A', reportado_en: '2026-10-01T10:00:00Z', resuelto_en: '2026-10-03T10:00:00Z' });
  await entrar(page, 'coord@test');
  await page.getByRole('button', { name: 'Expediente' }).first().click();
  await page.locator('#sub-expediente').getByRole('button', { name: 'Contratos' }).click();
  await page.getByRole('button', { name: 'Nuevo contrato' }).click();
  const d = page.locator('dialog');
  await d.getByLabel('Número de contrato').fill('IMB-2026-07');
  await d.getByLabel('Proveedor').fill('Servicios Médicos SA');
  await d.getByLabel('Inicio de vigencia').fill('2026-01-01');
  await d.getByLabel('Fin de vigencia').fill('2026-12-31');
  await d.getByRole('button', { name: 'Crear contrato' }).click();
  await page.locator('#tabla-contratos').getByRole('button', { name: 'Ver y editar' }).click();
  await d.getByLabel('Asignar equipos por folio').fill('em-000001, EM-999999');
  await d.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.locator('#aviso')).toContainText('EM-999999: no se encontró');
  expect(s.equipoContratos).toMatchObject([{ equipo_id: 1, desde: '2026-01-01', hasta: null }]);
  await salir(page);

  await entrar(page, 'unidad.a@test');
  await page.locator('#tabla tr', { hasText: 'EM-000001' }).getByRole('button', { name: 'Expediente' }).click();
  const ficha = page.locator('#x-ficha');
  await expect(ficha).toContainText('IMB-2026-07');
  await expect(ficha).toContainText('Alarma de presión alta');
  await expect(page.getByRole('button', { name: 'Contrato y propiedad' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Registrar servicio' }).click();
  await d.getByLabel('Quién lo realizó (técnico o empresa)').fill('Ing. Juan López');
  await d.getByLabel('Contrato').selectOption({ label: 'IMB-2026-07 · Servicios Médicos SA' });
  await d.getByLabel('Acciones realizadas').fill('Cambio de filtros y prueba de alarmas');
  await d.getByRole('button', { name: 'Registrar' }).click();
  await expect(page.locator('#aviso')).toContainText('Servicio SV-00001 registrado');
  await expect(ficha).toContainText('Mantenimiento preventivo');
  await expect(ficha).toContainText('Ing. Juan López');
  expect(s.servicios[0]).toMatchObject({ tipo: 'preventivo', contrato_id: s.contratos[0].id, estado_final: 'operativo' });

  // El PDF se arma con la impresión del navegador: la hoja lleva membrete y todo el expediente.
  await page.evaluate(() => { window.__impreso = null; window.print = () => { window.__impreso = document.getElementById('impresion')?.innerText; }; });
  await page.getByRole('button', { name: 'Descargar PDF' }).click();
  const impreso = await page.evaluate(() => window.__impreso);
  expect(impreso).toContain('Expediente del equipo');
  expect(impreso).toContain('Ing. Juan López');
  expect(impreso).toContain('IMB-2026-07');
});

test('Coordinación marca un equipo como comodato desde su expediente', async ({ page }) => {
  const s = await instalarMock(page);
  s.contratos.push({ id: 70, numero: 'COM-0003', tipo: 'comodato', proveedor: 'Proveedor de gases', vigencia_inicio: '2024-06-01', vigencia_fin: null });
  await entrar(page, 'coord@test');
  await page.getByRole('button', { name: 'Expediente' }).first().click();
  await page.locator('#x-buscar').getByLabel('Buscar equipo').fill('A-DES-1');
  await page.locator('#x-buscar').getByRole('button', { name: 'Buscar' }).click();
  await page.getByRole('button', { name: 'Contrato y propiedad' }).click();
  await page.locator('dialog').getByLabel('Agregar contrato').selectOption({ label: 'COM-0003 · Comodato · Proveedor de gases' });
  await page.locator('dialog').getByRole('button', { name: 'Guardar' }).click();
  await expect(page.locator('#x-ficha')).toContainText('Comodato');
  expect(s.equipos[2].propiedad).toBe('comodato');
});

test('v1.5.1: quitar del inventario se llama Eliminar y la tabla se desplaza a lo ancho', async ({ page }) => {
  const s = await instalarMock(page);
  await page.setViewportSize({ width: 900, height: 700 });
  await entrar(page, 'coord@test');
  const caja = page.locator('#vista-inventario .desplazable');
  expect(await caja.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true);
  await expect(page.locator('#tabla')).not.toContainText('Dar de baja');
  await page.locator('#tabla tr', { hasText: 'EM-000003' }).getByRole('button', { name: 'Eliminar' }).click();
  await expect(page.locator('dialog')).toContainText('Comenzar proceso de baja');
  await page.locator('dialog').getByLabel('Motivo').fill('Registro duplicado');
  await page.locator('dialog').getByRole('button', { name: 'Eliminar' }).click();
  await expect(page.locator('#aviso')).toContainText('Equipo eliminado del inventario');
  await expect(page.locator('#filtros').getByLabel('Registros').locator('option')).toHaveText(['Activos', 'Eliminados']);
});
