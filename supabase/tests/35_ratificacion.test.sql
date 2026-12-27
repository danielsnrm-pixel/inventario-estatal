begin;
select no_plan();
create temp table eq as select serie, id from equipos; grant select on eq to authenticated;
create function pg_temp.e(s text) returns bigint language sql as $$ select id from eq where serie = s $$; grant execute on function pg_temp.e(text) to authenticated;
create temp table ar as select nombre, id from areas; grant select on ar to authenticated;
create function pg_temp.a(s text) returns int language sql as $$ select id from ar where nombre = s $$; grant execute on function pg_temp.a(text) to authenticated;
-- Un tercer equipo en la unidad A: sin área y sin estado verificado.
insert into equipos(clues, nombre_original, serie, estado) values ('SLTEST000001', 'BOMBA DE INFUSION', 'A-BOM-1', 'por_verificar');
insert into eq select serie, id from equipos where serie = 'A-BOM-1';

-- Abrir: solo Coordinación.
select login_como('unidad.a@test');
select throws_ok($$select abrir_ratificacion(array['SLTEST000001'], '2027', current_date + 30)$$, 'P0001', 'Solo Coordinación o administrador abren la ratificación', 'la unidad no abre la ratificación');
reset role; select login_como('regional.centro@test');
select throws_ok($$select abrir_ratificacion(array['SLTEST000001'], '2027', current_date + 30)$$, 'P0001', 'Solo Coordinación o administrador abren la ratificación', 'ni la región');
reset role; select login_como('coord@test', 'aal1');
select throws_ok($$select abrir_ratificacion(array['SLTEST000001'], '2027', current_date + 30)$$, 'P0001', null, 'ni Coordinación sin verificación en dos pasos');
reset role; select login_como('coord@test');
select throws_ok($$select abrir_ratificacion(array['SLTEST000001'], '2027', current_date - 5)$$, 'P0001', 'La fecha límite debe ser de hoy en adelante', 'fecha límite válida');
select throws_ok($$select abrir_ratificacion('{}', '2027', current_date + 5)$$, 'P0001', 'Elija al menos una unidad', 'al menos una unidad');
select is(abrir_ratificacion(array['SLTEST000001','SLTEST000003'], '2027', current_date + 30), '{"abiertas":2,"omitidas":0}'::jsonb, 'abre dos unidades');
select is(abrir_ratificacion(array['SLTEST000001','SLTEST000002'], '2027', current_date + 30), '{"abiertas":1,"omitidas":1}'::jsonb, 'no duplica la que ya está abierta');
reset role; create temp table ra as select clues, id from ratificaciones; grant select on ra to authenticated;
create function pg_temp.r(c text) returns bigint language sql as $$ select id from ra where clues = c $$; grant execute on function pg_temp.r(text) to authenticated;

-- Quién ve qué.
select login_como('unidad.a@test');
select is((select count(*)::int from ratificaciones), 1, 'la unidad solo ve la suya');
select is((select count(*)::int from resumen_ratificaciones()), 1, 'y su resumen');
select is((select count(*)::int from avance_ratificacion(pg_temp.r('SLTEST000003'))), 0, 'no ve el avance de otra unidad');
select throws_ok($$select abierta_por from ratificaciones$$, '42501', null, 'no se lee el identificador de quién la abrió');
select throws_ok($$insert into ratificacion_equipos(ratificacion_id, equipo_id, resultado, marcado_por_nombre) values (1, 1, 'confirmado', 'x')$$, '42501', null, 'no se escribe directo en las tablas');
select throws_ok($$select ingresar_faltante(1)$$, '42501', null, 'las funciones internas no se llaman desde la app');
reset role; select login_como('regional.centro@test');
select is((select count(*)::int from ratificaciones), 2, 'la región ve las de sus unidades');
select is((select usuarios from resumen_ratificaciones() where clues = 'SLTEST000001'), 1, 'cuenta los usuarios activos de la unidad');
select throws_ok(format('select ratificar_area(%s, 1, null)', pg_temp.r('SLTEST000001')), 'P0001', 'Solo la unidad ratifica su inventario', 'la región no ratifica');
reset role; select login_como('coord@test');
select throws_ok(format('select ratificar_area(%s, 1, null)', pg_temp.r('SLTEST000001')), 'P0001', 'Solo la unidad ratifica su inventario', 'Coordinación tampoco ratifica por la unidad');
reset role; select login_como('unidad.b@test');
select throws_ok(format('select marcar_no_localizado(%s, %s, true, null)', pg_temp.r('SLTEST000001'), pg_temp.e('A-MON-1')), 'P0001', 'Solo la unidad ratifica su inventario', 'otra unidad no marca');
reset role; select login_como('unidad.c@test');
select throws_ok(format('select marcar_no_localizado(%s, %s, true, null)', pg_temp.r('SLTEST000003'), pg_temp.e('A-MON-1')), 'P0001', 'El equipo no está en el inventario de su unidad', 'ni usa su ratificación con equipo ajeno');

-- Áreas.
reset role; select login_como('unidad.a@test');
select is((select string_agg(area_id || ':' || equipos || ':' || pendientes || ':' || por_verificar, ' ' order by area_id = 0, area) from avance_ratificacion(pg_temp.r('SLTEST000001'))),
  pg_temp.a('Terapia intensiva') || ':1:1:0 ' || pg_temp.a('Urgencias') || ':1:1:0 0:1:1:1', 'avance por área, con los equipos sin área al final');
select throws_ok(format('select ratificar_inventario(%s, %L)', pg_temp.r('SLTEST000001'), 'Dra. Ruiz'), 'P0001', 'Faltan 3 área(s) por ratificar', 'no se ratifica todo con áreas pendientes');
select throws_ok(format('select ratificar_area(%s, %s, array[]::bigint[])', pg_temp.r('SLTEST000001'), pg_temp.a('Urgencias')), 'P0001', 'La lista del área cambió; vuelva a revisarla antes de ratificar', 'no confirma equipos que el usuario no vio');
select is(ratificar_area(pg_temp.r('SLTEST000001'), pg_temp.a('Terapia intensiva'), array[pg_temp.e('A-VENT-1')]), 1, 'ratifica un área');
select throws_ok(format('select ratificar_area(%s, %s, array[]::bigint[])', pg_temp.r('SLTEST000001'), pg_temp.a('Inmunizaciones')), 'P0001', 'El área no tiene equipos', 'no se ratifica un área vacía');
select throws_ok(format('select marcar_no_localizado(%s, %s, true, null)', pg_temp.r('SLTEST000001'), pg_temp.e('A-VENT-1')), 'P0001', 'El área ya está ratificada; reábrala para cambiarla', 'área ratificada: primero se reabre');
select throws_ok(format('select ratificar_area(%s, 0, array[%s]::bigint[])', pg_temp.r('SLTEST000001'), pg_temp.e('A-BOM-1')), 'P0001', 'Faltan 1 equipo(s) «Por verificar»: elija su estado o márquelos como no localizados', 'por verificar detiene el área');

-- Un equipo que llega a un área ratificada la deja pendiente otra vez.
update equipos set area_id = pg_temp.a('Terapia intensiva'), estado = 'funcional' where id = pg_temp.e('A-BOM-1');
select is((select ratificada from avance_ratificacion(pg_temp.r('SLTEST000001')) where area_id = pg_temp.a('Terapia intensiva')), false, 'el área vuelve a estar pendiente');
select lives_ok(format('select marcar_no_localizado(%s, %s, true, null)', pg_temp.r('SLTEST000001'), pg_temp.e('A-BOM-1')), 'el que llegó después sí se puede marcar');
select marcar_no_localizado(pg_temp.r('SLTEST000001'), pg_temp.e('A-BOM-1'), false, null);
select is(ratificar_area(pg_temp.r('SLTEST000001'), pg_temp.a('Terapia intensiva'), array[pg_temp.e('A-VENT-1'), pg_temp.e('A-BOM-1')]), 1, 'solo confirma el que faltaba');

-- Reabrir un área.
select lives_ok(format('select reabrir_area(%s, %s)', pg_temp.r('SLTEST000001'), pg_temp.a('Terapia intensiva')), 'la unidad reabre un área');
select is((select pendientes from avance_ratificacion(pg_temp.r('SLTEST000001')) where area_id = pg_temp.a('Terapia intensiva')), 2, 'y sus equipos quedan por revisar');
select ratificar_area(pg_temp.r('SLTEST000001'), pg_temp.a('Terapia intensiva'), array[pg_temp.e('A-VENT-1'), pg_temp.e('A-BOM-1')]);

-- No localizado, con deshacer.
select lives_ok(format('select marcar_no_localizado(%s, %s, true, %L)', pg_temp.r('SLTEST000001'), pg_temp.e('A-MON-1'), 'No está en Urgencias'), 'marca no localizado');
select lives_ok(format('select marcar_no_localizado(%s, %s, false, null)', pg_temp.r('SLTEST000001'), pg_temp.e('A-MON-1')), 'y lo deshace');
select is((select no_localizados from avance_ratificacion(pg_temp.r('SLTEST000001')) where area_id = pg_temp.a('Urgencias')), 0, 'ya no cuenta');
select marcar_no_localizado(pg_temp.r('SLTEST000001'), pg_temp.e('A-MON-1'), true, 'No está en Urgencias');
select is(ratificar_area(pg_temp.r('SLTEST000001'), pg_temp.a('Urgencias'), null), 0, 'el área se ratifica aunque todo esté no localizado');

-- Faltantes.
select is(reportar_faltante(pg_temp.r('SLTEST000001'), jsonb_build_object('nombre', 'Aspirador', 'serie', 'ASP-1', 'area_id', pg_temp.a('Urgencias'), 'estado', 'funcional')), null, 'sin permiso de altas queda por resolver');
select reportar_faltante(pg_temp.r('SLTEST000001'), '{"nombre":"Error"}');
select lives_ok($$select retirar_faltante((select id from ratificacion_faltantes where nombre = 'Error'))$$, 'la unidad retira lo que reportó por error');
select throws_ok($$select resolver_faltante((select id from ratificacion_faltantes where nombre = 'Aspirador'), true, null)$$, 'P0001', 'Solo Coordinación o administrador resuelven los faltantes', 'la unidad no lo resuelve');
reset role; update unidades set puede_dar_altas = true where clues = 'SLTEST000001'; select login_como('unidad.a@test');
select ok(reportar_faltante(pg_temp.r('SLTEST000001'), jsonb_build_object('nombre', 'Báscula', 'serie', 'BAS-1', 'area_id', pg_temp.a('Urgencias'))) like 'EM-%', 'con permiso de altas entra de una vez');
select is((select ratificada from avance_ratificacion(pg_temp.r('SLTEST000001')) where area_id = pg_temp.a('Urgencias')), true, 'y entra ya confirmado');

-- Préstamo: cuenta como localizado y la constancia dice dónde está.
select registrar_prestamo(pg_temp.e('A-VENT-1'), 'SLTEST000002', 'Apoyo');

-- Constancia.
select throws_ok(format('select ratificar_inventario(%s, %L)', pg_temp.r('SLTEST000001'), ' '), 'P0001', 'Escriba el nombre del director o responsable de la unidad', 'pide el nombre del director');
select ok(ratificar_inventario(pg_temp.r('SLTEST000001'), 'Dra. Ruiz') like 'RI-%', 'ratifica el inventario completo');
select is((select row(total_equipos, total_confirmados, total_no_localizados, total_faltantes)::text from ratificaciones where estado = 'ratificada'), '(4,3,1,1)', 'totales de la constancia');
select is((select copia ->> 'prestado_a' from ratificacion_equipos where equipo_id = pg_temp.e('A-VENT-1')), 'Centro de Salud Prueba B', 'la copia dice a quién está prestado');
select throws_ok(format('select reabrir_area(%s, %s)', pg_temp.r('SLTEST000001'), pg_temp.a('Urgencias')), 'P0001', 'La ratificación ya no está abierta', 'terminada, la unidad ya no la cambia');
update equipos set estado = 'no_funcional' where id = pg_temp.e('A-VENT-1');
select is((select copia ->> 'estado' from ratificacion_equipos where equipo_id = pg_temp.e('A-VENT-1')), 'funcional', 'un cambio posterior no altera la copia');
select throws_ok(format('select resolver_no_localizado(%s, %s, %L, %L)', pg_temp.r('SLTEST000001'), pg_temp.e('A-MON-1'), 'eliminado', 'x'), 'P0001', 'Solo Coordinación o administrador resuelven los no localizados', 'la unidad no resuelve');

-- Coordinación resuelve.
reset role; select login_como('coord@test');
select is((select row(estado, equipos, revisados, no_localizados, faltantes)::text from resumen_ratificaciones() where clues = 'SLTEST000001'), '(ratificada,4,4,1,1)', 'resumen de la unidad terminada');
select throws_ok(format('select resolver_no_localizado(%s, %s, %L, %L)', pg_temp.r('SLTEST000001'), pg_temp.e('A-MON-1'), 'eliminado', ''), 'P0001', 'Escriba el motivo', 'pide motivo');
select throws_ok(format('select resolver_no_localizado(%s, %s, %L, %L)', pg_temp.r('SLTEST000001'), pg_temp.e('A-VENT-1'), 'eliminado', 'x'), 'P0001', 'El equipo no está como no localizado', 'solo los no localizados');
select lives_ok($$select resolver_faltante((select id from ratificacion_faltantes where nombre = 'Aspirador'), true, null)$$, 'da de alta el faltante');
select is((select clues from equipos where serie = 'ASP-1'), 'SLTEST000001', 'y queda en la unidad');
select throws_ok($$select resolver_faltante((select id from ratificacion_faltantes where nombre = 'Aspirador'), false, 'x')$$, 'P0001', 'Este faltante ya se resolvió', 'no se resuelve dos veces');

-- Reabrir: la constancia anterior se conserva.
select ok(reabrir_ratificacion(pg_temp.r('SLTEST000001'), 'Corregir Urgencias', current_date + 10) > pg_temp.r('SLTEST000001'), 'Coordinación reabre con motivo');
select is((select row(estado, total_equipos)::text from ratificaciones where id = pg_temp.r('SLTEST000001')), '(sustituida,4)', 'la constancia anterior queda como sustituida, con sus totales');
select is((select count(*)::int from ratificacion_equipos where ratificacion_id = pg_temp.r('SLTEST000001') and copia is not null), 4, 'y con su copia');
select is((select row(estado, equipos, revisados, no_localizados)::text from resumen_ratificaciones() where clues = 'SLTEST000001'), '(abierta,5,4,1)', 'la nueva conserva lo revisado; el alta posterior queda pendiente');
select throws_ok(format('select resolver_no_localizado(%s, %s, %L, %L)', pg_temp.r('SLTEST000001'), pg_temp.e('A-MON-1'), 'eliminado', 'x'), 'P0001', 'Se resuelve cuando la unidad termina de ratificar', 'no se resuelve en la sustituida');

reset role; select login_como('unidad.a@test');
select ratificar_area((select id from ratificaciones where estado = 'abierta'), pg_temp.a('Urgencias'), (select array_agg(id) from equipos where area_id = pg_temp.a('Urgencias')));
select lives_ok($$select ratificar_inventario((select id from ratificaciones where estado = 'abierta'), 'Dra. Ruiz')$$, 'la unidad vuelve a ratificar');
reset role; select login_como('coord@test');
select lives_ok($$select resolver_no_localizado((select id from ratificaciones where estado = 'ratificada'), pg_temp.e('A-MON-1'), 'eliminado', 'Se robó; acta 12')$$, 'elimina el no localizado');
select is((select estado_registro::text from equipos where id = pg_temp.e('A-MON-1')), 'baja', 'sale del inventario, con posibilidad de restaurarlo');

-- Fecha límite y cancelación.
select lives_ok(format('select cambiar_limite_ratificacion(%s, current_date + 60)', pg_temp.r('SLTEST000003')), 'mueve la fecha límite');
select throws_ok(format('select cancelar_ratificacion(%s, %L)', pg_temp.r('SLTEST000003'), ''), 'P0001', 'Escriba el motivo', 'cancelar pide motivo');
select lives_ok(format('select cancelar_ratificacion(%s, %L)', pg_temp.r('SLTEST000003'), 'Se abrió por error'), 'cancela');
select is((select estado::text from resumen_ratificaciones() where clues = 'SLTEST000003'), null, 'la unidad queda sin ratificación abierta');

reset role; select login_como('admin@test');
select lives_ok($$select abrir_ratificacion(array['SLTEST000003'], '2027', current_date + 5)$$, 'el administrador también abre');
select is((select abierta_por_nombre from ratificaciones where clues = 'SLTEST000003' and estado = 'abierta'), 'Coordinación', 'sin revelar la cuenta de administrador');
select ok((select count(*) from bitacora where tabla in ('ratificaciones', 'ratificacion_areas', 'ratificacion_equipos', 'ratificacion_faltantes')) > 10, 'queda en la bitácora');
reset role;
select ok(not has_function_privilege('anon', 'resumen_ratificaciones()', 'execute') and not has_table_privilege('anon', 'ratificaciones', 'select'), 'sin sesión no hay acceso');
select * from finish();
rollback;
