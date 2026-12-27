const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const { instalarMock, entrar } = require('./mock');

const JS = path.join(__dirname, '..', '..', 'app', 'js');
const globo = (page) => page.locator('#ayuda-globo');
const ir = (page, t) => page.locator('#pestanas').getByRole('button', { name: t, exact: true }).click();

test('ayuda: al dejar el mouse sobre una opción sale su mensaje, y se quita al moverlo', async ({ page }) => {
  await instalarMock(page); await entrar(page, 'unidad.a@test');
  await expect(globo(page)).toBeHidden();
  await page.locator('#pestanas').getByRole('button', { name: 'Necesidades' }).hover();
  await expect(globo(page)).toHaveText(/Peticiones de equipo/);
  await page.locator('#conteo').hover();
  await expect(globo(page)).toBeHidden();
  // Pasar de largo no lo muestra.
  await page.locator('#descargar').hover(); await page.waitForTimeout(200); await page.locator('#conteo').hover();
  await page.waitForTimeout(700);
  await expect(globo(page)).toBeHidden();
});

test('ayuda: con teclado sale al llegar con Tab, y Esc quita el mensaje sin cerrar la ventana', async ({ page }) => {
  await instalarMock(page); await entrar(page, 'unidad.a@test');
  const fila = page.locator('#tabla tbody tr').first();
  await fila.getByRole('button', { name: 'Más acciones' }).click();
  await fila.getByRole('button', { name: 'Prestar' }).click();
  const d = page.locator('dialog');
  await d.getByLabel('Motivo').click();
  await page.waitForTimeout(700);
  await page.keyboard.press('Shift+Tab');
  await expect(globo(page)).toHaveText(/aparecerá en el inventario de esa unidad/);
  await expect(d.locator('[name="destino"]')).toHaveAttribute('aria-describedby', 'ayuda-globo');
  await page.keyboard.press('Escape');
  await expect(globo(page)).toBeHidden(); await expect(d).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(d).toHaveCount(0);
});

test('ayuda: explica un botón desactivado', async ({ page }) => {
  await instalarMock(page); await entrar(page, 'unidad.a@test');
  await page.evaluate(() => { document.querySelector('#descargar').disabled = true; });
  await page.locator('#descargar').hover({ force: true });
  await expect(globo(page)).toHaveText(/Baja el inventario a Excel/);
});

test.describe('en teléfono', () => {
  test.use({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true });

  test('ayuda: con el botón Ayuda, un toque explica y no ejecuta nada', async ({ page }) => {
    const s = await instalarMock(page); await entrar(page, 'unidad.a@test');
    const antes = JSON.stringify(s.equipos);
    await page.locator('#ayuda').tap();
    await expect(page.locator('.ayuda-barra')).toContainText('Ayuda activada');
    const tocar = async (loc) => { await loc.scrollIntoViewIfNeeded(); await page.waitForTimeout(100); const b = await loc.boundingBox(); await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); };
    await tocar(page.locator('#descargar'));
    await expect(globo(page)).toHaveText(/Baja el inventario a Excel/);
    await expect(page.locator('dialog')).toHaveCount(0);
    await tocar(page.locator('#tabla select[data-campo="estado"]').first());
    await expect(globo(page)).toHaveText(/Funcional: trabaja/);
    await tocar(page.locator('#pestanas').getByRole('button', { name: 'Bajas' }));
    await expect(globo(page)).toHaveText(/sacar un equipo del inventario/);
    await expect(page.locator('#vista-inventario')).toBeVisible();
    // El menú Más se abre para poder preguntar por sus opciones.
    await page.locator('#tabla tbody tr').first().getByRole('button', { name: 'Más acciones' }).tap();
    await tocar(page.locator('#tabla tbody tr').first().getByText('Prestar', { exact: true }));
    await expect(globo(page)).toHaveText(/se va a otra unidad/);
    await expect(page.locator('dialog')).toHaveCount(0);
    const g = await globo(page).boundingBox();
    expect(g.x).toBeGreaterThanOrEqual(0); expect(g.x + g.width).toBeLessThanOrEqual(390);
    expect(JSON.stringify(s.equipos)).toBe(antes);
    await page.getByRole('button', { name: 'Terminar' }).tap();
    await expect(page.locator('.ayuda-barra')).toHaveCount(0);
    await page.locator('#descargar').tap();
    await expect(page.locator('dialog')).toBeVisible();
  });

  test('ayuda: las ventanas tienen su botón ? y la ayuda no borra lo capturado', async ({ page }) => {
    await instalarMock(page); await entrar(page, 'unidad.a@test');
    const fila = page.locator('#tabla tbody tr').first();
    await fila.getByRole('button', { name: 'Más acciones' }).tap();
    await fila.getByRole('button', { name: 'Solicitar cambio' }).tap();
    const d = page.locator('dialog');
    await d.getByLabel('Valor correcto').fill('ABC-1');
    await d.getByRole('button', { name: 'Ayuda de esta ventana' }).tap();
    const b = await d.getByLabel('Valor correcto').boundingBox();
    await page.touchscreen.tap(b.x + 20, b.y + 10);
    await expect(globo(page)).toHaveText(/placa del equipo/);
    const e = await d.getByText('Enviar solicitud').boundingBox();
    await page.touchscreen.tap(e.x + 20, e.y + 10);
    await expect(globo(page)).toHaveText(/no cambia hasta que la autoricen/);
    await expect(d).toBeVisible();
    await d.getByRole('button', { name: 'Terminar' }).tap();
    await expect(d.getByLabel('Valor correcto')).toHaveValue('ABC-1');
    await d.getByRole('button', { name: 'Cancelar' }).tap();
    await expect(d).toHaveCount(0);
  });
});

test('ayuda: con teclado también se explican columnas y Enter no ejecuta', async ({ page }) => {
  await instalarMock(page); await entrar(page, 'coord@test');
  await page.locator('#ayuda').focus(); await page.keyboard.press('Enter');
  await page.locator('#tabla th', { hasText: 'Costo' }).focus();
  await page.keyboard.press('Enter');
  await expect(globo(page)).toHaveText(/Costo registrado/);
  await page.locator('#descargar').focus(); await page.keyboard.press('Enter');
  await expect(globo(page)).toHaveText(/con costos/);
  await expect(page.locator('dialog')).toHaveCount(0);
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
  await expect(page.locator('.ayuda-barra')).toHaveCount(0);
  await expect(page.locator('#tabla th[tabindex]')).toHaveCount(0);
});

test('ayuda: cada nivel lee su propio texto', async ({ page }) => {
  await instalarMock(page); await entrar(page, 'regional.centro@test');
  await page.locator('#pestanas').getByRole('button', { name: 'Inventario' }).hover();
  await expect(globo(page)).toHaveText(/unidades de su región/);
  await ir(page, 'Herramientas');
  await page.locator('#sub-herramientas').getByRole('button', { name: 'Reportes de falla' }).click();
  await page.locator('#f-estado').hover();
  await expect(globo(page)).toHaveText(/atender la región/);
});

// Los textos se buscan por lo que dice la pantalla: si alguien renombra un botón, su ayuda se perdería sin avisar.
test('ayuda: cada texto corresponde a algo que existe en las pantallas', () => {
  const archivos = fs.readdirSync(JS).filter(f => f.endsWith('.js') && f !== 'ayuda_textos.js').map(f => fs.readFileSync(path.join(JS, f), 'utf8'));
  const codigo = [...archivos, fs.readFileSync(path.join(JS, '..', 'index.html'), 'utf8')].join('\n').replace(/\s+/g, ' ');
  const TEXTOS = new Function(fs.readFileSync(path.join(JS, 'ayuda_textos.js'), 'utf8').replace('export const TEXTOS =', 'return'))();
  // Los folios (EM-, PS-) y las sub-pestañas activas se arman al vuelo; aquí basta el inicio del título.
  const escapar = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const existe = (t, donde = codigo) => new RegExp(escapar(t.replace(/…$/, '').trim()).replace(/N(?![A-Za-zÀ-ÿ])/g, '(\\d+|N|\\$\\{[^}]*\\})')).test(donde);
  const faltan = [];
  for (const [grupo, textos] of Object.entries(TEXTOS)) {
    if (grupo.startsWith('ventana:') && grupo !== 'ventana:PS-' && !existe(grupo.slice(8))) faltan.push(grupo);
    if (grupo.includes('/') && !existe(grupo.split('/')[1])) faltan.push(grupo);
    // Lo de una ventana debe estar en el mismo archivo que la abre (o en el del dictamen, que trae solo el formulario, o el del buscador de equipo).
    const donde = grupo.startsWith('ventana:') && grupo !== 'ventana:PS-' ? archivos.filter(a => existe(grupo.slice(8), a) || /export (function formularioB|const BUSCADOR_EQUIPO)/.test(a)).join('\n').replace(/\s+/g, ' ') : codigo;
    for (const [clave, texto] of Object.entries(textos)) {
      if (!existe(clave, donde)) faltan.push(`${grupo} > ${clave}`);
      for (const t of typeof texto === 'string' ? [texto] : Object.values(texto)) expect(t.length, `${grupo} > ${clave} es muy largo`).toBeLessThanOrEqual(200);
    }
  }
  expect(faltan).toEqual([]);
});

test('ayuda: ningún texto común menciona funciones exclusivas del administrador', () => {
  expect(fs.readFileSync(path.join(JS, 'ayuda_textos.js'), 'utf8').replace(/^\s*\/\/.*$/gm, '')).not.toMatch(/bit[aá]cora|administrador/i);
});
