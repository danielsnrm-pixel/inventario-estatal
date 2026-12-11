-- Perfiles de usuario y funciones de contexto de la sesión.
create type nivel_usuario as enum ('unidad','oficina_regional','coordinacion','admin');

create table perfiles (
  user_id uuid primary key references auth.users(id),
  nombre text not null,
  nivel nivel_usuario not null,
  clues text references unidades(clues),
  oficina_id int references oficinas_regionales(id),
  activo boolean not null default true,
  constraint unidad_con_clues check (nivel <> 'unidad' or clues is not null),
  constraint regional_con_oficina check (nivel <> 'oficina_regional' or oficina_id is not null)
);

create or replace function mi_nivel() returns nivel_usuario
language sql stable security definer set search_path = public as $$
  select nivel from perfiles where user_id = auth.uid() and activo $$;

create or replace function mi_clues() returns text
language sql stable security definer set search_path = public as $$
  select clues from perfiles where user_id = auth.uid() and activo $$;

create or replace function mi_oficina() returns int
language sql stable security definer set search_path = public as $$
  select oficina_id from perfiles where user_id = auth.uid() and activo $$;

create or replace function es_central() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select nivel in ('coordinacion','admin') from perfiles
                   where user_id = auth.uid() and activo), false) $$;

create or replace function es_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select nivel = 'admin' from perfiles
                   where user_id = auth.uid() and activo), false) $$;
