begin;
select plan(24);
-- Preparación: los cuatro equipos de prueba como alta tecnología (los reportes de falla son para ellos).
update equipos set nivel_tecnologico = 'alta';

-- 1. Riesgo automático
select ok((select critica from areas where nombre='Urgencias'), 'Urgencias se marca como área crítica');
select ok((select critica from areas where nombre='Terapia intensiva'), 'Terapia intensiva también');
select ok(not (select critica from areas where nombre='Consulta externa'), 'Consulta externa no');

select login_como('unidad.a@test');
select reportar_falla((select id from equipos where serie='A-VENT-1'), 'No cicla', true);
select is((select riesgo from reportes_falla where descripcion='No cicla'), 'alto', 'soporte de vida fuera de servicio: riesgo alto');
select reportar_falla((select id from equipos where serie='A-MON-1'), 'Parpadea la pantalla', false);
select is((select riesgo from reportes_falla where descripcion='Parpadea la pantalla'), 'bajo', 'criticidad 2 operando: riesgo bajo');
select is((select count(*)::int from avisos), 0, 'la unidad no ve los avisos');

reset role; select login_como('unidad.b@test');
select reportar_falla((select id from equipos where serie='B-REF-1'), 'Alarma de temperatura', false);
select is((select riesgo from reportes_falla where descripcion='Alarma de temperatura'), 'medio', 'criticidad 1 operando: riesgo medio');

reset role; select login_como('regional.centro@test');
select is((select count(*)::int from avisos where tipo = 'falla_riesgo_alto'), 1, 'la regional recibe el aviso de la falla de riesgo alto');
select is((select titulo from avisos where tipo = 'falla_riesgo_alto'), 'Falla de riesgo alto: EM-000001 · VENTILADOR', 'con el equipo');
select lives_ok($$select marcar_avisos_leidos(array(select id from avisos where tipo = 'falla_riesgo_alto'))$$, 'marca el aviso como leído');
select is((select count(*)::int from avisos_leidos), 1, 'queda leído para ella');
select throws_ok($$select ajustar_riesgo_falla((select id from reportes_falla where descripcion='Parpadea la pantalla'), 'alto', 'x')$$,
  'P0001', 'Solo Coordinación o administrador ajustan el riesgo', 'la regional no ajusta el riesgo');

reset role; select login_como('coord@test');
select is((select count(*)::int from avisos_leidos), 0, 'Coordinación lo tiene sin leer');
select throws_ok($$select ajustar_riesgo_falla((select id from reportes_falla where descripcion='Parpadea la pantalla'), 'alto', ' ')$$,
  'P0001', 'Escriba por qué cambia el riesgo', 'el ajuste pide nota');
select lives_ok($$select ajustar_riesgo_falla((select id from reportes_falla where descripcion='Parpadea la pantalla'), 'alto', 'Único monitor de urgencias')$$,
  'Coordinación sube el riesgo');
select is((select count(*)::int from avisos), 2, 'al subirlo a alto se crea el aviso');
select alike((select texto from reportes_falla_notas order by id desc limit 1), 'Riesgo bajo → alto:%', 'y queda nota en el reporte');

-- 2. Preventivos
select throws_ok($$select fijar_frecuencia_cnis('531.001', 0)$$, 'P0001', 'La frecuencia va de 1 a 60 meses', 'frecuencia válida');
select fijar_frecuencia_cnis('531.001', 6);
select fijar_frecuencia_cnis('531.002', 12);
select fijar_frecuencia_equipo((select id from equipos where serie='A-MON-1'), 3);
select registrar_servicio((select id from equipos where serie='A-MON-1'), jsonb_build_object('tipo','preventivo','fecha', (current_date - 100)::text, 'realizado_por','Técnico'));
select is((select estado_preventivo from calendario_preventivo where serie='A-VENT-1'), 'sin_registro', 'con frecuencia pero sin preventivo registrado');
select is((select frecuencia from calendario_preventivo where serie='A-MON-1'), 3, 'la frecuencia propia del equipo manda sobre la de la clave');
select is((select estado_preventivo from calendario_preventivo where serie='A-MON-1'), 'vencido', 'último hace 100 días y cada 3 meses: vencido');
select is((select estado_preventivo from calendario_preventivo where serie='C-DESF-1'), 'sin_frecuencia', 'sin frecuencia definida');

reset role; select login_como('unidad.a@test');
select is((select count(*)::int from calendario_preventivo), 2, 'la unidad ve solo su calendario');
select throws_ok($$select fijar_frecuencia_equipo((select id from equipos where serie='A-MON-1'), 6)$$,
  'P0001', 'Solo Coordinación o administrador fijan la frecuencia de mantenimiento', 'la unidad no la cambia');

select * from finish();
rollback;
