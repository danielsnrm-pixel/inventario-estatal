const { test, expect } = require('@playwright/test');
const { instalarMock, entrar, salir } = require('./mock');

const falla = (s) => {
  s.fallas.push({ id: 501, folio: 'RF-00001', equipo_id: 1, clues: 'SLTEST000001', descripcion: 'No cicla', fuera_servicio: true, riesgo: 'alto', estado: 'abierto',
    proveedor: null, departamento_id: null, reportado_por_nombre: 'Usuario Unidad A', reportado_en: new Date().toISOString(), resuelto_en: null });
  s.avisos.push({ id: 502, tipo: 'falla_riesgo_alto', clues: 'SLTEST000001', equipo_id: 1, referencia: 'RF-00001', titulo: 'Falla de riesgo alto: EM-000001', detalle: 'No cicla', creado_en: new Date().toISOString() });
};
const irAFallas = async (page) => {
  await page.getByRole('button', { name: 'Herramientas' }).click();
  await page.getByRole('button', { name: 'Reportes de falla' }).click();
};

test('departamentos: al turnar un reporte solo avisa a ese departamento, pero todos lo ven', async ({ page }) => {
  const s = await instalarMock(page);
  falla(s);
  s.usuarios['serv@test'] = { ...s.usuarios['coord@test'], id: 'u-s', nombre: 'Servicios', departamento_id: 3 };
  s.usuarios['proy@test'] = { ...s.usuarios['coord@test'], id: 'u-p', nombre: 'Proyectos', departamento_id: 2 };
  const d = page.locator('dialog');

  await entrar(page, 'proy@test');
  await expect(page.locator('#avisos-n')).toHaveText('1'); // sin turnar: avisa a todos
  await irAFallas(page);
  await expect(page.locator('#tabla-fallas')).toContainText('Sin turnar');
  await page.locator('#tabla-fallas').getByRole('button', { name: 'Seguimiento' }).click();
  await d.getByLabel('Departamento que lo atiende').selectOption({ label: 'Servicios Generales' });
  await d.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.locator('#tabla-fallas')).toContainText('Servicios Generales');
  await page.locator('#f-depto').selectOption({ label: 'Proyectos' });
  await expect(page.locator('#tabla-fallas')).toContainText('Sin reportes');
  await salir(page);

  await entrar(page, 'proy@test');
  await irAFallas(page);
  await expect(page.locator('#tabla-fallas')).toContainText('RF-00001');
  await expect(page.locator('#avisos-n')).toBeHidden();
  await salir(page);

  await entrar(page, 'serv@test');
  await expect(page.locator('#avisos-n')).toHaveText('2');
  await page.locator('#avisos').click();
  await expect(d).toContainText('Reporte turnado a Servicios Generales');
});

test('departamentos: Coordinación los administra y los asigna; la región y la unidad no los ven', async ({ page }) => {
  const s = await instalarMock(page);
  falla(s);
  const d = page.locator('dialog');
  await entrar(page, 'coord@test');
  await page.getByRole('button', { name: 'Administración' }).click();
  await page.locator('#tabla-usuarios tr', { hasText: 'Coordinación Nueva' }).getByRole('button', { name: 'Departamento' }).click();
  await d.getByLabel('Departamento').selectOption({ label: 'Supervisión' });
  await d.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.locator('#tabla-usuarios tr', { hasText: 'Coordinación Nueva' })).toContainText('Supervisión');

  await page.getByRole('button', { name: 'Agregar departamento' }).click();
  await d.getByLabel('Nombre').fill('Conservación');
  await d.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.locator('#tabla-departamentos')).toContainText('Conservación');

  await page.getByRole('button', { name: 'Invitar usuario' }).click();
  await d.getByLabel('Nombre completo').fill('Persona de Proyectos');
  await d.getByLabel('Correo').fill('nueva@test.mx');
  await d.getByLabel('Nivel').selectOption('coordinacion');
  await d.getByLabel('Departamento').selectOption({ label: 'Proyectos' });
  await d.getByRole('button', { name: 'Enviar invitación' }).click();
  await expect(page.locator('#tabla-usuarios tr', { hasText: 'Persona de Proyectos' })).toContainText('Proyectos');
  expect(s.usuarios['nueva@test.mx'].departamento_id).toBe(2);
  await salir(page);

  await entrar(page, 'regional.centro@test');
  await irAFallas(page);
  await expect(page.locator('#tabla-fallas')).toContainText('RF-00001');
  await expect(page.locator('#f-depto')).toHaveCount(0);
  await expect(page.locator('#tabla-fallas')).not.toContainText('Sin turnar');
});
