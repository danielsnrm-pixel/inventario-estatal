-- Directorios de personal de las unidades y de proveedores; bitácora solo para el administrador.
-- Los directorios los consultan y cargan oficina regional, Coordinación y administrador; la unidad no.

create or replace function puede_directorio() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(mi_nivel() in ('oficina_regional', 'coordinacion', 'admin'), false) $$;

-- Unidad dentro del alcance de quien consulta: central todas; oficina regional las de su región.
create or replace function unidad_de_mi_region(p_clues text) returns boolean
language sql stable security definer set search_path = public as $$
  select es_central() or (mi_nivel() = 'oficina_regional'
    and exists (select 1 from unidades u where u.clues = p_clues and u.oficina_id = mi_oficina())) $$;

-- 1. Directorio de personal: cada persona ligada a una unidad (CLUES).
create table directorio_personal (
  id bigint generated always as identity primary key,
  clues text not null references unidades(clues),
  nombre text not null check (trim(nombre) <> ''),
  puesto text,
  telefono text,
  correo text check (correo is null or correo ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  activo boolean not null default true,
  registrado_por uuid default auth.uid(),
  registrado_en timestamptz not null default now()
);
create index directorio_personal_clues_idx on directorio_personal(clues);

-- 2. Directorio de proveedores: estatal (los tres niveles ven todos).
create table proveedores (
  id bigint generated always as identity primary key,
  nombre text not null check (trim(nombre) <> ''),
  contacto text,
  telefono text,
  correo text check (correo is null or correo ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  servicio text not null check (trim(servicio) <> ''),
  activo boolean not null default true,
  registrado_por uuid default auth.uid(),
  registrado_en timestamptz not null default now()
);

alter table directorio_personal enable row level security;
alter table proveedores enable row level security;
revoke all on directorio_personal, proveedores from anon;
revoke delete, truncate on directorio_personal, proveedores from authenticated;
grant select, insert, update on directorio_personal, proveedores to authenticated;
grant usage on all sequences in schema public to authenticated;

-- Nadie borra: una persona o proveedor que ya no está se marca como inactivo.
create policy leer on directorio_personal for select to authenticated
  using ((select puede_directorio()) and unidad_de_mi_region(clues));
create policy cargar on directorio_personal for insert to authenticated
  with check ((select puede_directorio()) and unidad_de_mi_region(clues));
create policy cambiar on directorio_personal for update to authenticated
  using ((select puede_directorio()) and unidad_de_mi_region(clues))
  with check ((select puede_directorio()) and unidad_de_mi_region(clues));

create policy leer on proveedores for select to authenticated using ((select puede_directorio()));
create policy cargar on proveedores for insert to authenticated with check ((select puede_directorio()));
create policy cambiar on proveedores for update to authenticated
  using ((select puede_directorio())) with check ((select puede_directorio()));

-- Los cambios a los directorios también quedan en la bitácora.
create trigger directorio_personal_bitacora after insert or update on directorio_personal
  for each row execute function registrar_bitacora('id', 'con_clues');
create trigger proveedores_bitacora after insert or update on proveedores
  for each row execute function registrar_bitacora('id', 'sin_clues');

-- 3. Bitácora de modificaciones: solo el administrador la consulta.
drop policy leer on bitacora;
create policy leer on bitacora for select to authenticated using ((select es_admin()));

revoke execute on function puede_directorio, unidad_de_mi_region from public, anon;
grant execute on function puede_directorio, unidad_de_mi_region to authenticated;
