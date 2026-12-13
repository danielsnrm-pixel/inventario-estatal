begin;
select plan(9);
insert into auth.users(id, email) values ('00000000-0000-0000-0000-0000000000c6', 'otra.cuenta@test');

-- Perfiles: Coordinación no mueve un perfil a otra cuenta ni reescribe quién lo creó.
select login_como('coord@test');
select throws_ok($$update perfiles set user_id = '00000000-0000-0000-0000-0000000000c6'
                   where user_id = '00000000-0000-0000-0000-0000000000b1'$$,
  'P0001', 'La cuenta ligada a un perfil no se puede cambiar; desactívelo e invite a la persona nueva',
  'no se cambia la cuenta ligada al perfil');
update perfiles set creado_por = '00000000-0000-0000-0000-0000000000c6', creado_en = '2000-01-01', nombre = 'Unidad B'
 where user_id = '00000000-0000-0000-0000-0000000000b1';
reset role;
select is((select creado_por from perfiles where user_id = '00000000-0000-0000-0000-0000000000b1'), null::uuid,
  'creado_por no se reescribe');
select isnt((select creado_en from perfiles where user_id = '00000000-0000-0000-0000-0000000000b1'), '2000-01-01'::timestamptz,
  'creado_en no se reescribe');
select is((select nombre from perfiles where user_id = '00000000-0000-0000-0000-0000000000b1'), 'Unidad B',
  'los demás datos sí se actualizan');

-- Directorios: quién registró lo pone la base.
select login_como('regional.centro@test');
insert into directorio_personal(clues, nombre, registrado_por, registrado_en)
values ('SLTEST000001', 'Persona Prueba', '00000000-0000-0000-0000-0000000000f1', '2000-01-01');
insert into proveedores(nombre, servicio, registrado_por) values ('Prov Prueba', 'Mantenimiento', '00000000-0000-0000-0000-0000000000f1');
reset role;
select is((select registrado_por from directorio_personal where nombre = 'Persona Prueba'),
  '00000000-0000-0000-0000-0000000000d1'::uuid, 'personal: registrado_por es quien inserta');
select isnt((select registrado_en from directorio_personal where nombre = 'Persona Prueba'), '2000-01-01'::timestamptz,
  'personal: registrado_en lo pone la base');
select is((select registrado_por from proveedores where nombre = 'Prov Prueba'),
  '00000000-0000-0000-0000-0000000000d1'::uuid, 'proveedores: registrado_por es quien inserta');
select login_como('coord@test');
update directorio_personal set registrado_por = '00000000-0000-0000-0000-0000000000e1', puesto = 'Jefe'
 where nombre = 'Persona Prueba';
reset role;
select is((select registrado_por from directorio_personal where nombre = 'Persona Prueba'),
  '00000000-0000-0000-0000-0000000000d1'::uuid, 'registrado_por no se reescribe al editar');

-- search_path fijo en todas las funciones propias.
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname in ('bitacora_inmutable', 'sesion_2fa') and p.proconfig is null), 0,
  'funciones sin search_path fijo: ninguna');

select * from finish();
rollback;
