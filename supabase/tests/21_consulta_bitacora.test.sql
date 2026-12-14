begin;
select plan(13);

-- Movimientos de ejemplo hechos por el administrador y por Coordinación.
select login_como('admin@test');
select dar_alta_equipo('SLTEST000001', 'Ventilador', 'Hamilton', 'C1', 'BIT-001', null, null, 'funcional', null);
reset role; select login_como('coord@test');
update equipos set marca = 'Hamilton Medical' where serie = 'BIT-001';

-- Nadie más que el administrador puede usar la consulta.
reset role; select login_como('unidad.a@test');
select throws_ok($$select * from consultar_bitacora()$$, '42501', null, 'unidad no consulta la bitácora');
select throws_ok($$select * from usuarios_en_bitacora()$$, '42501', null, 'unidad no ve la lista de usuarios de la bitácora');
reset role; select login_como('regional.centro@test');
select throws_ok($$select * from consultar_bitacora()$$, '42501', null, 'regional no consulta la bitácora');
reset role; select login_como('coord@test');
select throws_ok($$select * from consultar_bitacora()$$, '42501', null, 'coordinación no consulta la bitácora');
reset role; select login_como('admin@test', 'aal1');
select throws_ok($$select * from consultar_bitacora()$$, '42501', null, 'administrador sin 2FA no consulta la bitácora');
reset role;
select ok(not has_function_privilege('anon', 'consultar_bitacora(date,date,text,text,text,uuid,text,int,int)', 'execute'),
  'sin sesión no se puede llamar');

-- Administrador con 2FA.
reset role; select login_como('admin@test');
select ok((select count(*) from consultar_bitacora()) > 0, 'el administrador consulta la bitácora');
select is((select usuario from consultar_bitacora(p_texto => 'Hamilton Medical') limit 1), 'Coordinación',
  'cada cambio dice quién lo hizo');
select is((select referencia from consultar_bitacora(p_tabla => 'equipos', p_texto => 'BIT-001') limit 1),
  (select folio from equipos where serie = 'BIT-001'), 'los cambios de equipos muestran el folio');
select ok((select bool_and(usuario = 'Administrador') from consultar_bitacora(p_usuario => '00000000-0000-0000-0000-0000000000f1')),
  'filtro por usuario');
select is((select count(*)::int from consultar_bitacora(p_desde => current_date + 1)), 0, 'filtro por fecha');
select is((select count(*)::int from consultar_bitacora(p_limite => 2)), 2, 'paginación: límite');
select ok(exists(select 1 from usuarios_en_bitacora() where nombre = 'Coordinación'), 'lista de usuarios para el filtro');

select * from finish();
rollback;
