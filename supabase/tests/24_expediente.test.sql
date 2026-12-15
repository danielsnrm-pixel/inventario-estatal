begin;
select plan(29);

-- 1. Contratos: solo Coordinación los da de alta; todos los leen (no llevan montos)
select login_como('regional.centro@test');
select throws_ok($$select crear_contrato('C-1', 'mantenimiento', 'Biomédica del Centro', null, '2026-01-01', '2026-12-31')$$,
  'P0001', 'Solo Coordinación o administrador manejan contratos', 'la regional no crea contratos');
reset role; select login_como('coord@test');
select ok(crear_contrato('IMB-2025-01', 'mantenimiento', 'Biomédica del Centro', 'Mantenimiento de ventiladores', '2025-01-01', '2025-12-31') > 0, 'contrato de 2025');
select ok(crear_contrato('IMB-2026-07', 'mantenimiento', 'Servicios Médicos SA', 'Mantenimiento AT', '2026-01-01', '2026-12-31') > 0, 'contrato de 2026');
select ok(crear_contrato('COM-0003', 'comodato', 'Proveedor de gases', null, '2024-06-01', null) > 0, 'comodato sin fecha de fin');
select throws_ok($$select crear_contrato('X-1', 'mantenimiento', 'P', null, '2026-12-31', '2026-01-01')$$,
  'P0001', 'La vigencia termina antes de empezar', 'fechas en orden');
select throws_ok($$select crear_contrato('IMB-2026-07', 'mantenimiento', 'Otro', null, null, null)$$,
  '23505', null, 'el número de contrato no se repite');

-- Asignación: el contrato vigente de un tipo cierra el anterior del mismo tipo
select asignar_contrato((select id from equipos where serie='A-VENT-1'), (select id from contratos where numero='IMB-2025-01'), '2025-01-01');
select asignar_contrato((select id from equipos where serie='A-VENT-1'), (select id from contratos where numero='IMB-2026-07'), '2026-01-01');
select is((select count(*)::int from equipo_contratos where equipo_id=(select id from equipos where serie='A-VENT-1')), 2, 'el equipo guarda su contrato vigente y el anterior');
select is((select hasta::text from equipo_contratos ec join contratos c on c.id=ec.contrato_id where c.numero='IMB-2025-01'), '2025-12-31',
  'el contrato anterior queda cerrado el día antes del nuevo');
select throws_ok($$select asignar_contrato((select id from equipos where serie='A-VENT-1'), (select id from contratos where numero='IMB-2026-07'), '2026-02-01')$$,
  'P0001', 'El equipo ya está en ese contrato', 'no se asigna dos veces el mismo');
select asignar_contrato((select id from equipos where serie='A-VENT-1'), (select id from contratos where numero='COM-0003'), '2024-06-01');
select is((select propiedad from equipos where serie='A-VENT-1'), 'comodato', 'un contrato de comodato marca el equipo como comodato');
select is((select count(*)::int from equipo_contratos where equipo_id=(select id from equipos where serie='A-VENT-1') and hasta is null), 2,
  'el comodato no cierra el contrato de mantenimiento');
select lives_ok($$select fijar_propiedad((select id from equipos where serie='A-MON-1'), 'propio')$$, 'Coordinación marca un equipo como propio');
select throws_ok($$select fijar_propiedad((select id from equipos where serie='A-MON-1'), 'rentado')$$,
  'P0001', 'Propiedad no válida', 'solo propio, comodato o arrendamiento');

-- 2. Servicios (mantenimientos)
reset role; select login_como('unidad.a@test');
select is((select count(*)::int from contratos), 3, 'la unidad lee los contratos');
select throws_ok($$select fijar_propiedad((select id from equipos where serie='A-MON-1'), 'comodato')$$,
  'P0001', 'Solo Coordinación o administrador manejan contratos', 'la unidad no cambia la propiedad');
select throws_ok($$update equipos set propiedad='comodato' where serie='A-MON-1'$$,
  'P0001', 'Solo puede cambiar área o estado; para otros datos envíe una solicitud', 'ni directo en la tabla');
select matches(registrar_servicio((select id from equipos where serie='A-VENT-1'), jsonb_build_object(
  'tipo','preventivo','fecha','2026-11-20','realizado_por','Ing. Juan López','proveedor','Servicios Médicos SA',
  'contrato_id',(select id from contratos where numero='IMB-2026-07'),'orden_servicio','OS-778','acciones','Cambio de filtros','estado_final','operativo')),
  '^SV-\d{5}$', 'la unidad registra un mantenimiento preventivo');
select throws_ok($$select registrar_servicio((select id from equipos where serie='A-VENT-1'), '{"tipo":"preventivo","fecha":"2026-11-20"}')$$,
  'P0001', 'Escriba quién realizó el servicio', 'quién lo dio es obligatorio');
select throws_ok($$select registrar_servicio((select id from equipos where serie='A-VENT-1'), '{"tipo":"limpieza","fecha":"2026-11-20","realizado_por":"x"}')$$,
  'P0001', 'Tipo de servicio no válido', 'tipo válido');
select throws_ok($$select registrar_servicio((select id from equipos where serie='A-VENT-1'), '{"tipo":"preventivo","fecha":"2099-01-01","realizado_por":"x"}')$$,
  'P0001', 'La fecha del servicio no puede ser futura', 'fecha no futura');
select is((select registrado_por_nombre from servicios_equipo limit 1), 'Usuario Unidad A', 'queda quién lo registró');
select throws_ok($$select registrado_por from servicios_equipo$$, '42501', null, 'el identificador de quien registró no se lee');

-- Correctivo ligado a una falla
select reportar_falla((select id from equipos where serie='A-VENT-1'), 'No enciende', true);
select lives_ok($$select registrar_servicio((select id from equipos where serie='A-VENT-1'), jsonb_build_object(
  'tipo','correctivo','fecha','2026-12-01','realizado_por','Servicios Médicos SA','reporte_falla_id',(select id from reportes_falla limit 1),
  'diagnostico','Fuente dañada','refacciones','Fuente de poder','estado_final','operativo'))$$, 'correctivo ligado a su reporte de falla');
select throws_ok($$select registrar_servicio((select id from equipos where serie='A-MON-1'), jsonb_build_object(
  'tipo','correctivo','fecha','2026-12-01','realizado_por','x','reporte_falla_id',(select id from reportes_falla limit 1)))$$,
  'P0001', 'El reporte de falla es de otro equipo', 'la falla debe ser del mismo equipo');

-- Visibilidad
reset role; select login_como('unidad.b@test');
select is((select count(*)::int from servicios_equipo), 0, 'otra unidad no ve los servicios');
select is((select count(*)::int from equipo_contratos), 0, 'ni los contratos de equipos ajenos');
reset role; select login_como('unidad.c@test');
select throws_ok($$select registrar_servicio(1, '{"tipo":"preventivo","fecha":"2026-11-20","realizado_por":"x"}')$$,
  'P0001', 'Solo la unidad dueña, su oficina regional o Coordinación registran servicios', 'no registra servicios de equipo ajeno');
reset role; select login_como('regional.centro@test');
select is((select count(*)::int from servicios_equipo), 2, 'la regional ve los servicios de sus unidades');
reset role; select login_como('admin@test');
select is((select count(*)::int from bitacora where tabla='servicios_equipo'), 2, 'los servicios quedan en la bitácora');

select * from finish();
rollback;
