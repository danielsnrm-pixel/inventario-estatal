const { test, expect } = require('@playwright/test');
const { instalarMock, entrar, salir, accionEquipo } = require('./mock');

const falla = (s) => {
  s.fallas.push({ id: 501, folio: 'RF-00001', equipo_id: 1, clues: 'SLTEST000001', descripcion: 'No cicla', fuera_servicio: true, riesgo: 'alto', estado: 'abierto', etapa: 'region', espera_refaccion: false,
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
  await expect(page.locator('#tabla-fallas')).toContainText('Sin reportes'); // todavía no le toca…
  await page.locator('#f-estado').selectOption('pendientes'); // …pero lo puede ver
  await expect(page.locator('#tabla-fallas')).toContainText('Por revisar en la región');
  await page.locator('#tabla-fallas').getByRole('button', { name: 'Seguimiento' }).click();
  await d.getByLabel('¿Qué sigue?').selectOption('turnar');
  await d.getByLabel('Departamento que lo atiende').selectOption({ label: 'Servicios Generales' });
  await d.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.locator('#tabla-fallas')).toContainText('Servicios Generales');
  await page.locator('#f-depto').selectOption({ label: 'Proyectos' });
  await expect(page.locator('#tabla-fallas')).toContainText('Sin reportes');
  await salir(page);

  await entrar(page, 'proy@test');
  await irAFallas(page);
  await page.locator('#f-estado').selectOption('pendientes');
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
});

test('flujo: la región envía, Servicios Generales resuelve, la unidad dice que sigue fallando y después confirma', async ({ page }) => {
  const s = await instalarMock(page);
  s.usuarios['sup@test'] = { ...s.usuarios['coord@test'], id: 'u-v', nombre: 'Sup', departamento_id: 1 };
  s.usuarios['serv@test'] = { ...s.usuarios['coord@test'], id: 'u-s', nombre: 'Servicios', departamento_id: 3 };
  s.usuarios['sub@test'] = { ...s.usuarios['coord@test'], id: 'u-d', nombre: 'Sub', departamento_id: 4 };
  const d = page.locator('dialog'), t = page.locator('#tabla-fallas');
  const seguir = async (accion, campos, boton = 'Seguimiento') => {
    await t.getByRole('button', { name: boton }).click();
    if (accion) await d.locator('[name="accion"]').selectOption(accion);
    for (const [k, v] of Object.entries(campos)) await d.locator(`[name="${k}"]`).fill(v);
    await d.locator('button[value="ok"]').click();
    await expect(d).toHaveCount(0);
  };

  await entrar(page, 'unidad.a@test');
  await accionEquipo(page.locator('#tabla tr', { hasText: 'EM-000002' }), 'Reportar falla'); // mediana tecnología
  await expect(d).toContainText('EM-000002');
  await d.getByLabel('¿Qué falla presenta?').fill('Parpadea la pantalla');
  await d.getByLabel('¿Quedó fuera de servicio?').selectOption('false');
  await d.getByRole('button', { name: 'Enviar reporte' }).click();
  await expect(d).toBeVisible(); // falta quién reporta
  await d.getByLabel('Nombre de quien reporta').fill('Enf. Ruiz');
  await d.getByRole('button', { name: 'Enviar reporte' }).click();
  await expect(page.locator('#aviso')).toContainText('lo revisa su oficina regional');
  await salir(page);

  await entrar(page, 'regional.centro@test'); await irAFallas(page);
  await seguir('devolver', { nota_req: '¿Con otro cable?' }, 'Revisar');
  await expect(t).toContainText('Sin reportes');
  await salir(page);
  await entrar(page, 'unidad.a@test'); await irAFallas(page);
  await seguir(null, { nota: 'También falla' }, 'Contestar');
  await salir(page);
  await entrar(page, 'regional.centro@test'); await irAFallas(page);
  await seguir('enviar', { nota_req: 'Requiere técnico' }, 'Revisar');
  await salir(page);

  await entrar(page, 'sup@test'); await irAFallas(page);
  await t.getByRole('button', { name: 'Seguimiento' }).click();
  await d.getByLabel('¿Qué sigue?').selectOption('turnar');
  await expect(d.getByLabel('Departamento que lo atiende').locator('option', { hasText: 'Subdirección' })).toHaveCount(0);
  await d.getByLabel('Departamento que lo atiende').selectOption({ label: 'Servicios Generales' });
  await d.getByRole('button', { name: 'Guardar' }).click();
  await expect(t).toContainText('Sin reportes');
  await salir(page);

  await entrar(page, 'sub@test'); await irAFallas(page); // solo consulta
  await expect(page.getByRole('button', { name: 'Reportar falla' })).toHaveCount(0);
  await t.getByRole('button', { name: 'Seguimiento' }).click();
  await expect(d.locator('[name="accion"]')).toHaveCount(0);
  await d.getByRole('button', { name: 'Cerrar' }).click();
  await salir(page);

  const arreglo = { diagnostico: 'Fuente dañada', acciones: 'Se cambió', realizado_por: 'Téc. Lara' };
  await entrar(page, 'serv@test'); await irAFallas(page);
  await t.getByRole('button', { name: 'Seguimiento' }).click();
  await d.getByLabel('Está esperando refacción').check();
  await d.getByRole('button', { name: 'Guardar' }).click();
  await expect(t).toContainText('Esperando refacción');
  await seguir('resolver', arreglo);
  await salir(page);
  await entrar(page, 'unidad.a@test'); await irAFallas(page);
  await seguir('no', { nota: 'Volvió a parpadear' }, '¿Ya funciona?');
  await expect(t).toContainText('Servicios Generales');
  await salir(page);
  await entrar(page, 'serv@test'); await irAFallas(page);
  await seguir('resolver', arreglo);
  await salir(page);
  await entrar(page, 'unidad.a@test'); await irAFallas(page);
  await seguir('si', {}, '¿Ya funciona?');
  await expect(t).toContainText('Sin reportes');
  expect(s.fallas[0]).toMatchObject({ estado: 'resuelto', etapa: 'cerrado', quien_reporta: 'Enf. Ruiz' });
  expect(s.servicios).toHaveLength(2);
});

test('informe de fallas: cada área abre el suyo y se descarga', async ({ page }) => {
  const s = await instalarMock(page);
  falla(s);
  Object.assign(s.fallas[0], { etapa: 'coordinacion', departamento_id: 3, proveedor: 'Biomédica del Centro', dias_sin_movimiento: 5 });
  s.usuarios['serv@test'] = { ...s.usuarios['coord@test'], id: 'u-s', nombre: 'Servicios', departamento_id: 3 };
  const inf = page.locator('#informe-fallas');
  const abrir = async () => { await irAFallas(page); await page.getByRole('button', { name: 'Informe de la semana' }).click(); };
  await entrar(page, 'serv@test');
  await page.locator('#avisos').click();
  await expect(page.locator('dialog')).toContainText('5 días sin movimiento');
  await page.locator('dialog button[value="ok"]').click();
  await abrir();
  await expect(inf).toContainText('Servicios Generales');
  await expect(inf).toContainText('Pendientes por proveedor y contrato');
  await expect(inf).toContainText('Biomédica del Centro');
  await page.getByLabel('Informe de').selectOption({ label: 'Subdirección' });
  await expect(inf).toContainText('Riesgo alto atrasado');
  await page.getByLabel('Informe de').selectOption({ label: 'Supervisión' });
  await expect(inf).toContainText('Por departamento');
  const [archivo] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Descargar Excel' }).click()]);
  expect(archivo.suggestedFilename()).toMatch(/^informe_fallas_.*\.xlsx$/);
  await salir(page);
  await entrar(page, 'regional.centro@test');
  await abrir();
  await expect(inf).toContainText('Por unidad');
  await expect(inf).toContainText('Faltan por revisar en la región');
  await salir(page);
  await entrar(page, 'unidad.a@test');
  await abrir();
  await expect(inf).toContainText('RF-00001');
});
