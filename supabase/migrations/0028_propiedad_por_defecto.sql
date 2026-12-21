-- v1.10.0: propiedad del equipo (propio, comodato o arrendamiento).
-- Regla (Daniel, 21 dic 2026): si no se especifica que es de comodato (o arrendamiento), el equipo es propio.

-- 1. Los equipos sin dato quedan como propios y la columna ya no admite vacío.
select set_config('app.accion', 'modificacion', true);
update equipos set propiedad = 'propio' where propiedad is null;
select set_config('app.accion', '', true);
alter table equipos alter column propiedad set default 'propio';
alter table equipos alter column propiedad set not null;

-- 2. La importación lee la columna propiedad; vacía = propio.
create or replace function importar_equipos(p_archivo text, p_filas jsonb)
returns importaciones language plpgsql security definer set search_path = public as $$
declare
  imp importaciones;
  f jsonb; n int := 0; v_motivo text; v_area int; v_id bigint; v_serie text; v_prop text;
  v_rechazos jsonb := '[]'; v_ok int := 0;
begin
  if not es_admin() then raise exception 'Solo el administrador importa datos'; end if;
  insert into importaciones(archivo, hecha_por) values (p_archivo, auth.uid()) returning * into imp;
  perform set_config('app.accion', 'importacion', true);
  for f in select * from jsonb_array_elements(p_filas) loop
    n := n + 1;
    v_serie := nullif(trim(f->>'serie'), '');
    v_prop := coalesce(nullif(lower(trim(f->>'propiedad')), ''), 'propio');
    v_motivo := case
      when not exists (select 1 from unidades where clues = f->>'clues') then 'CLUES inexistente'
      when coalesce(trim(f->>'nombre_original'), '') = '' then 'Falta el nombre del equipo'
      when coalesce(f->>'estado', '') not in ('funcional','no_funcional','espera_baja') then 'Estado inválido'
      when nullif(trim(f->>'cnis_clave'), '') is not null
           and not exists (select 1 from cat_cnis where clave = trim(f->>'cnis_clave')) then 'Clave CNIS inexistente'
      when v_serie is not null and exists (select 1 from equipos where clues = f->>'clues' and serie = v_serie)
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
      f->>'marca', f->>'modelo', v_serie, f->>'num_inventario', (f->>'estado')::estado_funcional,
      (f->>'anio_adquisicion')::smallint, f->>'tipo_mantenimiento', f->>'contrato', v_prop, imp.id, p_archivo)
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

-- 3. Quitar la propiedad en el expediente la regresa a propio.
create or replace function fijar_propiedad(p_equipo_id bigint, p_propiedad text)
returns void language plpgsql security definer set search_path = public as $$
declare v_prop text := coalesce(nullif(lower(trim(p_propiedad)), ''), 'propio');
begin
  perform exigir_central_contratos();
  if v_prop not in ('propio', 'comodato', 'arrendamiento') then
    raise exception 'Propiedad no válida';
  end if;
  update equipos set propiedad = v_prop where id = p_equipo_id;
  if not found then raise exception 'El equipo no existe'; end if;
end $$;
