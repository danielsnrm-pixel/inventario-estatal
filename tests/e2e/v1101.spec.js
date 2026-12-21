const { test, expect } = require('@playwright/test');
const { instalarMock, entrar } = require('./mock');

// v1.10.1: nada se corta a la derecha en las ventanas ni ensancha la página, en computadora y en teléfono.
const LARGO = 'Servicios Integrales de Ingeniería Biomédica y Mantenimiento Hospitalario del Centro de México';
const cabe = (loc) => loc.evaluate(e => e.scrollWidth - e.clientWidth);
const pagina = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const pestana = (page, n) => page.locator('#pestanas').getByRole('button', { name: n, exact: true }).click();

async function preparar(page) {
  const s = await instalarMock(page);
  s.contratos.push({ id: 1, numero: 'IMB-SLP-2026-014', tipo: 'mantenimiento', proveedor: LARGO, objeto: 'Mantenimiento', vigencia_inicio: '2026-01-01', vigencia_fin: null });
  s.equipoContratos.push({ equipo_id: 2, contrato_id: 1, desde: '2026-01-01', hasta: null });
  s.proyectos.push({ id: 1, folio: 'PS-0001', nombre: 'Sustitución de monitores ' + LARGO, ejercicio: 2027, estado: 'en_gestion', creado_en: '2026-12-01T12:00:00Z' });
  s.proyectoEquipos.push({ equipo_id: 2, proyecto_id: 1, agregado_en: '2026-12-01T12:00:00Z' });
  s.equipos.find(e => e.id === 1).nombre_original = 'VENTILADOR VOLUMÉTRICO ADULTO PEDIÁTRICO NEONATAL DE TRANSPORTE';
  return s;
}

for (const [nombre, viewport] of [['computadora', { width: 1366, height: 768 }], ['teléfono', { width: 390, height: 844 }]]) {
  test.describe(nombre, () => {
    test.use({ viewport });

    test(`v1.10.1: las ventanas no cortan los campos (${nombre})`, async ({ page }) => {
      await preparar(page);
      await entrar(page, 'coord@test');
      const d = page.locator('dialog[open]');
      const revisar = async () => { await expect(d).toBeVisible(); expect(await cabe(d)).toBeLessThanOrEqual(0); await page.keyboard.press('Escape'); await expect(d).toHaveCount(0); };

      await page.locator('#tabla tr', { hasText: 'EM-000001' }).getByRole('button', { name: 'Expediente' }).click();
      await page.getByRole('button', { name: 'Contrato y propiedad' }).click();
      await revisar();
      await page.locator('#sub-expediente').getByRole('button', { name: 'Contratos' }).click();
      await page.getByRole('button', { name: 'Ver y editar' }).click();
      await revisar();
      await pestana(page, 'Proyectos');
      await page.getByRole('button', { name: 'Ver y editar' }).click();
      await revisar();
      await pestana(page, 'Herramientas');
      await page.getByRole('button', { name: 'Reportes de falla' }).click();
      await page.getByRole('button', { name: 'Reportar falla' }).click();
      await revisar();
    });

    test(`v1.10.1: ninguna pestaña ensancha la página (${nombre})`, async ({ page }) => {
      await preparar(page);
      await entrar(page, 'coord@test');
      for (const t of await page.locator('#pestanas button:visible').allInnerTexts()) {
        await pestana(page, t);
        await page.waitForTimeout(150);
        expect(await pagina(page), t).toBeLessThanOrEqual(0);
      }
      // Expediente con historial y contratos.
      await pestana(page, 'Expediente');
      await page.getByPlaceholder('Folio, serie, inventario, marca o nombre').fill('EM-000002');
      await page.getByRole('button', { name: 'Buscar' }).click();
      await expect(page.locator('.ficha')).toContainText('IMB-SLP-2026-014');
      expect(await pagina(page)).toBeLessThanOrEqual(0);
    });
  });
}

// Se usa una zona horaria donde ahora mismo la fecha local es distinta de la universal (como en San Luis Potosí después de las 6 pm).
const ZONA = new Date().getUTCHours() < 11 ? 'Etc/GMT+12' : 'Pacific/Kiritimati';
test.describe('fecha local', () => {
  test.use({ timezoneId: ZONA });

  test('v1.10.1: las fechas son las del lugar, no las de la hora universal', async ({ page }) => {
    const ahora = new Date(), HOY = ahora.toLocaleDateString('en-CA', { timeZone: ZONA });
    expect(HOY).not.toBe(ahora.toISOString().slice(0, 10));
    const s = await instalarMock(page);
    s.solicitudes.push({ id: 90, equipo_id: 1, clues: 'SLTEST000001', campo: 'serie', valor_actual: 'A', valor_nuevo: 'B', motivo: 'x', estado: 'pendiente', solicitada_en: ahora.toISOString() });
    await entrar(page, 'coord@test');
    await pestana(page, 'Solicitudes');
    await expect(page.locator('#tabla-sol tbody tr')).toContainText(HOY);
    await pestana(page, 'Herramientas');
    await page.getByRole('button', { name: 'Validación de inventarios' }).click();
    await page.getByRole('button', { name: 'Nueva visita' }).click();
    await expect(page.locator('dialog').getByLabel('Fecha de la visita')).toHaveValue(HOY);
  });
});

test('v1.10.1: el aviso ya desvanecido no tapa los botones de abajo', async ({ page }) => {
  await instalarMock(page);
  await entrar(page, 'coord@test');
  expect(await page.locator('#aviso').evaluate(e => getComputedStyle(e).pointerEvents)).toBe('none');
});

test('v1.10.1: al imprimir, un título no se queda solo al final de la hoja', async ({ page }) => {
  await instalarMock(page);
  await page.goto('/');
  await page.emulateMedia({ media: 'print' });
  const corte = await page.evaluate(() => {
    document.body.insertAdjacentHTML('beforeend', '<div id="impresion"><h3>Título</h3></div>');
    return getComputedStyle(document.querySelector('#impresion h3')).breakAfter;
  });
  expect(corte).toBe('avoid');
});

test('v1.10.1: al importar, el formulario se limpia antes de mostrar el resultado y no acepta doble clic', async ({ page }) => {
  const s = await instalarMock(page);
  await entrar(page, 'admin@test');
  await pestana(page, 'Administración');
  const f = page.locator('#form-imp'), boton = f.getByRole('button', { name: 'Registrar unidad e importar' });
  await expect(page.locator('#lista-clues option')).not.toHaveCount(0);
  // Los catálogos tardan en volver a cargarse; mientras, se captura la siguiente unidad.
  let lento = false, registros = 0;
  await page.route(/\/rest\/v1\/(unidades|cat_areas|areas|oficinas)/, async (r) => { if (lento) await new Promise(ok => setTimeout(ok, 800)); await r.fallback(); });
  await page.route(/\/rpc\/(registrar_unidad|importar)/, async (r) => { registros++; await new Promise(ok => setTimeout(ok, 300)); await r.fallback(); });
  await f.getByLabel('CLUES').fill('SLNUEVA00001');
  await f.getByLabel('Nombre de la unidad').fill('Centro de Salud Nuevo');
  await f.getByLabel('Centro de salud u hospital').selectOption('centro_salud');
  await f.getByLabel('Oficina regional').selectOption({ label: 'Centro' });
  lento = true;
  await boton.evaluate(b => { b.click(); b.click(); });
  await expect(page.locator('#resultado-imp')).toContainText('SLNUEVA00001 registrada');
  expect(registros).toBe(1);
  await f.getByLabel('Nombre de la unidad').fill('Siguiente unidad');
  await page.waitForTimeout(1800);
  await expect(f.getByLabel('Nombre de la unidad')).toHaveValue('Siguiente unidad');
  await expect(boton).toBeEnabled();
});
