const { test, expect } = require('@playwright/test');
const { instalarMock, entrar } = require('./mock');
const { llamarRatificacion } = require('./mock-ratificacion');

const pestana = (page, n = 'Ratificación') => page.locator('#pestanas').getByRole('button', { name: n, exact: true }).click();
const aviso = (page, t) => expect(page.locator('#aviso')).toContainText(t);
const areaFila = (page, t) => page.locator('#tabla-areas tr', { hasText: t });
const COORD = { nivel: 'coordinacion', nombre: 'Coordinación' };
const abrirEnBase = (s, clues = ['SLTEST000001'], fecha = '2099-01-31') => llamarRatificacion(s, COORD, 'abrir_ratificacion', { p_clues: clues, p_periodo: '2027', p_fecha_limite: fecha });
// La impresión se captura: se guarda el HTML de la hoja en lugar de abrir el diálogo.
const capturarImpresion = (page) => page.addInitScript(() => { window.print = () => { window.__hoja = document.getElementById('impresion').innerText; window.dispatchEvent(new Event('afterprint')); }; });
async function ratificarArea(page, nombre) {
  await areaFila(page, nombre).getByRole('button', { name: 'Revisar' }).click();
  await page.getByRole('button', { name: 'Ratificar área' }).click();
  await page.locator('dialog').getByLabel('Revisé la lista completa').check();
  await page.locator('dialog').getByRole('button', { name: 'Ratificar área' }).click();
  await expect(areaFila(page, nombre)).toContainText('Ratificada');
}

test('ratificación: la unidad revisa por área, corrige diferencias y emite la constancia', async ({ page }) => {
  await capturarImpresion(page);
  const s = await instalarMock(page);
  s.equipos[2].estado = 'por_verificar';
  s.equipos.push({ id: 9, folio: 'EM-000009', clues: 'SLTEST000001', area_id: null, nombre_original: 'BÁSCULA', cnis_clave: null, serie: 'A-BAS-1', estado: 'funcional', estado_registro: 'activo' });
  s.prestamos.push({ id: 1, equipo_id: 1, clues_origen: 'SLTEST000001', clues_destino: 'SLTEST000002', prestado_en: '2026-12-01', devuelto_en: null });
  abrirEnBase(s);
  await entrar(page, 'unidad.a@test');
  await expect(page.locator('#aviso-ratificacion')).toContainText('Lleva 0 de 4 equipos');
  await page.getByRole('button', { name: 'Ir a Ratificación' }).click();
  await expect(page.locator('#tabla-areas tbody tr')).toHaveCount(3);
  await expect(page.locator('#tabla-areas tbody tr').last()).toContainText('Sin área asignada');
  await expect(page.getByRole('button', { name: 'Ratificar inventario completo' })).toBeDisabled();

  // Urgencias: un equipo por verificar detiene el área; el otro no está.
  await areaFila(page, 'Urgencias').getByRole('button', { name: 'Revisar' }).click();
  await expect(page.getByRole('button', { name: 'Ratificar área' })).toBeDisabled();
  await page.locator('#tabla-rat tr', { hasText: 'EM-000003' }).getByLabel('Estado').selectOption('funcional');
  await expect(page.getByRole('button', { name: 'Ratificar área' })).toBeEnabled();
  const monitor = page.locator('#tabla-rat tr', { hasText: 'EM-000002' });
  await monitor.getByRole('button', { name: 'No está' }).click();
  await page.locator('dialog').getByLabel('Nota').fill('Se lo llevó el proveedor');
  await page.locator('dialog').getByRole('button', { name: 'Marcar como no localizado' }).click();
  await expect(monitor).toContainText('No localizado');
  await monitor.getByRole('button', { name: 'Deshacer' }).click();
  await expect(monitor.getByRole('button', { name: 'No está' })).toBeVisible();
  await monitor.getByRole('button', { name: 'No está' }).click();
  await page.locator('dialog').getByRole('button', { name: 'Marcar como no localizado' }).click();
  // Solicitar cambio usa el flujo que ya existe.
  const desf = page.locator('#tabla-rat tr', { hasText: 'EM-000003' });
  await desf.getByRole('button', { name: 'Solicitar cambio' }).click();
  await page.locator('dialog').getByLabel('Valor correcto').fill('A-DES-9');
  await page.locator('dialog').getByLabel('Motivo').fill('Placa');
  await page.locator('dialog').getByRole('button', { name: 'Enviar solicitud' }).click();
  await expect(desf).toContainText('Cambio solicitado');
  expect(s.solicitudes).toHaveLength(1);
  // Falta un equipo: sin permiso de altas lo verá la Coordinación.
  await page.getByRole('button', { name: 'Falta un equipo en la lista' }).click();
  await page.locator('dialog').getByLabel('Nombre del equipo').fill('Aspirador');
  await page.locator('dialog').getByLabel('Número de serie').fill('ASP-1');
  await page.locator('dialog').getByRole('button', { name: 'Reportar' }).click();
  await aviso(page, 'lo verá la Coordinación');
  await page.getByRole('button', { name: 'Imprimir lista para el recorrido' }).click();
  expect(await page.evaluate(() => window.__hoja)).toContain('EM-000003');
  await page.getByRole('button', { name: '← Áreas' }).click();
  await ratificarArea(page, 'Urgencias');

  // El equipo sin área se manda a Terapia; el prestado cuenta como localizado.
  await areaFila(page, 'Sin área asignada').getByRole('button', { name: 'Revisar' }).click();
  await page.locator('#tabla-rat').getByLabel('Área').selectOption({ label: 'Terapia intensiva' });
  await expect(page.locator('#tabla-areas tbody tr')).toHaveCount(2);
  await areaFila(page, 'Terapia intensiva').getByRole('button', { name: 'Revisar' }).click();
  await expect(page.locator('#tabla-rat')).toContainText('Prestado a Centro de Salud Prueba B');
  await page.getByRole('button', { name: '← Áreas' }).click();
  await ratificarArea(page, 'Terapia intensiva');

  await page.getByRole('button', { name: 'Ratificar inventario completo' }).click();
  await page.locator('dialog').getByLabel('Director').fill('Dra. Ruiz');
  await page.locator('dialog').getByLabel('La unidad revisó').check();
  await page.locator('dialog').getByRole('button', { name: 'Ratificar inventario' }).click();
  await expect(page.locator('#vista-ratificacion')).toContainText('Ratificada');
  await page.getByRole('button', { name: 'Imprimir constancia' }).click();
  await expect.poll(() => page.evaluate(() => window.__hoja)).toContain('ratifica los 4 equipos registrados: 3 confirmados');
  const hoja = await page.evaluate(() => window.__hoja);
  for (const t of ['Dra. Ruiz', 'EM-000002', 'Aspirador', 'Prestado a Centro de Salud Prueba B', 'RI-']) expect(hoja).toContain(t);
  const [archivo] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Excel de la constancia' }).click()]);
  expect(archivo.suggestedFilename()).toMatch(/^ratificacion_RI-.*SLTEST000001\.xlsx$/);
});

test('ratificación: un área ratificada queda de solo lectura y se puede reabrir', async ({ page }) => {
  const s = await instalarMock(page); abrirEnBase(s);
  await entrar(page, 'unidad.a@test'); await pestana(page);
  await ratificarArea(page, 'Urgencias');
  await areaFila(page, 'Urgencias').getByRole('button', { name: 'Ver' }).click();
  await expect(page.locator('#tabla-rat select')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'No está' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Reabrir área' }).click();
  await expect(page.getByRole('button', { name: 'Ratificar área' })).toBeEnabled();
});

test('ratificación: si entra otro equipo mientras se revisa, se pide revisarlo', async ({ page }) => {
  const s = await instalarMock(page); abrirEnBase(s);
  await entrar(page, 'unidad.a@test'); await pestana(page);
  await areaFila(page, 'Urgencias').getByRole('button', { name: 'Revisar' }).click();
  await expect(page.locator('#tabla-rat')).toContainText('EM-000002');
  s.equipos.push({ id: 8, folio: 'EM-000008', clues: 'SLTEST000001', area_id: 1, nombre_original: 'NUEVO', serie: 'N-1', estado: 'funcional', estado_registro: 'activo' });
  await page.getByRole('button', { name: 'Ratificar área' }).click();
  await page.locator('dialog').getByLabel('Revisé la lista completa').check();
  await page.locator('dialog').getByRole('button', { name: 'Ratificar área' }).click();
  await aviso(page, 'La lista del área cambió');
  await expect(page.locator('#tabla-rat')).toContainText('EM-000008');
});

test('ratificación: la Coordinación abre, ve quién falta y resuelve', async ({ page }) => {
  const s = await instalarMock(page);
  await entrar(page, 'coord@test'); await pestana(page);
  await expect(page.locator('#tabla-ratificaciones tbody tr')).toHaveCount(2);
  await expect(page.locator('#tabla-ratificaciones tr', { hasText: 'Hospital de Prueba C' })).toContainText('Sin usuario');
  await page.getByRole('button', { name: 'Abrir ratificación' }).click();
  await page.locator('dialog').getByLabel('Fecha límite').fill('2099-01-31');
  await page.locator('dialog').getByLabel('Todas las que aún no ratifican').check();
  await page.locator('dialog').getByRole('button', { name: 'Abrir', exact: true }).click();
  await aviso(page, 'Ratificación abierta en 2 unidad(es)');
  const fila = page.locator('#tabla-ratificaciones tr', { hasText: 'Hospital de Prueba A' });
  await expect(fila).toContainText('Sin empezar');

  // La unidad termina (por la base falsa) con un no localizado y un faltante.
  const u = s.usuarios['unidad.a@test'], id = s.rat.lista[0].id, u2 = (fn, a) => llamarRatificacion(s, u, fn, { p_id: id, ...a });
  u2('marcar_no_localizado', { p_equipo_id: 2, p_no_localizado: true, p_nota: 'No aparece' });
  u2('reportar_faltante', { p_datos: { nombre: 'Aspirador', serie: 'ASP-1', area_id: '1', estado: 'funcional' } });
  u2('ratificar_area', { p_area_id: 1, p_equipos: [2, 3] }); u2('ratificar_area', { p_area_id: 2, p_equipos: [1] });
  u2('ratificar_inventario', { p_director: 'Dra. Ruiz' });
  await pestana(page);
  await expect(fila).toContainText('Ratificada'); await expect(fila).toContainText('100%');
  await fila.getByRole('button', { name: 'Ver' }).click();
  await page.locator('#detalle-nl').getByRole('button', { name: 'Resolver' }).click();
  await page.locator('dialog').getByLabel('Resolución').selectOption('eliminado');
  await page.locator('dialog').getByLabel('Motivo').fill('Acta 12');
  await page.locator('dialog').getByRole('button', { name: 'Guardar' }).click();
  await expect(page.locator('#detalle-nl')).toContainText('Eliminado del inventario');
  expect(s.equipos[1].estado_registro).toBe('baja');
  await page.locator('#detalle-faltantes').getByRole('button', { name: 'Dar de alta' }).click();
  await page.locator('dialog').getByRole('button', { name: 'Dar de alta' }).click();
  await expect(page.locator('#detalle-faltantes')).toContainText('Alta EM-');
  await page.getByRole('button', { name: 'Reabrir', exact: true }).click();
  await page.locator('dialog').getByLabel('Fecha límite').fill('2099-02-28');
  await page.locator('dialog').getByLabel('Motivo').fill('Corregir');
  await page.locator('dialog').getByRole('button', { name: 'Reabrir' }).click();
  await expect(page.locator('#vista-ratificacion')).toContainText('Constancias anteriores');
  await expect(page.locator('#vista-ratificacion')).toContainText('Sustituida');
});

test('ratificación: la región solo consulta sus unidades y lo vencido se distingue', async ({ page }) => {
  const s = await instalarMock(page); abrirEnBase(s, ['SLTEST000001', 'SLTEST000003'], '2020-01-31');
  await entrar(page, 'regional.centro@test'); await pestana(page);
  await expect(page.locator('#tabla-ratificaciones tbody tr')).toHaveCount(1);
  await expect(page.locator('#tabla-ratificaciones')).toContainText('Vencida');
  await expect(page.getByRole('button', { name: 'Abrir ratificación' })).toHaveCount(0);
  await page.locator('#tabla-ratificaciones').getByRole('button', { name: 'Ver' }).click();
  await expect(page.locator('#detalle-areas')).toContainText('Urgencias');
  for (const n of ['Cancelar ratificación', 'Cambiar fecha límite', 'Resolver']) await expect(page.getByRole('button', { name: n })).toHaveCount(0);
});

test('ratificación: sin ratificación abierta no hay aviso y la pestaña lo explica', async ({ page }) => {
  await instalarMock(page);
  await entrar(page, 'unidad.a@test');
  await expect(page.locator('#aviso-ratificacion')).toBeEmpty();
  await pestana(page);
  await expect(page.locator('#vista-ratificacion')).toContainText('No hay una ratificación abierta');
});

test('ratificación: cabe en el teléfono', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  const s = await instalarMock(page); abrirEnBase(s);
  await entrar(page, 'unidad.a@test'); await pestana(page);
  const sobra = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(await sobra()).toBeLessThanOrEqual(0);
  await areaFila(page, 'Urgencias').getByRole('button', { name: 'Revisar' }).click();
  await expect(page.locator('#tabla-rat')).toContainText('EM-000002');
  expect(await sobra()).toBeLessThanOrEqual(0);
});
