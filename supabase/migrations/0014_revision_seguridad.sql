-- Revisión de seguridad (13 dic 2026): datos de auditoría que pone la base y no quien llama,
-- y funciones con search_path fijo (lo pide el linter de seguridad de Supabase).

-- 1. Perfiles: la cuenta ligada, quién la creó y cuándo no se cambian desde la app.
--    (Antes Coordinación podía mover un perfil a otra cuenta o reescribir quién lo creó.)
create or replace function perfiles_inmutables() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user not in ('authenticated', 'anon') then return new; end if;
  if new.user_id is distinct from old.user_id then
    raise exception 'La cuenta ligada a un perfil no se puede cambiar; desactívelo e invite a la persona nueva';
  end if;
  new.creado_por := old.creado_por;
  new.creado_en := old.creado_en;
  return new;
end $$;
create trigger perfiles_inmutables before update on perfiles
  for each row execute function perfiles_inmutables();

-- 2. Directorios: quién y cuándo registró lo pone la base (antes quien llamaba podía escribir otro usuario).
create or replace function directorio_registro() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if current_user in ('authenticated', 'anon') then
      new.registrado_por := auth.uid();
      new.registrado_en := now();
    end if;
  else
    new.registrado_por := old.registrado_por;
    new.registrado_en := old.registrado_en;
  end if;
  return new;
end $$;
create trigger directorio_personal_registro before insert or update on directorio_personal
  for each row execute function directorio_registro();
create trigger proveedores_registro before insert or update on proveedores
  for each row execute function directorio_registro();

-- 3. search_path fijo en las funciones que no lo tenían.
alter function bitacora_inmutable() set search_path = public;
alter function sesion_2fa() set search_path = public;

revoke execute on function perfiles_inmutables, directorio_registro from public, anon;
