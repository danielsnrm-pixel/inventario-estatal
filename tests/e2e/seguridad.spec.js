const { test, expect } = require('@playwright/test');
const { instalarMock, entrar, salir, tokenDeEnlace } = require('./mock');

test('Coordinación sin 2FA debe activarla antes de entrar', async ({ page }) => {
  const s = await instalarMock(page);
  await page.goto('/');
  await page.getByLabel('Correo').fill('coord.nueva@test');
  await page.getByLabel('Contraseña').fill('x');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('heading', { name: 'Active la verificación en dos pasos' })).toBeVisible();
  await expect(page.locator('code.secreto')).toHaveText('JBSWY3DPEHPK3PXP');
  await page.getByLabel('Código').fill('000000');
  await page.getByRole('button', { name: 'Activar' }).click();
  await expect(page.locator('#paso-error')).toHaveText('Código incorrecto o vencido');
  await page.getByLabel('Código').fill('123456');
  await page.getByRole('button', { name: 'Activar' }).click();
  await expect(page.locator('#tabla tbody tr').first()).toBeVisible();
  expect(s.usuarios['coord.nueva@test'].factor).toBe('verified');
});

test('con 2FA registrada se pide el código al entrar', async ({ page }) => {
  await instalarMock(page);
  await page.goto('/');
  await page.getByLabel('Correo').fill('admin@test');
  await page.getByLabel('Contraseña').fill('x');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('heading', { name: 'Verificación en dos pasos' })).toBeVisible();
  await expect(page.locator('#app')).toBeHidden();
  await page.getByRole('button', { name: 'Salir' }).click();
  await expect(page.locator('#form-login')).toBeVisible();
});

test('la unidad entra sin 2FA y puede pedir recuperar su contraseña', async ({ page }) => {
  const s = await instalarMock(page);
  await page.goto('/');
  await page.getByRole('button', { name: '¿Olvidó su contraseña?' }).click();
  await page.locator('#form-paso').getByLabel('Correo').fill('unidad.a@test');
  await page.getByRole('button', { name: 'Enviar enlace' }).click();
  await expect(page.locator('#login-error')).toContainText('recibirá un enlace');
  expect(s.recuperaciones).toEqual(['unidad.a@test']);
  await entrar(page, 'unidad.a@test');
});

test('al llegar desde la invitación define su contraseña', async ({ page }) => {
  const s = await instalarMock(page);
  await page.goto(`/#access_token=${tokenDeEnlace('u-a')}&refresh_token=r&expires_in=3600&expires_at=${Math.floor(Date.now() / 1000) + 3600}&token_type=bearer&type=invite`);
  await expect(page.getByRole('heading', { name: 'Bienvenido: defina su contraseña' })).toBeVisible();
  await page.getByLabel('Contraseña nueva').fill('corta');
  await page.getByLabel('Repetir contraseña').fill('corta');
  await page.getByRole('button', { name: 'Guardar contraseña' }).click();
  await expect(page.locator('#paso-error')).toContainText('al menos 12');
  await page.getByLabel('Contraseña nueva').fill('solominusculas-larga');
  await page.getByLabel('Repetir contraseña').fill('solominusculas-larga');
  await page.getByRole('button', { name: 'Guardar contraseña' }).click();
  await expect(page.locator('#paso-error')).toContainText('mayúsculas, minúsculas y números');
  await page.getByLabel('Contraseña nueva').fill('Una-clave-segura-26');
  await page.getByLabel('Repetir contraseña').fill('Una-clave-segura-26');
  await page.getByRole('button', { name: 'Guardar contraseña' }).click();
  await expect(page.locator('#tabla tbody tr').first()).toBeVisible();
  expect(s.contrasenas['u-a']).toBe('Una-clave-segura-26');
});

test('el administrador invita, desactiva y reinicia la 2FA de usuarios', async ({ page }) => {
  const s = await instalarMock(page);
  await entrar(page, 'admin@test');
  await page.getByRole('button', { name: 'Administración' }).click();
  await page.getByRole('button', { name: 'Invitar usuario' }).click();
  const d = page.locator('dialog');
  await d.getByLabel('Nombre completo').fill('Rosa Díaz');
  await d.getByLabel('Correo').fill('rosa@test.mx');
  await d.locator('select[name="clues"]').selectOption({ label: 'Centro de Salud Prueba B' });
  await expect(d.locator('select[name="oficina_id"]')).toBeHidden();
  await d.getByRole('button', { name: 'Enviar invitación' }).click();
  await expect(page.locator('#aviso')).toHaveText('Invitación enviada a rosa@test.mx');
  await expect(page.locator('#tabla-usuarios')).toContainText('Rosa Díaz');
  expect(s.llamadasFuncion[0]).toMatchObject({ accion: 'invitar', nivel: 'unidad', clues: 'SLTEST000002', oficina_id: null });

  const fila = page.locator('#tabla-usuarios tr', { hasText: 'Usuario Unidad A' });
  await fila.getByRole('button', { name: 'Desactivar' }).click();
  await page.locator('dialog').getByRole('button', { name: 'Desactivar' }).click();
  await expect(page.locator('#tabla-usuarios')).not.toContainText('Usuario Unidad A');
  expect(s.usuarios['unidad.a@test'].activo).toBe(false);

  const coord = page.locator('#tabla-usuarios tr', { hasText: 'coord@test' });
  await coord.getByRole('button', { name: 'Reiniciar 2FA' }).click();
  await page.locator('dialog').getByRole('button', { name: 'Reiniciar' }).click();
  await expect(page.locator('#aviso')).toHaveText('Verificación reiniciada');
  expect(s.usuarios['coord@test'].factor).toBe(null);
  // Nadie se gestiona a sí mismo.
  await expect(page.locator('#tabla-usuarios tr', { hasText: 'admin@test' }).getByRole('button')).toHaveCount(0);
});

test('Coordinación no ve ni puede crear la cuenta de administrador', async ({ page }) => {
  await instalarMock(page);
  await entrar(page, 'coord@test');
  await page.getByRole('button', { name: 'Administración' }).click();
  await expect(page.locator('#tabla-usuarios')).toContainText('Usuario Unidad A');
  await expect(page.locator('#tabla-usuarios')).not.toContainText('admin@test');
  await expect(page.locator('#tabla-usuarios')).not.toContainText('Administrador');
  await expect(page.locator('#u-nivel option')).toHaveText(['Todos', 'Unidad', 'Oficina regional', 'Coordinación']);
  await page.getByRole('button', { name: 'Invitar usuario' }).click();
  await expect(page.locator('dialog').getByLabel('Nivel').locator('option')).toHaveText(['Unidad', 'Oficina regional', 'Coordinación']);
  await expect(page.locator('dialog')).not.toContainText(/administrador/i);
});

test('la regional solo consulta los usuarios de sus unidades', async ({ page }) => {
  await instalarMock(page);
  await entrar(page, 'regional.centro@test');
  await page.getByRole('button', { name: 'Unidades' }).click();
  const t = page.locator('#tabla-usuarios');
  await expect(t).toContainText('Usuario Unidad A');
  await expect(t).toContainText('Usuario Unidad B');
  await expect(t).not.toContainText('Coordinación');
  await expect(t.getByRole('button')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Invitar usuario' })).toHaveCount(0);
});

test('la sesión se cierra sola tras 30 minutos sin actividad', async ({ page }) => {
  await page.clock.install();
  await instalarMock(page);
  await entrar(page, 'unidad.a@test');
  await page.clock.fastForward('29:00');
  await expect(page.locator('#app')).toBeVisible();
  await page.clock.fastForward('02:00');
  await expect(page.locator('#form-login')).toBeVisible();
  await expect(page.locator('#login-error')).toHaveText('Su sesión se cerró por inactividad. Vuelva a entrar.');
});

test('la política de contenido bloquea código inyectado en la página', async ({ page }) => {
  await instalarMock(page);
  await entrar(page, 'unidad.a@test');
  const ejecutado = await page.evaluate(() => new Promise((ok) => {
    window.__inyectado = false;
    const img = document.createElement('img');
    img.setAttribute('src', 'x:'); img.setAttribute('onerror', 'window.__inyectado = true');
    document.body.append(img);
    setTimeout(() => ok(window.__inyectado), 300);
  }));
  expect(ejecutado).toBe(false);
});

test('sin configuración de Supabase la app lo avisa en lugar de fallar', async ({ page }) => {
  await page.route('https://cdn.sheetjs.com/**', (r) => r.fulfill({ body: '', contentType: 'application/javascript' }));
  await page.goto('/');
  await expect(page.locator('#login-error')).toContainText('aún no está conectada');
});

test('la app no se muestra dentro de otra página', async ({ page }) => {
  await instalarMock(page);
  await page.goto('/');
  await page.setContent('<iframe src="http://127.0.0.1:4173/" width="600" height="400"></iframe>');
  const marco = page.frameLocator('iframe');
  await expect(marco.locator('body')).toContainText('Abra la app directamente');
});

test('la versión de la plataforma se ve en el inicio de sesión y en el encabezado', async ({ page }) => {
  const { version } = require('../../package.json');
  await instalarMock(page);
  await page.goto('/');
  await expect(page.locator('#login [data-version]')).toHaveText(`v${version}`);
  await entrar(page, 'unidad.a@test');
  await expect(page.locator('header [data-version]')).toHaveText(`v${version}`);
  // version.js y package.json deben decir lo mismo.
  const js = require('fs').readFileSync(require('path').join(__dirname, '../../app/js/version.js'), 'utf8');
  expect(js).toContain(`'${version}'`);
});
