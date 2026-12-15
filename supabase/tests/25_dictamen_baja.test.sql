begin;
select plan(16);

select login_como('unidad.a@test');
select solicitar_baja((select id from equipos where serie='A-MON-1'), 'Pantalla rota');

-- La unidad elabora el dictamen formato B
select lives_ok($$select guardar_dictamen((select id from solicitudes_baja limit 1),
  '{"formato":"B","diagnostico":"Panel dañado","resultado":"procede"}')$$, 'la unidad llena el dictamen formato B');
select is((select estado::text from solicitudes_baja limit 1), 'en_dictamen', 'pasa a "en dictamen"');

-- O sube el dictamen de un proveedor (archivo en la carpeta privada "bajas/<solicitud>/")
insert into storage.objects(bucket_id, name) select 'bajas', id || '/dictamen/proveedor.pdf' from solicitudes_baja limit 1;
select is((select count(*)::int from storage.objects where bucket_id='bajas'), 1, 'la unidad sube el archivo de su solicitud');
select throws_ok($$insert into storage.objects(bucket_id, name) values ('bajas', '999999/dictamen/x.pdf')$$,
  '42501', null, 'no sube archivos a una solicitud que no existe o no es suya');
select throws_ok($$select adjuntar_dictamen((select id from solicitudes_baja limit 1), '999/dictamen/x.pdf', 'x.pdf')$$,
  'P0001', 'El archivo no corresponde a esta solicitud', 'la ruta debe ser de la solicitud');
select lives_ok($$select adjuntar_dictamen((select id from solicitudes_baja limit 1), (select id from solicitudes_baja limit 1) || '/dictamen/proveedor.pdf', 'proveedor.pdf')$$,
  'adjunta el dictamen del proveedor');
select is((select archivo_nombre from solicitudes_baja limit 1), 'proveedor.pdf', 'queda el nombre del archivo');
select lives_ok($$select avanzar_baja((select id from solicitudes_baja limit 1), 'en_revision', null)$$, 'la unidad lo envía a revisión');

-- Pedir la cancelación
select throws_ok($$select pedir_cancelacion_baja((select id from solicitudes_baja limit 1), ' ')$$,
  'P0001', 'Escriba por qué pide la cancelación', 'la cancelación pide motivo');
select lives_ok($$select pedir_cancelacion_baja((select id from solicitudes_baja limit 1), 'El proveedor lo reparó')$$, 'la unidad pide la cancelación');
select ok((select cancelacion_pedida_en is not null from solicitudes_baja limit 1), 'queda marcada la petición');
select is((select cancelacion_pedida_por_nombre from solicitudes_baja limit 1), 'Usuario Unidad A', 'con quién la pidió');
select alike((select nota from solicitudes_baja_pasos order by id desc limit 1), 'Pidió la cancelación:%', 'y queda en el historial');

reset role; select login_como('unidad.b@test');
select is((select count(*)::int from storage.objects where bucket_id='bajas'), 0, 'otra unidad no ve el archivo');
reset role; select login_como('coord@test');
select is((select count(*)::int from storage.objects where bucket_id='bajas'), 1, 'Coordinación sí');
select lives_ok($$select avanzar_baja((select id from solicitudes_baja limit 1), 'cancelada', 'Se confirma: reparado')$$, 'Coordinación confirma la cancelación');

select * from finish();
rollback;
