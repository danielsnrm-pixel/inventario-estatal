begin;
select plan(24);

-- Carga de datos de ejemplo como administrador.
select login_como('admin@test');
insert into directorio_personal(clues, nombre, puesto, telefono, correo) values
 ('SLTEST000001', 'Ana Pérez', 'Jefa de conservación', '444 100 0001', 'ana@test.mx'),
 ('SLTEST000003', 'Luis Gómez', 'Director', '481 100 0003', 'luis@test.mx');
insert into proveedores(nombre, contacto, telefono, correo, servicio) values
 ('Biomédica del Centro', 'Carlos', '444 200 0000', 'ventas@bio.mx', 'Mantenimiento de ventiladores');
select is((select count(*)::int from directorio_personal), 2, 'admin ve todo el directorio de personal');
select throws_ok($$insert into directorio_personal(clues, nombre, correo) values ('SLTEST000001', 'X', 'no-es-correo')$$,
  '23514', null, 'correo inválido se rechaza');
select throws_ok($$insert into proveedores(nombre, servicio) values ('Sin servicio', ' ')$$, '23514', null, 'proveedor sin servicio se rechaza');

-- Oficina regional: solo su región, puede cargar y corregir.
reset role; select login_como('regional.centro@test');
select is((select count(*)::int from directorio_personal), 1, 'regional ve solo el personal de su región');
select lives_ok($$insert into directorio_personal(clues, nombre, puesto) values ('SLTEST000002', 'Rosa Díaz', 'Enfermera jefa')$$, 'regional carga personal de su región');
select throws_ok($$insert into directorio_personal(clues, nombre) values ('SLTEST000003', 'Fuera')$$, '42501', null, 'regional no carga personal de otra región');
update directorio_personal set telefono = '000' where nombre = 'Luis Gómez';
reset role; select login_como('admin@test');
select is((select telefono from directorio_personal where nombre = 'Luis Gómez'), '481 100 0003', 'regional no modifica personal de otra región');
reset role; select login_como('regional.centro@test');
update directorio_personal set activo = false where nombre = 'Rosa Díaz';
select is((select activo from directorio_personal where nombre = 'Rosa Díaz'), false, 'regional da de baja (inactivo) a su personal');
select throws_ok($$delete from directorio_personal$$, '42501', null, 'nadie borra del directorio');
select is((select count(*)::int from proveedores), 1, 'regional consulta proveedores');
select lives_ok($$insert into proveedores(nombre, telefono, servicio) values ('Rayos X SLP', '444 300 0000', 'Imagenología')$$, 'regional carga proveedores');
select lives_ok($$update proveedores set correo = 'contacto@rx.mx' where nombre = 'Rayos X SLP'$$, 'regional corrige proveedores');

-- Coordinación: todo el estado.
reset role; select login_como('coord@test');
select is((select count(*)::int from directorio_personal), 3, 'coordinación ve todo el personal');
select lives_ok($$insert into directorio_personal(clues, nombre) values ('SLTEST000003', 'Mario Ruiz')$$, 'coordinación carga en cualquier unidad');
select is((select count(*)::int from proveedores), 2, 'coordinación ve todos los proveedores');

-- Unidad: no ve ni carga directorios.
reset role; select login_como('unidad.a@test');
select is((select count(*)::int from directorio_personal), 0, 'unidad no ve el directorio de personal');
select is((select count(*)::int from proveedores), 0, 'unidad no ve proveedores');
select throws_ok($$insert into proveedores(nombre, servicio) values ('X', 'Y')$$, '42501', null, 'unidad no carga proveedores');

-- Bitácora: solo el administrador.
select is((select count(*)::int from bitacora), 0, 'unidad no ve la bitácora');
reset role; select login_como('regional.centro@test');
select is((select count(*)::int from bitacora), 0, 'regional no ve la bitácora');
reset role; select login_como('coord@test');
select is((select count(*)::int from bitacora), 0, 'coordinación no ve la bitácora');
reset role; select login_como('admin@test');
select ok((select count(*)::int from bitacora) > 0, 'el administrador ve la bitácora');
select ok(exists(select 1 from bitacora where tabla = 'directorio_personal' and dato = 'activo'), 'cambios del directorio en bitácora');
select ok(exists(select 1 from bitacora where tabla = 'proveedores' and dato = 'correo'), 'cambios de proveedores en bitácora');

select * from finish();
rollback;
