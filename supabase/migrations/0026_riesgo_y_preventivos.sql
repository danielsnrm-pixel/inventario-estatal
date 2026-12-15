-- v1.7.0 (Daniel, 15 dic 2026): dos ideas rescatadas de su plataforma de reportes y de la práctica de gestión de equipo.
-- 1. Riesgo automático en los reportes de falla (alto, medio, bajo) y avisos dentro de la plataforma
--    (Daniel: solo en la plataforma, nada sale por correo ni Telegram).
--    Regla (propuesta de Claude, falta confirmarla):
--      alto  = equipo fuera de servicio y (criticidad 1, soporte de vida, o está en un área crítica)
--      medio = fuera de servicio sin lo anterior, o falla en equipo de criticidad 1 que sigue operando
--      bajo  = lo demás
--    Las áreas críticas las marca Coordinación (se proponen por nombre: urgencias, terapia, quirófano…).
--    Una falla de riesgo alto crea un aviso para la oficina regional de la unidad y para Coordinación.
--    Coordinación puede ajustar el riesgo con una nota.
-- 2. Calendario de mantenimiento preventivo: frecuencia en meses por clave CNIS (o propia del equipo);
--    el próximo preventivo se calcula desde el último servicio preventivo registrado.

-- 1. Riesgo y avisos -------------------------------------------------------------------------------
alter table areas add column critica boolean not null default false;
-- Propuesta por nombre al crear el área (Coordinación la corrige después).
create or replace function area_critica_sugerida(p_nombre text) returns boolean language sql immutable as $$
  select translate(lower(coalesce(p_nombre, '')), 'áéíóú', 'aeiou')
    ~ '(urgencia|terapia|uci|ucin|cuidados intensivos|quirofano|quirurgic|tococirugia|choque|neonat|hemodialisis|recuperacion|labor|expulsion)' $$;
update areas set critica = area_critica_sugerida(nombre);
create or replace function areas_critica() returns trigger language plpgsql as $$
begin new.critica := new.critica or area_critica_sugerida(new.nombre); return new; end $$;
create trigger areas_critica before insert on areas for each row execute function areas_critica();

alter table reportes_falla add column riesgo text check (riesgo in ('alto', 'medio', 'bajo'));

create or replace function calcular_riesgo(p_equipo_id bigint, p_fuera_servicio boolean)
returns text language sql stable security definer set search_path = public as $$
  select case
    when p_fuera_servicio and (coalesce(e.criticidad, c.criticidad) = 1 or coalesce(a.critica, false)) then 'alto'
    when p_fuera_servicio or coalesce(e.criticidad, c.criticidad) = 1 then 'medio'
    else 'bajo' end
  from equipos e left join cat_cnis c on c.clave = e.cnis_clave left join areas a on a.id = e.area_id
  where e.id = p_equipo_id $$;

update reportes_falla set riesgo = calcular_riesgo(equipo_id, fuera_servicio);
alter table reportes_falla alter column riesgo set not null;
-- Lectura por columna (0022): la columna nueva se vuelve a habilitar.
select ocultar_columnas('reportes_falla', array['reportado_por']);

create table avisos (
  id bigint generated always as identity primary key,
  tipo text not null check (tipo in ('falla_riesgo_alto')),
  clues text not null references unidades(clues),
  equipo_id bigint references equipos(id),
  referencia text,
  titulo text not null,
  detalle text,
  creado_en timestamptz not null default now()
);
create index avisos_clues_idx on avisos(clues);
create table avisos_leidos (
  aviso_id bigint not null references avisos(id),
  user_id uuid not null,
  leido_en timestamptz not null default now(),
  primary key (aviso_id, user_id)
);
alter table avisos enable row level security;
alter table avisos_leidos enable row level security;
revoke all on avisos, avisos_leidos from anon;
revoke insert, update, delete, truncate on avisos, avisos_leidos from authenticated;
grant select on avisos, avisos_leidos to authenticated;
-- Los avisos son para supervisar: la oficina regional (sus unidades) y Coordinación. La unidad ya sabe de su falla.
create policy leer on avisos for select to authenticated using (mi_nivel() <> 'unidad' and puede_ver_clues(clues));
create policy leer on avisos_leidos for select to authenticated using (user_id = auth.uid());

create or replace function aviso_falla_alta(r reportes_falla) returns void
language plpgsql security definer set search_path = public as $$
declare e equipos;
begin
  select * into e from equipos where id = r.equipo_id;
  insert into avisos(tipo, clues, equipo_id, referencia, titulo, detalle)
  values ('falla_riesgo_alto', r.clues, r.equipo_id, r.folio,
    'Falla de riesgo alto: ' || e.folio || ' · ' || e.nombre_original,
    (select nombre from unidades where clues = r.clues) || '. ' || r.descripcion
      || case when r.fuera_servicio then ' (fuera de servicio)' else '' end);
end $$;

create or replace function falla_riesgo() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.riesgo := calcular_riesgo(new.equipo_id, new.fuera_servicio);
  end if;
  return new;
end $$;
create trigger reportes_falla_riesgo before insert on reportes_falla for each row execute function falla_riesgo();

create or replace function falla_aviso() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.riesgo = 'alto' and new.estado <> 'resuelto' and (tg_op = 'INSERT' or old.riesgo <> 'alto') then
    perform aviso_falla_alta(new);
  end if;
  return null;
end $$;
create trigger reportes_falla_aviso after insert or update of riesgo on reportes_falla for each row execute function falla_aviso();

create or replace function ajustar_riesgo_falla(p_reporte_id bigint, p_riesgo text, p_nota text)
returns void language plpgsql security definer set search_path = public as $$
declare r reportes_falla;
begin
  if not es_central() then raise exception 'Solo Coordinación o administrador ajustan el riesgo'; end if;
  select * into r from reportes_falla where id = p_reporte_id for update;
  if r.id is null then raise exception 'El reporte no existe'; end if;
  if p_riesgo not in ('alto', 'medio', 'bajo') then raise exception 'Riesgo no válido'; end if;
  if coalesce(trim(p_nota), '') = '' then raise exception 'Escriba por qué cambia el riesgo'; end if;
  if p_riesgo = r.riesgo then return; end if;
  update reportes_falla set riesgo = p_riesgo, actualizado_en = now() where id = r.id;
  insert into reportes_falla_notas(reporte_id, texto, autor, autor_nombre, nivel)
  values (r.id, 'Riesgo ' || r.riesgo || ' → ' || p_riesgo || ': ' || trim(p_nota), auth.uid(), mi_nombre(), mi_nivel());
end $$;

create or replace function marcar_area_critica(p_area_id int, p_critica boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not es_central() then raise exception 'Solo Coordinación o administrador marcan áreas críticas'; end if;
  update areas set critica = coalesce(p_critica, false) where id = p_area_id;
  if not found then raise exception 'El área no existe'; end if;
end $$;

create or replace function marcar_avisos_leidos(p_ids bigint[])
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into avisos_leidos(aviso_id, user_id)
  select a.id, auth.uid() from avisos a
  where a.id = any(p_ids) and mi_nivel() <> 'unidad' and puede_ver_clues(a.clues)
  on conflict do nothing;
end $$;

-- 2. Mantenimiento preventivo ----------------------------------------------------------------------
alter table cat_cnis add column frecuencia_preventivo smallint check (frecuencia_preventivo between 1 and 60);
alter table equipos add column frecuencia_preventivo smallint check (frecuencia_preventivo between 1 and 60);

create or replace function fijar_frecuencia_cnis(p_clave text, p_meses int)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not es_central() then raise exception 'Solo Coordinación o administrador fijan la frecuencia de mantenimiento'; end if;
  if p_meses is not null and p_meses not between 1 and 60 then raise exception 'La frecuencia va de 1 a 60 meses'; end if;
  update cat_cnis set frecuencia_preventivo = p_meses where clave = p_clave;
  if not found then raise exception 'La clave CNIS no existe'; end if;
end $$;

create or replace function fijar_frecuencia_equipo(p_equipo_id bigint, p_meses int)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not es_central() then raise exception 'Solo Coordinación o administrador fijan la frecuencia de mantenimiento'; end if;
  if p_meses is not null and p_meses not between 1 and 60 then raise exception 'La frecuencia va de 1 a 60 meses'; end if;
  update equipos set frecuencia_preventivo = p_meses where id = p_equipo_id and estado_registro = 'activo';
  if not found then raise exception 'El equipo no existe o fue eliminado del inventario'; end if;
end $$;

-- Calendario: cada quien ve lo de su alcance (la vista usa los permisos de quien consulta).
create view calendario_preventivo with (security_invoker = true) as
with base as (
  select e.id as equipo_id, e.folio, e.clues, u.nombre as unidad, u.oficina_id, o.nombre as oficina,
         e.nombre_original, e.cnis_clave, c.nombre as nombre_cnis, e.marca, e.modelo, e.serie, a.nombre as area,
         coalesce(e.criticidad, c.criticidad) as criticidad, e.estado,
         coalesce(e.frecuencia_preventivo, c.frecuencia_preventivo)::int as frecuencia,
         (e.frecuencia_preventivo is not null) as frecuencia_propia,
         (select max(s.fecha) from servicios_equipo s where s.equipo_id = e.id and s.tipo = 'preventivo') as ultimo
  from equipos e join unidades u on u.clues = e.clues join oficinas_regionales o on o.id = u.oficina_id
  left join cat_cnis c on c.clave = e.cnis_clave left join areas a on a.id = e.area_id
  where e.estado_registro = 'activo')
select b.*, p.proximo,
  case when b.frecuencia is null then 'sin_frecuencia'
       when b.ultimo is null then 'sin_registro'
       when p.proximo < current_date then 'vencido'
       when p.proximo <= current_date + 30 then 'proximo'
       else 'al_corriente' end as estado_preventivo
from base b cross join lateral (select (b.ultimo + make_interval(months => b.frecuencia))::date as proximo) p;

revoke all on calendario_preventivo from anon;
grant select on calendario_preventivo to authenticated;

revoke execute on function calcular_riesgo, aviso_falla_alta, falla_riesgo, falla_aviso, ajustar_riesgo_falla, marcar_area_critica,
  marcar_avisos_leidos, fijar_frecuencia_cnis, fijar_frecuencia_equipo from public, anon;
grant execute on function ajustar_riesgo_falla, marcar_area_critica, marcar_avisos_leidos, fijar_frecuencia_cnis, fijar_frecuencia_equipo to authenticated;
