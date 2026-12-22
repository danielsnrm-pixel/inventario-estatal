const { test, expect } = require('@playwright/test');
const { instalarMock, entrar, salir, tokenDeEnlace } = require('./mock');

// v1.12.1: quien llega por un enlace de correo siempre termina definiendo su contraseña, aunque se interrumpa.
const enlace = (id, tipo) => `/#access_token=${tokenDeEnlace(id)}&refresh_token=r&expires_in=3600&expires_at=${Math.floor(Date.now() / 1000) + 3600}&token_type=bearer&type=${tipo}`;
const CLAVE = 'Una-clave-segura-26';
const idDe = (s, correo) => s.usuarios[correo].id;
const activar2FA = async (page) => {
  await page.getByLabel('Código').fill('123456');
  await page.getByRole('button', { name: 'Activar' }).click();
};
const guardar = async (page) => {
  await page.getByLabel('Contraseña nueva').fill(CLAVE);
  await page.getByLabel('Repetir contraseña').fill(CLAVE);
  await page.getByRole('button', { name: 'Guardar contraseña' }).click();
};
const titulo = (page, name) => page.getByRole('heading', { name });
const tabla = (page) => page.locator('#tabla tbody tr').first();

test('v1.12.1: Coordinación invitada recarga antes de verificar y aun así define su contraseña', async ({ page }) => {
  const s = await instalarMock(page);
  const id = idDe(s, 'coord.nueva@test');
  await page.goto(enlace(id, 'invite'));
  await expect(titulo(page, 'Active la verificación en dos pasos')).toBeVisible();
  await expect(page.locator('#form-paso')).toContainText('Paso 1 de 2');
  await expect(page.locator('#form-paso')).toContainText('El paso 2 es definir su contraseña');
  await page.reload();
  await expect(page.locator('#form-paso')).toContainText('Paso 1 de 2');
  await activar2FA(page);
  await expect(titulo(page, /defina su contraseña/i)).toBeVisible();
  await expect(page.locator('#form-paso')).toContainText('Paso 2 de 2');
  // También si se interrumpe entre los dos pasos.
  await page.reload();
  await expect(titulo(page, /defina su contraseña/i)).toBeVisible();
  await expect(page.locator('#app')).toBeHidden();
  await guardar(page);
  await expect(tabla(page)).toBeVisible();
  expect(s.contrasenas[id]).toBe(CLAVE);
  // Ya definida, no se vuelve a pedir en esta sesión.
  await page.reload();
  await expect(tabla(page)).toBeVisible();
});

test('v1.12.1: la pestaña se cierra y otra del mismo navegador sigue pidiendo la contraseña', async ({ page, context }) => {
  const s = await instalarMock(page);
  await page.goto(enlace('u-a', 'invite'));
  await expect(titulo(page, 'Bienvenido: defina su contraseña')).toBeVisible();
  await expect(page.locator('#form-paso')).not.toContainText('de 2'); // la unidad solo tiene un paso
  const otra = await context.newPage();
  await instalarMock(otra, s);
  await page.close();
  await otra.goto('/');
  await expect(titulo(otra, 'Defina su contraseña')).toBeVisible();
  await guardar(otra);
  await expect(tabla(otra)).toBeVisible();
  expect(s.contrasenas['u-a']).toBe(CLAVE);
});

test('v1.12.1: la recuperación interrumpida también termina en la contraseña, y una segunda vuelve a pedirla', async ({ page }) => {
  const s = await instalarMock(page);
  const id = idDe(s, 'coord@test');
  s.usuarios['coord@test'].metadatos = { contrasena_sesion: 'sesion-de-una-recuperacion-anterior' };
  await page.goto(enlace(id, 'recovery'));
  await expect(titulo(page, 'Verificación en dos pasos')).toBeVisible();
  await expect(page.locator('#form-paso')).toContainText('Paso 1 de 2');
  await page.reload();
  await page.getByLabel('Código').fill('123456');
  await page.getByRole('button', { name: 'Verificar' }).click();
  await expect(page.locator('#form-paso')).toContainText('Paso 2 de 2');
  await guardar(page);
  await expect(tabla(page)).toBeVisible();
  expect(s.contrasenas[id]).toBe(CLAVE);
});

test('v1.12.1: lo pendiente de una cuenta no se le pide a otra en el mismo navegador', async ({ page }) => {
  const s = await instalarMock(page);
  await page.goto(enlace(idDe(s, 'coord.nueva@test'), 'invite'));
  await page.locator('#form-paso').getByRole('button', { name: 'Salir' }).click();
  await expect(page.locator('#login-error')).toContainText('Aún no define su contraseña');
  await expect(page.locator('#login-error')).toContainText('¿Olvidó su contraseña?');
  await entrar(page, 'unidad.a@test');
  await salir(page);
  await entrar(page, 'coord@test'); // entra con su contraseña y código: no se le pide otra
  expect(s.contrasenas).toBeUndefined();
});
