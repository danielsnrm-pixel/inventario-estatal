-- v1.11.0: equipos sin estado entran como "Por verificar" y la serie repetida ya no rechaza equipos distintos.
-- Regla (Daniel, 21 dic 2026): el inventario debe entrar lo más completo posible; las unidades corrigen,
-- verifican y mantienen al día datos y estados.

-- 1. Nuevo estado. Solo se usa dentro de funciones, así que puede agregarse en la misma transacción.
alter type estado_funcional add value if not exists 'por_verificar';

-- 2. La app anterior guardaba el texto "undefined" en las columnas que el archivo no traía (HG Rioverde).
select set_config('app.accion', 'modificacion', true);
update equipos set tipo_mantenimiento = null where tipo_mantenimiento = 'undefined';
update equipos set contrato = null where contrato = 'undefined';
select set_config('app.accion', '', true);

-- 3. Número de inventario comparable: sin espacios, guiones ni ceros a la izquierda tras las letras
--    (E7-148363, E7 148363 y HC-001508 / HC-1508 cuentan como el mismo).
create or replace function normalizar_inventario(p text) returns text
language sql immutable set search_path = public as $$
  select regexp_replace(regexp_replace(upper(coalesce(p, '')), '[^A-Z0-9]', '', 'g'), '(?<=[A-Z])0+(?=[0-9])', '', 'g')
$$;

-- 4. Importación: estado vacío = por_verificar. Una serie que ya existe en la unidad solo se rechaza
--    cuando es el mismo equipo: mismo inventario, o sin inventario en ambos y mismo nombre.
create or replace function importar_equipos(p_archivo text, p_filas jsonb)
returns importaciones language plpgsql security definer set search_path = public as $$
declare
  imp importaciones;
  f jsonb; n int := 0; v_motivo text; v_area int; v_id bigint; v_serie text; v_prop text; v_est text; v_inv text;
  v_rechazos jsonb := '[]'; v_ok int := 0;
begin
  if not es_admin() then raise exception 'Solo el administrador importa datos'; end if;
  insert into importaciones(archivo, hecha_por) values (p_archivo, auth.uid()) returning * into imp;
  perform set_config('app.accion', 'importacion', true);
  for f in select * from jsonb_array_elements(p_filas) loop
    n := n + 1;
    v_serie := nullif(trim(f->>'serie'), '');
    v_prop := coalesce(nullif(lower(trim(f->>'propiedad')), ''), 'propio');
    v_est := coalesce(nullif(lower(trim(f->>'estado')), ''), 'por_verificar');
    v_inv := normalizar_inventario(f->>'num_inventario');
    v_motivo := case
      when not exists (select 1 from unidades where clues = f->>'clues') then 'CLUES inexistente'
      when coalesce(trim(f->>'nombre_original'), '') = '' then 'Falta el nombre del equipo'
      when v_est not in ('funcional','no_funcional','espera_baja','por_verificar') then 'Estado inválido'
      when nullif(trim(f->>'cnis_clave'), '') is not null
           and not exists (select 1 from cat_cnis where clave = trim(f->>'cnis_clave')) then 'Clave CNIS inexistente'
      when v_serie is not null and exists (select 1 from equipos e where e.clues = f->>'clues' and e.serie = v_serie
             and ((v_inv <> '' and normalizar_inventario(e.num_inventario) = v_inv)
                  or (v_inv = '' and normalizar_inventario(e.num_inventario) = ''
                      and upper(left(trim(e.nombre_original), 25)) = upper(left(trim(f->>'nombre_original'), 25)))))
           then 'Serie repetida en la unidad'
      when (f->>'anio_adquisicion') is not null and (f->>'anio_adquisicion') !~ '^\d{4}$' then 'Año inválido'
      when (f->>'costo') is not null and (f->>'costo') !~ '^\d+(\.\d+)?$' then 'Costo inválido'
      when v_prop not in ('propio', 'comodato', 'arrendamiento') then 'Propiedad inválida'
      else null end;
    if v_motivo is not null then
      v_rechazos := v_rechazos || jsonb_build_object('fila', n, 'motivo', v_motivo, 'datos', f);
      continue;
    end if;
    v_area := null;
    if nullif(trim(f->>'area'), '') is not null then
      insert into areas(nombre) values (trim(f->>'area')) on conflict (nombre) do nothing;
      select id into v_area from areas where nombre = trim(f->>'area');
    end if;
    insert into equipos(clues, area_id, area_original, nombre_original, cnis_clave, marca, modelo, serie,
      num_inventario, estado, anio_adquisicion, tipo_mantenimiento, contrato, propiedad, importacion_id, archivo_origen)
    values (f->>'clues', v_area, f->>'area_original', trim(f->>'nombre_original'), nullif(trim(f->>'cnis_clave'), ''),
      f->>'marca', f->>'modelo', v_serie, f->>'num_inventario', v_est::estado_funcional,
      (f->>'anio_adquisicion')::smallint, nullif(f->>'tipo_mantenimiento', 'undefined'), nullif(f->>'contrato', 'undefined'), v_prop, imp.id, p_archivo)
    returning id into v_id;
    if (f->>'costo') is not null then
      insert into equipo_costos(equipo_id, costo) values (v_id, (f->>'costo')::numeric);
    end if;
    v_ok := v_ok + 1;
  end loop;
  perform set_config('app.accion', '', true);
  update importaciones set total = n, aceptados = v_ok, rechazados = n - v_ok, rechazos = v_rechazos
   where id = imp.id returning * into imp;
  return imp;
end $$;
revoke execute on function importar_equipos from anon;
