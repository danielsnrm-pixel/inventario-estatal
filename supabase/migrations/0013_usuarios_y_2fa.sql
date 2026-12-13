-- Alta y baja de usuarios por el administrador y la Coordinación; verificación en dos pasos (2FA)
-- obligatoria para Coordinación y administrador. Las regionales solo consultan quién tiene acceso
-- en sus unidades. Las cuentas se crean con la función de servidor gestionar-usuario (invitación
-- por correo); esta migración pone las reglas que esa función y la app no pueden saltarse.

alter table perfiles
  add column correo text,
  add column creado_por uuid,
  add column creado_en timestamptz not null default now();

-- 1. 2FA: Coordinación y administrador solo tienen permisos si su sesión pasó el segundo paso
--    (claim aal = 'aal2' del token). Sin él se comportan como usuario sin nivel: no ven datos.
create or replace function sesion_2fa() returns boolean
language sql stable as $$ select coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2' $$;

-- Nivel del perfil sin considerar la 2FA (la app lo usa para saber si pedir el código).
create or replace function mi_nivel_registrado() returns nivel_usuario
language sql stable security definer set search_path = public as $$
  select nivel from perfiles where user_id = auth.uid() and activo $$;

create or replace function mi_nivel() returns nivel_usuario
language sql stable security definer set search_path = public as $$
  select case when nivel in ('coordinacion', 'admin') and not sesion_2fa() then null else nivel end
  from perfiles where user_id = auth.uid() and activo $$;

create or replace function es_central() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(mi_nivel() in ('coordinacion', 'admin'), false) $$;

create or replace function es_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(mi_nivel() = 'admin', false) $$;

-- 2. Quién gestiona a quién: el administrador a todos; Coordinación a todos menos administradores.
create or replace function puede_gestionar_nivel(p_nivel nivel_usuario) returns boolean
language sql stable security definer set search_path = public as $$
  select es_admin() or (mi_nivel() = 'coordinacion' and p_nivel is distinct from 'admin') $$;

-- Para desactivar, reactivar o reiniciar la 2FA de una cuenta (nadie se lo hace a sí mismo).
create or replace function puede_gestionar_usuario(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select p_user is distinct from auth.uid()
     and exists (select 1 from perfiles p where p.user_id = p_user and puede_gestionar_nivel(p.nivel)) $$;

-- 3. Perfiles: cada quien ve el suyo; central ve todos; la regional ve los de sus unidades.
drop policy leer on perfiles;
drop policy escribir on perfiles;
create policy leer on perfiles for select to authenticated using (
  user_id = auth.uid() or (select es_central())
  or (nivel = 'unidad' and (select mi_nivel()) = 'oficina_regional'
      and clues in (select u.clues from unidades u where u.oficina_id = (select mi_oficina()))));
create policy alta on perfiles for insert to authenticated
  with check (puede_gestionar_nivel(nivel) and user_id is distinct from auth.uid());
create policy cambio on perfiles for update to authenticated
  using (puede_gestionar_nivel(nivel) and user_id is distinct from auth.uid())
  with check (puede_gestionar_nivel(nivel) and user_id is distinct from auth.uid());

-- Quién y cuándo dio el alta lo pone la base, no quien llama.
create or replace function perfiles_alta() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.creado_por := auth.uid(); new.creado_en := now();
  new.correo := lower(trim(new.correo));
  return new;
end $$;
create trigger perfiles_alta before insert on perfiles for each row execute function perfiles_alta();

revoke execute on function sesion_2fa, mi_nivel_registrado, puede_gestionar_nivel, puede_gestionar_usuario from public, anon;
grant execute on function sesion_2fa, mi_nivel_registrado, puede_gestionar_nivel, puede_gestionar_usuario to authenticated;
