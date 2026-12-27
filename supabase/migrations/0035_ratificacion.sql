-- Ratificación de inventarios por las unidades (Daniel, 27 dic 2026).
-- La Coordinación abre la ratificación de una unidad con fecha límite. La unidad revisa área por área: corrige lo que
-- no coincide, marca lo que no está, reporta lo que falta y ratifica el área; lo no observado queda confirmado.
-- Con todas las áreas listas ratifica el inventario: se guarda una copia fija y se emite la constancia (folio RI-…).
-- Nada de esto elimina equipos: lo no localizado y lo faltante lo resuelve la Coordinación.
create type estado_ratificacion as enum ('abierta', 'ratificada', 'sustituida', 'cancelada');
create type resultado_ratificacion as enum ('pendiente', 'confirmado', 'no_localizado');
create sequence folio_ratificacion_seq;

create table ratificaciones (
  id bigint generated always as identity primary key,
  folio text not null unique default 'RI-' || lpad(nextval('folio_ratificacion_seq')::text, 5, '0'),
  clues text not null references unidades(clues),
  periodo text not null check (trim(periodo) <> ''),
  fecha_limite date not null,
  estado estado_ratificacion not null default 'abierta',
  abierta_por uuid not null,
  abierta_por_nombre text not null,
  abierta_en timestamptz not null default now(),
  ratificada_por uuid,
  ratificada_por_nombre text,
  ratificada_en timestamptz,
  director text,
  -- Totales de la constancia: no cambian aunque después cambie el inventario.
  total_equipos int, total_confirmados int, total_no_localizados int, total_faltantes int,
  -- Por qué se reabrió o canceló, y a cuál sustituye.
  motivo text,
  sustituye_a bigint references ratificaciones(id),
  check (estado not in ('ratificada', 'sustituida') or ratificada_en is not null)
);
create index ratificaciones_clues_idx on ratificaciones(clues);
create unique index ratificacion_abierta_unica on ratificaciones(clues) where estado = 'abierta';

-- area_id 0 = equipos sin área asignada.
create table ratificacion_areas (
  ratificacion_id bigint not null references ratificaciones(id),
  area_id int not null,
  ratificada_por_nombre text,
  ratificada_en timestamptz,
  primary key (ratificacion_id, area_id)
);

create table ratificacion_equipos (
  ratificacion_id bigint not null references ratificaciones(id),
  equipo_id bigint not null references equipos(id),
  resultado resultado_ratificacion not null,
  nota text,
  marcado_por_nombre text not null,
  marcado_en timestamptz not null default now(),
  -- Copia del equipo al emitir la constancia.
  copia jsonb,
  -- Lo que decidió la Coordinación sobre un equipo no localizado.
  resolucion text check (resolucion in ('eliminado', 'localizado')),
  resolucion_nota text,
  resuelto_por_nombre text,
  resuelto_en timestamptz,
  primary key (ratificacion_id, equipo_id)
);
create index ratificacion_equipos_equipo_idx on ratificacion_equipos(equipo_id);

create table ratificacion_faltantes (
  id bigint generated always as identity primary key,
  ratificacion_id bigint not null references ratificaciones(id),
  nombre text not null check (trim(nombre) <> ''),
  marca text, modelo text, serie text, num_inventario text,
  area_id int references areas(id),
  estado estado_funcional not null check (estado <> 'por_verificar'),
  nota text,
  registrado_por_nombre text not null,
  registrado_en timestamptz not null default now(),
  folio_alta text,
  descartado_en timestamptz,
  resolucion_nota text,
  resuelto_por_nombre text,
  check (folio_alta is null or descartado_en is null)
);
create index ratificacion_faltantes_idx on ratificacion_faltantes(ratificacion_id);

alter table ratificaciones enable row level security;
alter table ratificacion_areas enable row level security;
alter table ratificacion_equipos enable row level security;
alter table ratificacion_faltantes enable row level security;
revoke all on ratificaciones, ratificacion_areas, ratificacion_equipos, ratificacion_faltantes from anon, authenticated;
grant select on ratificaciones, ratificacion_areas, ratificacion_equipos, ratificacion_faltantes to authenticated;
select ocultar_columnas('ratificaciones', array['abierta_por', 'ratificada_por']);

create policy leer on ratificaciones for select to authenticated using (
  (select es_central()) or clues = (select mi_clues())
  or clues in (select u.clues from unidades u where u.oficina_id = (select mi_oficina())));
-- Las demás siguen a su ratificación (la subconsulta ya viene filtrada por la política de arriba).
create policy leer on ratificacion_areas for select to authenticated using (ratificacion_id in (select id from ratificaciones));
create policy leer on ratificacion_equipos for select to authenticated using (ratificacion_id in (select id from ratificaciones));
create policy leer on ratificacion_faltantes for select to authenticated using (ratificacion_id in (select id from ratificaciones));

create trigger ratificaciones_bitacora after insert or update on ratificaciones
  for each row execute function registrar_bitacora('id', 'con_clues');
create trigger ratificacion_areas_bitacora after insert or update on ratificacion_areas
  for each row execute function registrar_bitacora('ratificacion_id', 'sin_clues');
create trigger ratificacion_faltantes_bitacora after insert or update on ratificacion_faltantes
  for each row execute function registrar_bitacora('id', 'sin_clues');
-- Por equipo solo se anota lo no localizado y su resolución: lo confirmado ya queda en el renglón del área.
create trigger ratificacion_equipos_bitacora_alta after insert on ratificacion_equipos
  for each row when (new.resultado = 'no_localizado') execute function registrar_bitacora('equipo_id', 'sin_clues');
create trigger ratificacion_equipos_bitacora after update of resultado, resolucion on ratificacion_equipos
  for each row when (old.resultado = 'no_localizado' or new.resultado = 'no_localizado')
  execute function registrar_bitacora('equipo_id', 'sin_clues');

-- ---------- Coordinación: abrir, mover la fecha, cancelar, reabrir ----------
create or replace function abrir_ratificacion(p_clues text[], p_periodo text, p_fecha_limite date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_abiertas int; v_pedidas int;
begin
  if not es_central() then raise exception 'Solo Coordinación o administrador abren la ratificación'; end if;
  if coalesce(trim(p_periodo), '') = '' then raise exception 'Escriba el periodo'; end if;
  if p_fecha_limite is null or p_fecha_limite < (now() at time zone 'America/Mexico_City')::date then
    raise exception 'La fecha límite debe ser de hoy en adelante';
  end if;
  select count(distinct c) into v_pedidas from unnest(p_clues) c;
  if v_pedidas = 0 then raise exception 'Elija al menos una unidad'; end if;
  insert into ratificaciones(clues, periodo, fecha_limite, abierta_por, abierta_por_nombre)
  select u.clues, trim(p_periodo), p_fecha_limite, auth.uid(), mi_nombre()
  from unidades u
  where u.clues = any (p_clues)
    and exists (select 1 from equipos e where e.clues = u.clues and e.estado_registro = 'activo')
  on conflict (clues) where estado = 'abierta' do nothing;
  get diagnostics v_abiertas = row_count;
  -- Se omiten las que ya la tienen abierta y las que no tienen equipos.
  return jsonb_build_object('abiertas', v_abiertas, 'omitidas', v_pedidas - v_abiertas);
end $$;

create or replace function cambiar_limite_ratificacion(p_id bigint, p_fecha_limite date)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not es_central() then raise exception 'Solo Coordinación o administrador cambian la fecha límite'; end if;
  if p_fecha_limite is null then raise exception 'Escriba la fecha límite'; end if;
  update ratificaciones set fecha_limite = p_fecha_limite where id = p_id and estado = 'abierta';
  if not found then raise exception 'La ratificación no está abierta'; end if;
end $$;

create or replace function cancelar_ratificacion(p_id bigint, p_motivo text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not es_central() then raise exception 'Solo Coordinación o administrador cancelan la ratificación'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Escriba el motivo'; end if;
  update ratificaciones set estado = 'cancelada', motivo = trim(p_motivo) where id = p_id and estado = 'abierta';
  if not found then raise exception 'La ratificación no está abierta'; end if;
end $$;

-- La constancia emitida no se toca: queda como sustituida y se abre otra que conserva lo ya revisado.
create or replace function reabrir_ratificacion(p_id bigint, p_motivo text, p_fecha_limite date)
returns bigint language plpgsql security definer set search_path = public as $$
declare r ratificaciones; v_id bigint;
begin
  if not es_central() then raise exception 'Solo Coordinación o administrador reabren una ratificación'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Escriba el motivo'; end if;
  if p_fecha_limite is null then raise exception 'Escriba la fecha límite'; end if;
  select * into r from ratificaciones where id = p_id for update;
  if r.id is null or r.estado <> 'ratificada' then raise exception 'Solo se reabre una ratificación terminada'; end if;
  if exists (select 1 from ratificaciones where clues = r.clues and (estado = 'abierta' or (estado = 'ratificada' and id > r.id))) then
    raise exception 'La unidad ya tiene una ratificación más reciente';
  end if;
  update ratificaciones set estado = 'sustituida', motivo = trim(p_motivo) where id = p_id;
  insert into ratificaciones(clues, periodo, fecha_limite, abierta_por, abierta_por_nombre, sustituye_a)
  values (r.clues, r.periodo, p_fecha_limite, auth.uid(), mi_nombre(), r.id) returning id into v_id;
  insert into ratificacion_areas select v_id, area_id, ratificada_por_nombre, ratificada_en from ratificacion_areas where ratificacion_id = p_id;
  -- Lo que la Coordinación ya resolvió como localizado se da por confirmado.
  insert into ratificacion_equipos(ratificacion_id, equipo_id, resultado, nota, marcado_por_nombre, marcado_en)
  select v_id, re.equipo_id, case when re.resolucion = 'localizado' then 'confirmado' else re.resultado end, re.nota, re.marcado_por_nombre, re.marcado_en
  from ratificacion_equipos re join equipos e on e.id = re.equipo_id
  where re.ratificacion_id = p_id and e.clues = r.clues and e.estado_registro = 'activo';
  -- Los faltantes sin resolver pasan a la nueva, para resolverlos una sola vez.
  insert into ratificacion_faltantes(ratificacion_id, nombre, marca, modelo, serie, num_inventario, area_id, estado, nota, registrado_por_nombre, registrado_en)
  select v_id, nombre, marca, modelo, serie, num_inventario, area_id, estado, nota, registrado_por_nombre, registrado_en
  from ratificacion_faltantes where ratificacion_id = p_id and folio_alta is null and descartado_en is null;
  return v_id;
end $$;

-- ---------- Unidad: revisar, ratificar ----------
-- Bloquea la ratificación mientras se escribe, para que dos personas de la unidad no se crucen.
create or replace function ratificacion_de_mi_unidad(p_id bigint) returns ratificaciones
language plpgsql security definer set search_path = public as $$
declare r ratificaciones;
begin
  select * into r from ratificaciones where id = p_id for update;
  if r.id is null or mi_nivel() is distinct from 'unidad' or r.clues is distinct from mi_clues() then
    raise exception 'Solo la unidad ratifica su inventario';
  end if;
  if r.estado <> 'abierta' then raise exception 'La ratificación ya no está abierta'; end if;
  return r;
end $$;

create or replace function marcar_no_localizado(p_id bigint, p_equipo_id bigint, p_no_localizado boolean, p_nota text)
returns void language plpgsql security definer set search_path = public as $$
declare r ratificaciones; e equipos;
begin
  r := ratificacion_de_mi_unidad(p_id);
  select * into e from equipos where id = p_equipo_id and clues = r.clues and estado_registro = 'activo';
  if e.id is null then raise exception 'El equipo no está en el inventario de su unidad'; end if;
  -- Lo ya confirmado se cambia reabriendo el área; un equipo que llegó después a un área ratificada sí se puede marcar.
  if exists (select 1 from ratificacion_areas where ratificacion_id = p_id and area_id = coalesce(e.area_id, 0) and ratificada_en is not null)
     and exists (select 1 from ratificacion_equipos where ratificacion_id = p_id and equipo_id = p_equipo_id and resultado = 'confirmado') then
    raise exception 'El área ya está ratificada; reábrala para cambiarla';
  end if;
  insert into ratificacion_equipos(ratificacion_id, equipo_id, resultado, nota, marcado_por_nombre)
  values (p_id, p_equipo_id, case when p_no_localizado then 'no_localizado' else 'pendiente' end::resultado_ratificacion,
          nullif(trim(p_nota), ''), mi_nombre())
  on conflict (ratificacion_id, equipo_id) do update
    set resultado = excluded.resultado, nota = excluded.nota, marcado_por_nombre = excluded.marcado_por_nombre, marcado_en = now();
end $$;

-- p_equipos: los equipos que el usuario tuvo a la vista. Si entró otro mientras tanto, no se confirma sin verlo.
create or replace function ratificar_area(p_id bigint, p_area_id int, p_equipos bigint[])
returns int language plpgsql security definer set search_path = public as $$
declare r ratificaciones; v_n int; v_pend bigint[];
begin
  r := ratificacion_de_mi_unidad(p_id);
  -- Se bloquean los equipos por confirmar: nadie los cambia entre la revisión y la confirmación.
  select coalesce(array_agg(x.id), '{}'), count(*) filter (where x.estado = 'por_verificar') into v_pend, v_n
  from (select e.id, e.estado from equipos e
    where e.clues = r.clues and e.estado_registro = 'activo' and coalesce(e.area_id, 0) = p_area_id
      and not exists (select 1 from ratificacion_equipos re where re.ratificacion_id = p_id and re.equipo_id = e.id and re.resultado <> 'pendiente')
    for update of e) x;
  if not exists (select 1 from equipos e where e.clues = r.clues and e.estado_registro = 'activo' and coalesce(e.area_id, 0) = p_area_id) then
    raise exception 'El área no tiene equipos';
  end if;
  if not (v_pend <@ coalesce(p_equipos, '{}')) then
    raise exception 'La lista del área cambió; vuelva a revisarla antes de ratificar';
  end if;
  if v_n > 0 then raise exception 'Faltan % equipo(s) «Por verificar»: elija su estado o márquelos como no localizados', v_n; end if;
  insert into ratificacion_equipos(ratificacion_id, equipo_id, resultado, marcado_por_nombre)
  select p_id, id, 'confirmado', mi_nombre() from unnest(v_pend) as id
  on conflict (ratificacion_id, equipo_id) do update
    set resultado = 'confirmado', nota = null, marcado_por_nombre = excluded.marcado_por_nombre, marcado_en = now();
  get diagnostics v_n = row_count;
  insert into ratificacion_areas values (p_id, p_area_id, mi_nombre(), now())
  on conflict (ratificacion_id, area_id) do update set ratificada_por_nombre = excluded.ratificada_por_nombre, ratificada_en = excluded.ratificada_en;
  return v_n;
end $$;

create or replace function reabrir_area(p_id bigint, p_area_id int)
returns void language plpgsql security definer set search_path = public as $$
declare r ratificaciones;
begin
  r := ratificacion_de_mi_unidad(p_id);
  update ratificacion_areas set ratificada_en = null, ratificada_por_nombre = null
  where ratificacion_id = p_id and area_id = p_area_id and ratificada_en is not null;
  if not found then raise exception 'El área no está ratificada'; end if;
  update ratificacion_equipos re set resultado = 'pendiente' from equipos e
  where re.ratificacion_id = p_id and e.id = re.equipo_id and coalesce(e.area_id, 0) = p_area_id and re.resultado = 'confirmado';
end $$;

-- Un equipo que está en la unidad y no en la lista. Si la unidad tiene permiso de altas, entra de una vez;
-- si no, lo da de alta la Coordinación. Devuelve el folio del alta, o vacío si queda por resolver.
create or replace function reportar_faltante(p_id bigint, p_datos jsonb)
returns text language plpgsql security definer set search_path = public as $$
declare r ratificaciones; f ratificacion_faltantes;
begin
  r := ratificacion_de_mi_unidad(p_id);
  if coalesce(trim(p_datos ->> 'nombre'), '') = '' then raise exception 'Falta el nombre del equipo'; end if;
  insert into ratificacion_faltantes(ratificacion_id, nombre, marca, modelo, serie, num_inventario, area_id, estado, nota, registrado_por_nombre)
  values (p_id, trim(p_datos ->> 'nombre'), nullif(trim(p_datos ->> 'marca'), ''), nullif(trim(p_datos ->> 'modelo'), ''),
          nullif(trim(p_datos ->> 'serie'), ''), nullif(trim(p_datos ->> 'num_inventario'), ''), nullif(p_datos ->> 'area_id', '')::int,
          coalesce(nullif(p_datos ->> 'estado', ''), 'funcional')::estado_funcional, nullif(trim(p_datos ->> 'nota'), ''), mi_nombre())
  returning * into f;
  if (select puede_dar_altas from unidades where clues = r.clues) then return ingresar_faltante(f.id); end if;
  return null;
end $$;

-- Alta del faltante; en una ratificación abierta entra ya confirmado, porque la unidad lo reportó.
create or replace function ingresar_faltante(p_faltante_id bigint)
returns text language plpgsql security definer set search_path = public as $$
declare f ratificacion_faltantes; r ratificaciones; v_folio text;
begin
  select * into f from ratificacion_faltantes where id = p_faltante_id for update;
  if f.id is null then raise exception 'El registro no existe'; end if;
  if f.folio_alta is not null or f.descartado_en is not null then raise exception 'Este faltante ya se resolvió'; end if;
  select * into r from ratificaciones where id = f.ratificacion_id;
  v_folio := dar_alta_equipo(r.clues, f.nombre, f.marca, f.modelo, f.serie, f.num_inventario, f.area_id, f.estado, null);
  update ratificacion_faltantes set folio_alta = v_folio, resuelto_por_nombre = mi_nombre() where id = f.id;
  if r.estado = 'abierta' then
    insert into ratificacion_equipos(ratificacion_id, equipo_id, resultado, marcado_por_nombre)
    select r.id, e.id, 'confirmado', f.registrado_por_nombre from equipos e where e.folio = v_folio;
  end if;
  return v_folio;
end $$;

-- La unidad retira lo que reportó por error, mientras no se resuelva.
create or replace function retirar_faltante(p_faltante_id bigint)
returns void language plpgsql security definer set search_path = public as $$
declare f ratificacion_faltantes;
begin
  select * into f from ratificacion_faltantes where id = p_faltante_id;
  perform ratificacion_de_mi_unidad(f.ratificacion_id);
  update ratificacion_faltantes set descartado_en = now(), resuelto_por_nombre = mi_nombre(), resolucion_nota = 'Retirado por la unidad'
  where id = p_faltante_id and folio_alta is null and descartado_en is null;
  if not found then raise exception 'Este faltante ya se resolvió'; end if;
end $$;

create or replace function ratificar_inventario(p_id bigint, p_director text)
returns text language plpgsql security definer set search_path = public as $$
declare r ratificaciones; v_faltan int;
begin
  r := ratificacion_de_mi_unidad(p_id);
  if coalesce(trim(p_director), '') = '' then raise exception 'Escriba el nombre del director o responsable de la unidad'; end if;
  perform 1 from equipos where clues = r.clues and estado_registro = 'activo' for share;
  select count(*) into v_faltan from avance_ratificacion(p_id) a where not a.ratificada;
  if v_faltan > 0 then raise exception 'Faltan % área(s) por ratificar', v_faltan; end if;
  -- Copia fija de cada equipo tal como queda ratificado.
  update ratificacion_equipos re set copia = jsonb_build_object('folio', e.folio, 'nombre', coalesce(c.nombre, e.nombre_original),
      'cnis_clave', e.cnis_clave, 'marca', e.marca, 'modelo', e.modelo, 'serie', e.serie, 'num_inventario', e.num_inventario,
      'area', a.nombre, 'estado', e.estado, 'prestado_a', (select u.nombre from prestamos p join unidades u on u.clues = p.clues_destino
        where p.equipo_id = e.id and p.devuelto_en is null))
  from equipos e left join cat_cnis c on c.clave = e.cnis_clave left join areas a on a.id = e.area_id
  where re.ratificacion_id = p_id and e.id = re.equipo_id and e.clues = r.clues and e.estado_registro = 'activo';
  update ratificaciones set estado = 'ratificada', ratificada_por = auth.uid(), ratificada_por_nombre = mi_nombre(), ratificada_en = now(),
    director = trim(p_director),
    total_equipos = (select count(*) from ratificacion_equipos where ratificacion_id = p_id and copia is not null),
    total_confirmados = (select count(*) from ratificacion_equipos where ratificacion_id = p_id and copia is not null and resultado = 'confirmado'),
    total_no_localizados = (select count(*) from ratificacion_equipos where ratificacion_id = p_id and copia is not null and resultado = 'no_localizado'),
    total_faltantes = (select count(*) from ratificacion_faltantes where ratificacion_id = p_id and folio_alta is null and descartado_en is null)
  where id = p_id;
  return r.folio;
end $$;

-- ---------- Coordinación: resolver ----------
create or replace function resolver_no_localizado(p_id bigint, p_equipo_id bigint, p_resolucion text, p_nota text)
returns void language plpgsql security definer set search_path = public as $$
declare r ratificaciones; re ratificacion_equipos;
begin
  if not es_central() then raise exception 'Solo Coordinación o administrador resuelven los no localizados'; end if;
  if p_resolucion is null or p_resolucion not in ('eliminado', 'localizado') then raise exception 'Resolución inválida'; end if;
  if coalesce(trim(p_nota), '') = '' then raise exception 'Escriba el motivo'; end if;
  select * into r from ratificaciones where id = p_id for update;
  if r.estado is distinct from 'ratificada' then raise exception 'Se resuelve cuando la unidad termina de ratificar'; end if;
  select * into re from ratificacion_equipos where ratificacion_id = p_id and equipo_id = p_equipo_id;
  if re.resultado is distinct from 'no_localizado' then raise exception 'El equipo no está como no localizado'; end if;
  if re.resolucion is not null then raise exception 'Este equipo ya se resolvió'; end if;
  if p_resolucion = 'eliminado' then perform dar_baja(p_equipo_id, 'No localizado en la ratificación ' || r.folio || ': ' || trim(p_nota)); end if;
  update ratificacion_equipos set resolucion = p_resolucion, resolucion_nota = trim(p_nota), resuelto_por_nombre = mi_nombre(), resuelto_en = now()
  where ratificacion_id = p_id and equipo_id = p_equipo_id;
end $$;

create or replace function resolver_faltante(p_faltante_id bigint, p_alta boolean, p_nota text)
returns text language plpgsql security definer set search_path = public as $$
declare v_estado estado_ratificacion;
begin
  if not es_central() then raise exception 'Solo Coordinación o administrador resuelven los faltantes'; end if;
  select r.estado into v_estado from ratificacion_faltantes f join ratificaciones r on r.id = f.ratificacion_id where f.id = p_faltante_id for update of r;
  if v_estado is null or v_estado not in ('abierta', 'ratificada') then raise exception 'Este faltante ya no está vigente'; end if;
  if p_alta then return ingresar_faltante(p_faltante_id); end if;
  if coalesce(trim(p_nota), '') = '' then raise exception 'Escriba el motivo'; end if;
  update ratificacion_faltantes set descartado_en = now(), resolucion_nota = trim(p_nota), resuelto_por_nombre = mi_nombre()
  where id = p_faltante_id and folio_alta is null and descartado_en is null;
  if not found then raise exception 'Este faltante ya se resolvió'; end if;
  return null;
end $$;

-- ---------- Consulta ----------
-- Avance por área de una ratificación abierta. Un equipo que llega a un área ya ratificada la deja otra vez pendiente.
create or replace function avance_ratificacion(p_id bigint)
returns table (area_id int, area text, equipos int, pendientes int, por_verificar int, no_localizados int,
  ratificada boolean, ratificada_por_nombre text, ratificada_en timestamptz)
language sql stable security definer set search_path = public as $$
  select x.area_id, a.nombre, x.equipos, x.pendientes, x.por_verificar, x.no_localizados,
    ra.ratificada_en is not null and x.pendientes = 0, ra.ratificada_por_nombre, ra.ratificada_en
  from (
    select coalesce(e.area_id, 0) as area_id, count(*)::int as equipos,
      (count(*) filter (where coalesce(re.resultado, 'pendiente') = 'pendiente'))::int as pendientes,
      (count(*) filter (where e.estado = 'por_verificar' and re.resultado is distinct from 'no_localizado'))::int as por_verificar,
      (count(*) filter (where re.resultado = 'no_localizado'))::int as no_localizados
    from ratificaciones r
    join equipos e on e.clues = r.clues and e.estado_registro = 'activo'
    left join ratificacion_equipos re on re.ratificacion_id = r.id and re.equipo_id = e.id
    where r.id = p_id and puede_ver_clues(r.clues)
    group by 1) x
  left join areas a on a.id = x.area_id
  left join ratificacion_areas ra on ra.ratificacion_id = p_id and ra.area_id = x.area_id
  order by x.area_id = 0, a.nombre $$;

-- Una fila por unidad con equipos que el usuario puede ver, con su última ratificación vigente (o ninguna).
create or replace function resumen_ratificaciones()
returns table (clues text, unidad text, oficina_id int, oficina text, usuarios int, id bigint, folio text, periodo text, fecha_limite date,
  estado estado_ratificacion, equipos int, revisados int, no_localizados int, faltantes int, ultimo_movimiento timestamptz,
  ratificada_por_nombre text, ratificada_en timestamptz)
language sql stable security definer set search_path = public as $$
  with u as (
    select u.*, n.total from unidades u
    join (select e.clues, count(*)::int as total from equipos e where e.estado_registro = 'activo' group by 1) n on n.clues = u.clues
    where puede_ver_clues(u.clues)),
  v as (
    select distinct on (r.clues) r.* from ratificaciones r where r.estado in ('abierta', 'ratificada') order by r.clues, r.id desc),
  q as (
    select re.ratificacion_id, max(re.marcado_en) as ultimo,
      (count(*) filter (where re.resultado <> 'pendiente' and e.estado_registro = 'activo' and e.clues = v.clues))::int as revisados,
      (count(*) filter (where re.resultado = 'no_localizado' and re.resolucion is null and e.estado_registro = 'activo' and e.clues = v.clues))::int as nl
    from v join ratificacion_equipos re on re.ratificacion_id = v.id join equipos e on e.id = re.equipo_id group by 1),
  f as (
    select fa.ratificacion_id, max(fa.registrado_en) as ultimo,
      (count(*) filter (where fa.folio_alta is null and fa.descartado_en is null))::int as n
    from ratificacion_faltantes fa group by 1)
  select u.clues, u.nombre, u.oficina_id, o.nombre,
    (select count(*)::int from perfiles p where p.nivel = 'unidad' and p.activo and p.clues = u.clues),
    v.id, v.folio, v.periodo, v.fecha_limite, v.estado,
    case when v.estado = 'ratificada' then v.total_equipos else u.total end,
    case when v.estado = 'ratificada' then v.total_equipos else coalesce(q.revisados, 0) end,
    coalesce(q.nl, 0), coalesce(f.n, 0), greatest(v.ratificada_en, q.ultimo, f.ultimo), v.ratificada_por_nombre, v.ratificada_en
  from u join oficinas_regionales o on o.id = u.oficina_id
  left join v on v.clues = u.clues left join q on q.ratificacion_id = v.id left join f on f.ratificacion_id = v.id
  order by u.nombre $$;

revoke execute on function abrir_ratificacion, cambiar_limite_ratificacion, cancelar_ratificacion, reabrir_ratificacion,
  ratificacion_de_mi_unidad, marcar_no_localizado, ratificar_area, reabrir_area, reportar_faltante, ingresar_faltante, retirar_faltante,
  ratificar_inventario, resolver_no_localizado, resolver_faltante, avance_ratificacion, resumen_ratificaciones from public, anon, authenticated;
-- ingresar_faltante y ratificacion_de_mi_unidad son internas: no se llaman desde la app.
grant execute on function abrir_ratificacion, cambiar_limite_ratificacion, cancelar_ratificacion, reabrir_ratificacion,
  marcar_no_localizado, ratificar_area, reabrir_area, reportar_faltante, retirar_faltante, ratificar_inventario,
  resolver_no_localizado, resolver_faltante, avance_ratificacion, resumen_ratificaciones to authenticated;
