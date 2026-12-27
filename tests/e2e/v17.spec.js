const { test, expect } = require('@playwright/test');
const { instalarMock, entrar, salir } = require('./mock');

test('v1.7: falla de riesgo alto avisa a la región y a Coordinación dentro de la plataforma', async ({ page }) => {
  const s = await instalarMock(page);
  await entrar(page, 'unidad.a@test');
  await expect(page.locator('#avisos-n')).toBeHidden(); // la unidad no recibe avisos de fallas
  await page.getByRole('button', { name: 'Herramientas' }).click();
  await page.getByRole('button', { name: 'Reportes de falla' }).click();
  await page.getByRole('button', { name: 'Reportar falla' }).click();
  const d = page.locator('dialog');
  await d.getByLabel('Equipo').selectOption({ index: 1 });
  await d.getByLabel('¿Qué falla presenta?').fill('No cicla');
  await d.getByLabel('Nombre de quien reporta').fill('Enf. Ruiz');
  await d.getByRole('button', { name: 'Enviar reporte' }).click();
  await expect(page.locator('#aviso')).toContainText('riesgo ALTO');
  await expect(page.locator('#tabla-fallas')).toContainText('Alto');
  await salir(page);

  await entrar(page, 'regional.centro@test');
  await expect(page.locator('#avisos-n')).toHaveText('1');
  await page.locator('#avisos').click();
  await expect(d).toContainText('Falla de riesgo alto: EM-000001');
  await d.getByRole('button', { name: 'Marcar como leídos' }).click();
  await expect(page.locator('#avisos-n')).toBeHidden();
  expect(s.avisosLeidos).toHaveLength(1);
  await salir(page);

  await entrar(page, 'coord@test');
  await expect(page.locator('#avisos-n')).toHaveText('1');
  await page.getByRole('button', { name: 'Herramientas' }).click();
  await page.getByRole('button', { name: 'Reportes de falla' }).click();
  await page.locator('#tabla-fallas').getByRole('button', { name: 'Seguimiento' }).click();
  await d.getByLabel('¿Qué sigue?').selectOption('riesgo');
  await d.locator('select[name="riesgo"]').selectOption('medio');
  await d.getByLabel('Nota (obligatoria)').fill('Hay respaldo en el piso');
  await d.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.locator('#aviso')).toContainText('Seguimiento guardado');
  expect(s.fallas[0].riesgo).toBe('medio');
});

test('v1.7: calendario de preventivos con frecuencias por clave y vencidos', async ({ page }) => {
  const s = await instalarMock(page);
  const hace = (dias) => new Date(Date.now() - dias * 86400000).toISOString().slice(0, 10);
  s.servicios.push({ id: 90, folio: 'SV-00001', equipo_id: 1, clues: 'SLTEST000001', tipo: 'preventivo', fecha: hace(200), realizado_por: 'Técnico' },
    { id: 91, folio: 'SV-00002', equipo_id: 2, clues: 'SLTEST000001', tipo: 'preventivo', fecha: hace(10), realizado_por: 'Técnico' });
  await entrar(page, 'coord@test');
  await page.getByRole('button', { name: 'Mantenimiento' }).click();
  await expect(page.locator('#m-cifras')).toContainText('Sin frecuencia definida');
  await page.getByRole('button', { name: 'Frecuencias por clave CNIS' }).click();
  const d = page.locator('dialog');
  await d.getByLabel('Meses 531.001').fill('6');
  await d.getByLabel('Meses 531.002').fill('12');
  await d.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.locator('#aviso')).toContainText('Se actualizaron 2 clave(s)');
  // Ventilador: último hace 200 días, cada 6 meses → vencido. Monitor: hace 10 días, cada 12 → al corriente.
  await expect(page.locator('#tabla-preventivos tbody tr')).toHaveCount(1);
  await expect(page.locator('#tabla-preventivos')).toContainText('EM-000001');
  await expect(page.locator('#tabla-preventivos')).toContainText('Vencido');
  await page.locator('#m-estado').selectOption('al_corriente');
  await expect(page.locator('#tabla-preventivos')).toContainText('EM-000002');
  // Frecuencia propia de un equipo
  await page.locator('#tabla-preventivos tr', { hasText: 'EM-000002' }).getByRole('button', { name: 'Frecuencia' }).click();
  await d.getByLabel('Cada cuántos meses').fill('3');
  await d.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.locator('#aviso')).toContainText('Frecuencia guardada');
  expect(s.equipos[1].frecuencia_preventivo).toBe(3);
  await salir(page);

  // La unidad ve su calendario, sin botones de Coordinación.
  await entrar(page, 'unidad.a@test');
  await page.getByRole('button', { name: 'Mantenimiento' }).click();
  await expect(page.getByRole('button', { name: 'Frecuencias por clave CNIS' })).toHaveCount(0);
  await page.locator('#m-estado').selectOption('');
  await expect(page.locator('#tabla-preventivos tbody tr')).toHaveCount(3);
  await expect(page.locator('#tabla-preventivos')).not.toContainText('EM-000004');
});
