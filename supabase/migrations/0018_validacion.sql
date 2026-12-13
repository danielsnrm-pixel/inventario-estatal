-- Herramientas: visitas de validación de inventario por muestreo (con internet; sin conexión queda para después).
-- Coordinación y administrador planean las visitas, eligen el porcentaje y registran el recorrido.
-- La unidad y su oficina regional ven el resultado solo cuando la visita se cierra (no ven la muestra antes).
create type estado_visita as enum ('en_curso', 'cerrada');
create type resultado_validacion as enum ('pendiente', 'encontrado', 'no_localizado');
create sequence folio_visita_seq;

create table visitas_validacion (
  id bigint generated always as identity primary key,
  folio text not null unique default 'VV-' || lpad(nextval('folio_visita_seq')::text, 5, '0'),
  clues text not null references unidades(clues),
  fecha date not null,
  porcentaje numeric not null check (porcentaje > 0 and porcentaje <= 100),
  estado estado_visita not null default 'en_curso',
  observaciones text,
  creada_por uuid not null,
  creada_por_nombre text not null,
  creada_en timestamptz not null default now(),
  cerrada_en timestamptz
);
create index visitas_validacion_clues_idx on visitas_validacion(clues);
-- Una visita abierta por unidad a la vez.
create unique index visita_abierta_unica on visitas_validacion(clues) where estado = 'en_curso';

create table visita_equipos (
  visita_id bigint not null references visitas_validacion(id),
  equipo_id bigint not null references equipos(id),
  -- Copia de cómo estaba el equipo al sortear la muestra, para comparar con lo encontrado.
  estado_registrado estado_funcional not null,
  area_registrada int references areas(id),
  resultado resultado_validacion not null default 'pendiente',
  estado_encontrado estado_funcional,
  area_encontrada int references areas(id),
  foto text,
  nota text,
  validado_por_nombre text,
  validado_en timestamptz,
  primary key (visita_id, equipo_id),
  check (resultado <> 'encontrado' or (estado_encontrado is not null and foto is not null))
);

-- Equipos que aparecen en el recorrido y no están en el inventario: quedan pendientes de alta.
create table visita_sobrantes (
  id bigint generated always as identity primary key,
  visita_id bigint not null references visitas_validacion(id),
  nombre text not null check (trim(nombre) <> ''),
  marca text, modelo text, serie text,
  area_id int references areas(id),
  estado estado_funcional not null,
  foto text not null,
  nota text,
  registrado_por_nombre text not null,
  registrado_en timestamptz not null default now(),
  folio_alta text
);

alter table visitas_validacion enable row level security;
alter table visita_equipos enable row level security;
alter table visita_sobrantes enable row level security;
revoke all on visitas_validacion, visita_equipos, visita_sobrantes from anon;
revoke insert, update, delete, truncate on visitas_validacion, visita_equipos, visita_sobrantes from authenticated;
grant select on visitas_validacion, visita_equipos, visita_sobrantes to authenticated;

create or replace function puede_ver_visita(p_visita_id bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select es_central() or exists (select 1 from visitas_validacion v
    where v.id = p_visita_id and v.estado = 'cerrada' and puede_ver_clues(v.clues)) $$;

create policy leer on visitas_validacion for select to authenticated using (puede_ver_visita(id));
create policy leer on visita_equipos for select to authenticated using (puede_ver_visita(visita_id));
create policy leer on visita_sobrantes for select to authenticated using (puede_ver_visita(visita_id));

create trigger visitas_validacion_bitacora after insert or update on visitas_validacion
  for each row execute function registrar_bitacora('id', 'con_clues');
create trigger visita_equipos_bitacora after update on visita_equipos
  for each row execute function registrar_bitacora('equipo_id', 'sin_clues');
create trigger visita_sobrantes_bitacora after insert or update on visita_sobrantes
  for each row execute function registrar_bitacora('id', 'sin_clues');

-- Peso de cada equipo en el sorteo: más probable mientras más crítico, más alta su tecnología y mayor su costo.
-- Criticidad 1/2/3 → 3/2/1; nivel alta/mediana/mediana-baja/baja → 3/2/1.5/1; costo: 1 hasta 10 mil, 2 a 100 mil, 3 a un millón…
create or replace function peso_validacion(p_criticidad smallint, p_nivel nivel_tec, p_costo numeric) returns numeric
language sql immutable as $$
  select (case p_criticidad when 1 then 3 when 2 then 2 else 1 end)
       * (case p_nivel when 'alta' then 3 when 'mediana' then 2 when 'mediana_baja' then 1.5 else 1 end)
       * greatest(1, coalesce(log(10, nullif(p_costo, 0)) - 3, 1)) $$;

create or replace function crear_visita(p_clues text, p_fecha date, p_porcentaje numeric)
returns bigint language plpgsql security definer set search_path = public as $$
declare v_id bigint; v_total int; v_n int;
begin
  if not es_central() then raise exception 'Solo Coordinación o administrador planean visitas'; end if;
  if p_porcentaje is null or p_porcentaje <= 0 or p_porcentaje > 100 then raise exception 'El porcentaje debe estar entre 1 y 100'; end if;
  select count(*) into v_total from equipos where clues = p_clues and estado_registro = 'activo';
  if v_total = 0 then raise exception 'La unidad no tiene equipos activos'; end if;
  if exists (select 1 from visitas_validacion where clues = p_clues and estado = 'en_curso') then
    raise exception 'La unidad ya tiene una visita en curso';
  end if;
  v_n := ceil(v_total * p_porcentaje / 100.0);
  insert into visitas_validacion(clues, fecha, porcentaje, creada_por, creada_por_nombre)
  values (p_clues, coalesce(p_fecha, current_date), p_porcentaje, auth.uid(), mi_nombre()) returning id into v_id;
  -- Muestreo ponderado sin reemplazo (Efraimidis–Spirakis): orden por random()^(1/peso).
  insert into visita_equipos(visita_id, equipo_id, estado_registrado, area_registrada)
  select v_id, e.id, e.estado, e.area_id
  from equipos e left join equipo_costos c on c.equipo_id = e.id
  left join cnis_costos cc on cc.clave = e.cnis_clave
  where e.clues = p_clues and e.estado_registro = 'activo'
  order by power(random(), 1.0 / peso_validacion(e.criticidad, e.nivel_tecnologico, coalesce(c.costo, cc.costo_referencia))) desc
  limit v_n;
  return v_id;
end $$;

create or replace function visita_en_curso(p_visita_id bigint) returns visitas_validacion
language plpgsql stable security definer set search_path = public as $$
declare v visitas_validacion;
begin
  if not es_central() then raise exception 'Solo Coordinación o administrador registran la validación'; end if;
  select * into v from visitas_validacion where id = p_visita_id;
  if v.id is null then raise exception 'La visita no existe'; end if;
  if v.estado <> 'en_curso' then raise exception 'La visita ya está cerrada'; end if;
  return v;
end $$;

create or replace function validar_equipo(p_visita_id bigint, p_equipo_id bigint, p_resultado resultado_validacion,
  p_estado estado_funcional, p_area_id int, p_foto text, p_nota text)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform visita_en_curso(p_visita_id);
  if p_resultado = 'encontrado' and (p_estado is null or coalesce(p_foto, '') = '') then
    raise exception 'Para marcarlo como encontrado indique su estado y tome la foto';
  end if;
  if p_foto is not null and p_foto not like p_visita_id || '/%' then raise exception 'Foto inválida'; end if;
  update visita_equipos set resultado = p_resultado,
    estado_encontrado = case when p_resultado = 'encontrado' then p_estado end,
    area_encontrada = case when p_resultado = 'encontrado' then p_area_id end,
    foto = case when p_resultado = 'encontrado' then p_foto end,
    nota = nullif(trim(p_nota), ''),
    validado_por_nombre = case when p_resultado = 'pendiente' then null else mi_nombre() end,
    validado_en = case when p_resultado = 'pendiente' then null else now() end
  where visita_id = p_visita_id and equipo_id = p_equipo_id;
  if not found then raise exception 'El equipo no está en la muestra de esta visita'; end if;
end $$;

create or replace function registrar_sobrante(p_visita_id bigint, p_nombre text, p_marca text, p_modelo text, p_serie text,
  p_area_id int, p_estado estado_funcional, p_foto text, p_nota text)
returns bigint language plpgsql security definer set search_path = public as $$
declare v_id bigint;
begin
  perform visita_en_curso(p_visita_id);
  if coalesce(p_foto, '') = '' or p_foto not like p_visita_id || '/%' then raise exception 'Tome la foto del equipo'; end if;
  insert into visita_sobrantes(visita_id, nombre, marca, modelo, serie, area_id, estado, foto, nota, registrado_por_nombre)
  values (p_visita_id, trim(p_nombre), nullif(trim(p_marca), ''), nullif(trim(p_modelo), ''), nullif(trim(p_serie), ''),
          p_area_id, p_estado, p_foto, nullif(trim(p_nota), ''), mi_nombre())
  returning id into v_id;
  return v_id;
end $$;

-- Cierra la visita: lo pendiente cuenta como no localizado y el estado y área encontrados pasan al inventario
-- (la bitácora registra cada cambio como "validación").
create or replace function cerrar_visita(p_visita_id bigint, p_observaciones text)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform visita_en_curso(p_visita_id);
  update visita_equipos set resultado = 'no_localizado', validado_por_nombre = mi_nombre(), validado_en = now()
  where visita_id = p_visita_id and resultado = 'pendiente';
  perform set_config('app.accion', 'validacion', true);
  update equipos e set estado = ve.estado_encontrado, area_id = coalesce(ve.area_encontrada, e.area_id)
  from visita_equipos ve
  where ve.visita_id = p_visita_id and ve.equipo_id = e.id and ve.resultado = 'encontrado'
    and (e.estado is distinct from ve.estado_encontrado or (ve.area_encontrada is not null and e.area_id is distinct from ve.area_encontrada));
  perform set_config('app.accion', '', true);
  update visitas_validacion set estado = 'cerrada', cerrada_en = now(), observaciones = nullif(trim(p_observaciones), '')
  where id = p_visita_id;
end $$;

-- Coordinación da de alta un sobrante como equipo nuevo de la unidad.
create or replace function alta_de_sobrante(p_sobrante_id bigint)
returns text language plpgsql security definer set search_path = public as $$
declare s visita_sobrantes; v_clues text; v_folio text;
begin
  if not es_central() then raise exception 'Solo Coordinación o administrador'; end if;
  select * into s from visita_sobrantes where id = p_sobrante_id for update;
  if s.id is null then raise exception 'El registro no existe'; end if;
  if s.folio_alta is not null then raise exception 'Ya se dio de alta con el folio %', s.folio_alta; end if;
  select clues into v_clues from visitas_validacion where id = s.visita_id;
  v_folio := dar_alta_equipo(v_clues, s.nombre, s.marca, s.modelo, s.serie, null, s.area_id, s.estado, null);
  update visita_sobrantes set folio_alta = v_folio where id = p_sobrante_id;
  return v_folio;
end $$;

alter table bitacora drop constraint bitacora_accion_check;
alter table bitacora add constraint bitacora_accion_check check (accion in ('alta','modificacion','baja','reversion_baja','importacion',
  'cambio_autorizado','solicitud','prestamo','devolucion','reasignacion','permiso_altas','validacion'));

-- Fotos: carpeta privada "validacion/<visita>/…". Suben Coordinación y administrador durante la visita;
-- la unidad y su región las ven cuando la visita se cierra. Nadie las borra desde la app.
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('validacion', 'validacion', false, 3145728, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;
create policy validacion_subir on storage.objects for insert to authenticated
  with check (bucket_id = 'validacion' and es_central()
    and exists (select 1 from visitas_validacion v where v.id::text = (storage.foldername(name))[1] and v.estado = 'en_curso'));
create policy validacion_ver on storage.objects for select to authenticated
  using (bucket_id = 'validacion' and exists (select 1 from visitas_validacion v
    where v.id::text = (storage.foldername(name))[1] and puede_ver_visita(v.id)));

revoke execute on function puede_ver_visita, peso_validacion, crear_visita, visita_en_curso, validar_equipo,
  registrar_sobrante, cerrar_visita, alta_de_sobrante from public, anon;
grant execute on function puede_ver_visita, peso_validacion, crear_visita, visita_en_curso, validar_equipo,
  registrar_sobrante, cerrar_visita, alta_de_sobrante to authenticated;
