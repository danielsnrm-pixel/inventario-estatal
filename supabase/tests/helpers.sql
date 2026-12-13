-- Simula una sesión de usuario de la app. Uso: reset role; select login_como('correo');
-- p_aal: 'aal2' = sesión que pasó la verificación en dos pasos; 'aal1' = solo contraseña.
create or replace function public.login_como(p_email text, p_aal text default 'aal2') returns void language plpgsql as $$
declare v uuid;
begin
  select id into v from auth.users where email = p_email;
  if v is null then raise exception 'usuario de prueba % no existe', p_email; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v, 'role', 'authenticated', 'aal', p_aal)::text, true);
  perform set_config('role', 'authenticated', true);
end $$;
