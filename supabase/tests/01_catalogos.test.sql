begin;
select plan(6);
select has_table('public','oficinas_regionales','tabla oficinas_regionales');
select has_table('public','unidades','tabla unidades');
select has_table('public','cat_cnis','tabla cat_cnis');
select has_table('public','areas','tabla areas');
select throws_ok($$insert into cat_cnis(clave,nombre,nivel_tecnologico,criticidad) values ('X.1','X','alta',4)$$,
  '23514', null, 'criticidad fuera de 1..3 se rechaza');
select is((select oficina_id from unidades where clues='SLTEST000003'),
  (select id from oficinas_regionales where nombre='Huasteca Norte'), 'unidad ligada a su oficina');
select * from finish();
rollback;
