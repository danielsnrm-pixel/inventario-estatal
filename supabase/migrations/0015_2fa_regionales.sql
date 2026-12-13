-- 2FA obligatoria también para las oficinas regionales (decisión de Daniel, 13 dic 2026):
-- consultan el directorio de personal, que tiene datos personales. Sin sesión verificada (aal2)
-- se comportan como usuario sin nivel y no ven datos.
create or replace function mi_nivel() returns nivel_usuario
language sql stable security definer set search_path = public as $$
  select case when nivel in ('oficina_regional', 'coordinacion', 'admin') and not sesion_2fa() then null else nivel end
  from perfiles where user_id = auth.uid() and activo $$;

-- Varias políticas filtran por oficina; sin 2FA la regional no tiene oficina.
create or replace function mi_oficina() returns int
language sql stable security definer set search_path = public as $$
  select case when sesion_2fa() then oficina_id end from perfiles where user_id = auth.uid() and activo $$;
