begin;
select plan(29);

-- 1. Tiempo del servicio
select login_como('unidad.a@test');
select matches(registrar_servicio((select id from equipos where serie='A-VENT-1'),
  jsonb_build_object('tipo','correctivo','realizado_por','Técnico X','tiempo_horas','2.5')), '^SV-', 'servicio con tiempo');
select is((select tiempo_horas from servicios_equipo limit 1), 2.5::numeric(6,1), 'se guarda el tiempo en horas');

-- 2. Insumos
select throws_ok($$select guardar_insumo(null, '{"nombre":"Circuito","tipo":"consumible","cnis_clave":"531.001","consumo_anual":"12"}')$$,
  'P0001', 'Solo Coordinación o administrador manejan el catálogo de insumos', 'la unidad no edita insumos');
reset role; select login_como('coord@test');
select ok(guardar_insumo(null, '{"nombre":"Circuito de paciente","tipo":"consumible","cnis_clave":"531.001","consumo_anual":"12"}') > 0, 'Coordinación da de alta un insumo');
select ok(guardar_insumo(null, '{"nombre":"Electrodos","tipo":"consumible","unidad_medida":"paquete","cnis_clave":"531.002","consumo_anual":"24"}') > 0, 'otro insumo');
select throws_ok($$select guardar_insumo(null, '{"nombre":"X","tipo":"otro","cnis_clave":"531.001","consumo_anual":"1"}')$$,
  'P0001', 'Tipo de insumo no válido', 'tipo válido');
select is((select necesidad_anual from necesidades_insumos where insumo='Circuito de paciente' and clues='SLTEST000001'), 12::numeric(12,2),
  'un ventilador funcionando × 12 al año');
select is((select count(*)::int from necesidades_insumos where insumo='Electrodos'), 0, 'el monitor no funciona: no cuenta');
reset role; select login_como('unidad.b@test');
select is((select count(*)::int from necesidades_insumos), 0, 'otra unidad no ve las necesidades de la primera');

-- 3. Vales
reset role; select login_como('unidad.a@test');
select matches(registrar_vale((select id from equipos where serie='A-MON-1'),
  '{"tipo":"salida_reparacion","entrega":"Jefe de conservación","recibe":"Biomédica del Centro","destino":"Taller del proveedor","motivo":"Cambio de pantalla"}'),
  '^VE-', 'vale de salida a reparación');
select throws_ok($$select registrar_vale((select id from equipos where serie='A-MON-1'), '{"tipo":"prestamo","entrega":"a","recibe":"b","motivo":"c"}')$$,
  'P0001', 'El equipo ya tiene un vale de salida sin regreso', 'no hay dos salidas abiertas');
select throws_ok($$select registrar_vale((select id from equipos where serie='A-MON-1'), '{"tipo":"resguardo","entrega":"","recibe":"b","motivo":"c"}')$$,
  'P0001', 'Escriba quién entrega y quién recibe', 'entrega y recibe obligatorios');
select throws_ok($$select cerrar_vale((select id from vales_equipo limit 1), current_date - 5, null)$$,
  'P0001', 'El regreso no puede ser antes de la salida', 'fechas en orden');
select lives_ok($$select cerrar_vale((select id from vales_equipo limit 1), current_date, 'Regresó reparado')$$, 'registra el regreso');
reset role; select login_como('unidad.b@test');
select is((select count(*)::int from vales_equipo), 0, 'otra unidad no ve el vale');
select throws_ok($$select registrar_vale(1, '{"tipo":"resguardo","entrega":"a","recibe":"b","motivo":"c"}')$$,
  'P0001', 'Solo la unidad dueña, su oficina regional o Coordinación hacen vales', 'otra unidad no hace vales de equipo ajeno');

-- 4. Garantías y vencimientos
reset role; select login_como('coord@test');
select fijar_garantia((select id from equipos where serie='A-VENT-1'), current_date + 20);
select crear_contrato('MANT-26', 'mantenimiento', 'Servicios Médicos SA', null, current_date - 300, current_date + 45);
select asignar_contrato((select id from equipos where serie='A-MON-1'), (select id from contratos where numero='MANT-26'), current_date - 300);
select is((select count(*)::int from vencimientos), 2, 'Coordinación ve la garantía y el contrato por vencer');
reset role; select login_como('unidad.b@test');
select is((select count(*)::int from vencimientos), 0, 'otra unidad no ve vencimientos ajenos');
reset role; select login_como('unidad.a@test');
select is((select count(*)::int from vencimientos), 2, 'la unidad ve los de sus equipos');
select throws_ok($$select fijar_garantia((select id from equipos where serie='A-VENT-1'), null)$$,
  'P0001', 'Solo Coordinación o administrador manejan contratos', 'la unidad no cambia la garantía');

-- 5. Alertas sanitarias
reset role; select login_como('coord@test');
select is(registrar_alerta_sanitaria('{"fuente":"COFEPRIS","titulo":"Falla de batería","marca":"ZOLL","modelo":"m-2","accion":"Revisar la batería"}'),
  'AS-0001', 'Coordinación registra una alerta');
select is((select count(*)::int from alertas_equipos where alerta='AS-0001'), 1, 'ubica el desfibrilador Zoll M2 (sin distinguir mayúsculas ni guiones)');
select is((select count(*)::int from avisos where tipo='alerta_sanitaria'), 1, 'crea un aviso por unidad afectada');
reset role; select login_como('unidad.c@test');
select is((select count(*)::int from avisos), 1, 'la unidad afectada ve el aviso de la alerta');
select is((select count(*)::int from alertas_equipos), 1, 'y su equipo afectado');
select throws_ok($$select atender_alerta(1, (select id from equipos where serie='C-DESF-1'), ' ')$$,
  'P0001', 'Escriba qué se hizo con el equipo', 'la atención pide nota');
select lives_ok($$select atender_alerta((select id from alertas_sanitarias), (select id from equipos where serie='C-DESF-1'), 'Se cambió la batería')$$,
  'la unidad marca su equipo como atendido');
select is((select atendida_por_nombre from alertas_equipos), 'Usuario Unidad C', 'queda quién lo atendió');
reset role; select login_como('unidad.a@test');
select is((select count(*)::int from avisos), 0, 'una unidad sin equipos afectados no recibe aviso');

select * from finish();
rollback;
