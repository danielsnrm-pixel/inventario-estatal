-- Bitácora inmutable: la escribe la base con triggers, nadie la edita ni la borra.
create table bitacora (
  id bigint generated always as identity primary key,
  en timestamptz not null default now(),
  user_id uuid,
  nivel nivel_usuario,
  tabla text not null,
  registro_id text not null,
  accion text not null check (accion in ('alta','modificacion','baja','reversion_baja','importacion',
    'cambio_autorizado','solicitud','prestamo','devolucion','reasignacion','permiso_altas')),
  dato text,
  antes jsonb,
  despues jsonb,
  solicitud_id bigint,
  clues text
);
create index bitacora_registro_idx on bitacora(tabla, registro_id);
create index bitacora_clues_idx on bitacora(clues);
revoke insert, update, delete, truncate on bitacora from anon, authenticated, service_role;

-- Trigger genérico. TG_ARGV[0] = columna llave; TG_ARGV[1] = 'sin_clues' para no exponer la fila a unidades.
create or replace function registrar_bitacora() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_old jsonb := case when tg_op = 'INSERT' then null else to_jsonb(old) end;
  v_new jsonb := to_jsonb(new);
  v_key text := v_new ->> tg_argv[0];
  v_clues text := case when tg_argv[1] = 'sin_clues' then null else coalesce(v_new->>'clues', v_new->>'clues_origen') end;
  v_accion text := nullif(current_setting('app.accion', true), '');
  v_sol bigint := nullif(current_setting('app.solicitud_id', true), '')::bigint;
  k text;
begin
  if tg_op = 'INSERT' then
    insert into bitacora(user_id, nivel, tabla, registro_id, accion, despues, solicitud_id, clues)
    values (auth.uid(), mi_nivel(), tg_table_name, v_key, coalesce(v_accion, 'alta'), v_new, v_sol, v_clues);
  else
    for k in select jsonb_object_keys(v_new) loop
      if (v_old -> k) is distinct from (v_new -> k) then
        -- Un cambio de unidad queda visible para la unidad anterior y para la nueva.
        insert into bitacora(user_id, nivel, tabla, registro_id, accion, dato, antes, despues, solicitud_id, clues)
        select auth.uid(), mi_nivel(), tg_table_name, v_key, coalesce(v_accion, 'modificacion'), k,
               jsonb_build_object(k, v_old -> k), jsonb_build_object(k, v_new -> k), v_sol, c
        from unnest(case when k = 'clues' and v_clues is not null
                         then array[v_old ->> 'clues', v_new ->> 'clues'] else array[v_clues] end) as c;
      end if;
    end loop;
  end if;
  return new;
end $$;

create or replace function bitacora_inmutable() returns trigger language plpgsql as $$
begin raise exception 'La bitácora no se puede modificar ni borrar'; end $$;
create trigger bitacora_inmutable before update or delete on bitacora
  for each row execute function bitacora_inmutable();
create trigger bitacora_sin_truncate before truncate on bitacora
  for each statement execute function bitacora_inmutable();

create trigger equipos_bitacora after insert or update on equipos
  for each row execute function registrar_bitacora('id', 'con_clues');
create trigger equipo_costos_bitacora after insert or update on equipo_costos
  for each row execute function registrar_bitacora('equipo_id', 'sin_clues');
create trigger unidades_bitacora after update of puede_dar_altas on unidades
  for each row execute function registrar_bitacora('clues', 'con_clues');
