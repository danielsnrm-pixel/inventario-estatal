-- Datos mínimos para pruebas locales. No usar en producción.
insert into oficinas_regionales(nombre) values ('Centro'), ('Huasteca Norte');
insert into unidades(clues,nombre,tipo,oficina_id,es_hospital) values
 ('SLTEST000001','Hospital de Prueba A','Hospital General',(select id from oficinas_regionales where nombre='Centro'),true),
 ('SLTEST000002','Centro de Salud Prueba B','Centro de Salud',(select id from oficinas_regionales where nombre='Centro'),false),
 ('SLTEST000003','Hospital de Prueba C','Hospital Comunitario',(select id from oficinas_regionales where nombre='Huasteca Norte'),true);
insert into cat_cnis(clave,nombre,tipo_bien,nivel_tecnologico,criticidad,costo_referencia) values
 ('531.001','Ventilador volumétrico','Equipo médico','alta',1,850000),
 ('531.002','Monitor de signos vitales','Equipo médico','mediana',2,120000),
 ('531.003','Desfibrilador','Equipo médico','mediana',1,180000),
 ('531.004','Báscula con estadímetro','Equipo médico','baja',3,9000),
 ('531.005','Refrigerador para vacunas','Red de frío','mediana',1,95000);
insert into areas(nombre) values ('Urgencias'),('Terapia intensiva'),('Consulta externa'),('Inmunizaciones');
insert into auth.users(id,email) values
 ('00000000-0000-0000-0000-0000000000a1','unidad.a@test'),
 ('00000000-0000-0000-0000-0000000000b1','unidad.b@test'),
 ('00000000-0000-0000-0000-0000000000c1','unidad.c@test'),
 ('00000000-0000-0000-0000-0000000000d1','regional.centro@test'),
 ('00000000-0000-0000-0000-0000000000e1','coord@test'),
 ('00000000-0000-0000-0000-0000000000f1','admin@test'),
 ('00000000-0000-0000-0000-000000000099','inactivo@test');
insert into perfiles(user_id,nombre,nivel,clues,oficina_id,activo) values
 ('00000000-0000-0000-0000-0000000000a1','Usuario Unidad A','unidad','SLTEST000001',null,true),
 ('00000000-0000-0000-0000-0000000000b1','Usuario Unidad B','unidad','SLTEST000002',null,true),
 ('00000000-0000-0000-0000-0000000000c1','Usuario Unidad C','unidad','SLTEST000003',null,true),
 ('00000000-0000-0000-0000-0000000000d1','Oficina Centro','oficina_regional',null,(select id from oficinas_regionales where nombre='Centro'),true),
 ('00000000-0000-0000-0000-0000000000e1','Coordinación','coordinacion',null,null,true),
 ('00000000-0000-0000-0000-0000000000f1','Administrador','admin',null,null,true),
 ('00000000-0000-0000-0000-000000000099','Inactivo','unidad','SLTEST000001',null,false);
