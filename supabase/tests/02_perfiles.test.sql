begin;
select plan(7);
select throws_ok($$insert into perfiles(user_id,nombre,nivel) values ((select id from auth.users where email='admin@test'),'x','unidad')$$,
  null, null, 'perfil unidad sin clues se rechaza');
select login_como('unidad.a@test');
select is(mi_clues(), 'SLTEST000001', 'unidad A ve su CLUES');
select is(mi_nivel(), 'unidad'::nivel_usuario, 'nivel unidad');
select ok(not es_central(), 'unidad no es central');
reset role; select login_como('inactivo@test');
select is(mi_nivel(), null, 'usuario inactivo no tiene nivel');
reset role; select login_como('coord@test');
select ok(es_central(), 'coordinación es central');
reset role; select login_como('regional.centro@test');
select is(mi_oficina(), (select id from oficinas_regionales where nombre='Centro'), 'regional ve su oficina');
select * from finish();
rollback;
