const { test, expect } = require('@playwright/test');
const { instalarMock, entrar, salir } = require('./mock');

const sinImprimir = (page) => page.evaluate(() => { window.print = () => { window._impreso = document.getElementById('impresion').innerText; }; });
const impreso = (page) => page.evaluate(() => window._impreso || '');

test('v1.8: tiquete de servicio y vale de equipo en PDF', async ({ page }) => {
  const s = await instalarMock(page);
  s.servicios.push({ id: 90, folio: 'SV-00001', equipo_id: 1, clues: 'SLTEST000001', tipo: 'correctivo', fecha: '2026-12-01', realizado_por: 'Técnico X',
    proveedor: 'Biomédica del Centro', diagnostico: 'Sensor de flujo dañado', acciones: 'Cambio de sensor', tiempo_horas: 2.5, estado_final: 'operativo', registrado_por_nombre: 'Usuario Unidad A' });
  await entrar(page, 'unidad.a@test');
  await sinImprimir(page);
  await page.locator('#tabla tr', { hasText: 'EM-000001' }).getByRole('button', { name: 'Expediente' }).click();
  await page.getByRole('button', { name: 'Tiquete de servicio' }).click();
  await expect.poll(() => impreso(page)).toContain('Orden de servicio · SV-00001');
  expect(await impreso(page)).toContain('2.5 horas');
  expect(await impreso(page)).toContain('Recibe el equipo');

  await page.getByRole('button', { name: 'Préstamos' }).click();
  await page.getByRole('button', { name: 'Nuevo vale' }).click();
  const d = page.locator('dialog');
  await d.getByLabel('Folio del equipo').fill('em-000002');
  await d.getByLabel('Entrega (nombre y cargo)').fill('Jefe de conservación');
  await d.getByLabel('Recibe (nombre, cargo o empresa)').fill('Biomédica del Centro');
  await d.getByLabel('Motivo').fill('Cambio de pantalla');
  await d.getByRole('button', { name: 'Registrar vale' }).click();
  await expect(page.locator('#aviso')).toContainText('Vale VE-00001 registrado');
  await expect.poll(() => impreso(page)).toContain('Vale de equipo · VE-00001');
  await page.locator('#tabla-vales').getByRole('button', { name: 'Registrar regreso' }).click();
  await d.getByRole('button', { name: 'Registrar regreso' }).click();
  await expect(page.locator('#aviso')).toContainText('Regreso registrado');
  expect(s.vales[0].regreso_en).toBeTruthy();
});

test('v1.8: alerta sanitaria llega a la unidad afectada, que la atiende', async ({ page }) => {
  const s = await instalarMock(page);
  await entrar(page, 'coord@test');
  await page.getByRole('button', { name: 'Mantenimiento' }).click();
  await page.getByRole('button', { name: 'Alertas sanitarias' }).click();
  await page.getByRole('button', { name: 'Nueva alerta sanitaria' }).click();
  const d = page.locator('dialog');
  await d.getByLabel('Fuente').fill('COFEPRIS');
  await d.getByLabel('Título').fill('Falla de batería');
  await d.getByLabel('Marca afectada').fill('ZOLL');
  await d.getByLabel('Modelo afectado').fill('m-2');
  await d.getByRole('button', { name: 'Registrar alerta' }).click();
  await expect(page.locator('#aviso')).toContainText('Alerta AS-0001 registrada: 2 equipo(s) coinciden');
  await salir(page);

  await entrar(page, 'unidad.a@test');
  await page.getByRole('button', { name: 'Mantenimiento' }).click();
  await page.getByRole('button', { name: 'Alertas sanitarias' }).click();
  await expect(page.locator('#tabla-afectados tbody tr')).toHaveCount(1);
  await page.locator('#tabla-afectados').getByRole('button', { name: 'Registrar atención' }).click();
  await d.getByLabel('Qué se hizo con el equipo').fill('Se cambió la batería');
  await d.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.locator('#aviso')).toContainText('Atención registrada');
  expect(s.atenciones[0]).toMatchObject({ equipo_id: 3, nota: 'Se cambió la batería' });
});

test('v1.8: insumos, prioridad de sustitución, indicadores, vencimientos y resumen semanal', async ({ page }) => {
  const s = await instalarMock(page);
  s.equipos[0].anio_adquisicion = 2008; // ventilador de 18 años, criticidad 1
  s.equipos[0].garantia_fin = new Date(Date.now() + 20 * 86400000).toISOString().slice(0, 10);
  s.fallas.push({ id: 70, folio: 'RF-00001', equipo_id: 1, clues: 'SLTEST000001', descripcion: 'No cicla', fuera_servicio: true, riesgo: 'alto', estado: 'abierto',
    reportado_por_nombre: 'Usuario Unidad A', reportado_en: new Date(Date.now() - 3 * 86400000).toISOString() });
  await entrar(page, 'coord@test');
  await page.getByRole('button', { name: 'Tablero' }).click();
  await expect(page.locator('#resumen-semanal')).toContainText('Riesgo alto sin resolver');
  await expect(page.locator('#resumen-semanal')).toContainText('RF-00001');
  await page.locator('#avisos').click();
  await expect(page.locator('dialog')).toContainText('Garantía EM-000001');
  await page.locator('dialog').getByRole('button', { name: 'Cerrar' }).click();

  await page.getByRole('button', { name: 'Mantenimiento' }).click();
  await page.getByRole('button', { name: 'Insumos' }).click();
  await page.getByRole('button', { name: 'Nuevo insumo' }).click();
  const d = page.locator('dialog');
  await d.getByLabel('Clave CNIS del equipo que lo usa').selectOption('531.003');
  await d.getByLabel('Nombre del insumo').fill('Electrodos de desfibrilación');
  await d.getByLabel('Consumo anual por equipo').fill('6');
  await d.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.locator('#aviso')).toContainText('Insumo guardado');
  // Consolidado: dos desfibriladores funcionando × 6 = 12
  await expect(page.locator('#tabla-necesidades')).toContainText('12');

  await page.getByRole('button', { name: 'Prioridad de sustitución' }).click();
  // Ventilador: 30 (edad) + 25 (crit 1) + 4 (1 falla) + 0 = 59
  await expect(page.locator('#tabla-sustitucion tbody tr').first()).toContainText('59');
  await expect(page.locator('#tabla-sustitucion tbody tr').first()).toContainText('EM-000001');

  await page.getByRole('button', { name: 'Indicadores' }).click();
  await expect(page.locator('#i-cifras')).toContainText('Fallas reportadas');
  await expect(page.locator('#i-fuera')).toContainText('EM-000001');
});
