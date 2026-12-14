begin;
select plan(24);
insert into auth.users(id, email) values
 ('00000000-0000-0000-0000-0000000000c7', 'nuevo.unidad@test'),
 ('00000000-0000-0000-0000-0000000000c8', 'nuevo.admin@test'),
 ('00000000-0000-0000-0000-0000000000c9', 'nuevo.coord@test');

-- 2FA obligatoria para Coordinación y administrador (y, desde 0015, regionales).
select login_como('coord@test', 'aal1');
select is(mi_nivel(), null, 'coordinación sin 2FA no tiene nivel');
select is(mi_nivel_registrado(), 'coordinacion'::nivel_usuario, 'pero la app sabe que debe pedir la 2FA');
select ok(not es_central(), 'coordinación sin 2FA no es central');
select is((select count(*)::int from equipos), 0, 'coordinación sin 2FA no ve equipos');
select is((select count(*)::int from perfiles), 1, 'sin 2FA solo ve su propio perfil');
reset role; select login_como('admin@test', 'aal1');
select ok(not es_admin(), 'admin sin 2FA no es admin');
select throws_ok($$select importar_equipos('x.xlsx', '[]'::jsonb)$$, 'P0001', 'Solo el administrador importa datos', 'admin sin 2FA no importa');
reset role; select login_como('unidad.a@test', 'aal1');
select is(mi_nivel(), 'unidad'::nivel_usuario, 'la unidad no necesita 2FA');
reset role; select login_como('regional.centro@test', 'aal1');
select is(mi_nivel(), null, 'la regional sin 2FA no tiene nivel (0015)');
reset role; select login_como('regional.centro@test');

-- Regional: consulta quién tiene acceso en sus unidades, no da de alta.
select is((select count(*)::int from perfiles where nivel = 'unidad'), 3, 'regional ve los usuarios de sus unidades (incluido el inactivo)');
select is((select count(*)::int from perfiles where clues = 'SLTEST000003'), 0, 'regional no ve usuarios de otra región');
select is((select count(*)::int from perfiles where nivel in ('coordinacion', 'admin')), 0, 'regional no ve usuarios centrales');
select throws_ok($$insert into perfiles(user_id, nombre, nivel, clues) values ('00000000-0000-0000-0000-0000000000c7', 'X', 'unidad', 'SLTEST000001')$$,
  '42501', null, 'regional no da de alta usuarios');

-- Coordinación: da de alta y de baja a todos menos administradores.
reset role; select login_como('coord@test');
select lives_ok($$insert into perfiles(user_id, nombre, nivel, clues, correo) values ('00000000-0000-0000-0000-0000000000c7', 'Nueva Unidad', 'unidad', 'SLTEST000001', ' Nuevo.Unidad@Test ')$$,
  'coordinación da de alta un usuario de unidad');
reset role; -- creado_por ya no se lee desde la app (0022)
select is((select correo || '|' || (creado_por = '00000000-0000-0000-0000-0000000000e1')::text from perfiles where user_id = '00000000-0000-0000-0000-0000000000c7'),
  'nuevo.unidad@test|true', 'la base registra quién dio el alta y normaliza el correo');
select login_como('coord@test');
select lives_ok($$insert into perfiles(user_id, nombre, nivel, correo) values ('00000000-0000-0000-0000-0000000000c9', 'Otra Coord', 'coordinacion', 'nuevo.coord@test')$$,
  'coordinación da de alta a otra persona de coordinación');
select throws_ok($$insert into perfiles(user_id, nombre, nivel) values ('00000000-0000-0000-0000-0000000000c8', 'X', 'admin')$$,
  '42501', null, 'coordinación no crea administradores');
select ok(puede_gestionar_usuario('00000000-0000-0000-0000-0000000000a1'), 'coordinación gestiona usuarios de unidad');
select ok(not puede_gestionar_usuario('00000000-0000-0000-0000-0000000000f1'), 'coordinación no gestiona al administrador');
select ok(not puede_gestionar_usuario('00000000-0000-0000-0000-0000000000e1'), 'nadie se gestiona a sí mismo');
update perfiles set activo = false where nivel = 'admin';
update perfiles set activo = false where user_id = auth.uid();
reset role;
select is((select count(*)::int from perfiles where nivel in ('admin', 'coordinacion') and user_id in
  ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000e1') and activo), 2,
  'coordinación no desactiva al administrador ni a sí misma');
select login_como('coord@test');
update perfiles set activo = false where user_id = '00000000-0000-0000-0000-0000000000a1';
reset role; select login_como('unidad.a@test');
select is(mi_nivel(), null, 'usuario desactivado pierde el acceso de inmediato');

-- Administrador: crea administradores.
reset role; select login_como('admin@test');
select lives_ok($$insert into perfiles(user_id, nombre, nivel) values ('00000000-0000-0000-0000-0000000000c8', 'Otro admin', 'admin')$$,
  'el administrador crea administradores');
reset role;
select ok(exists(select 1 from bitacora where tabla = 'perfiles' and registro_id = '00000000-0000-0000-0000-0000000000a1' and dato = 'activo'),
  'la baja queda en la bitácora');
select * from finish();
rollback;
