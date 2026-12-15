-- v1.8.0 (Daniel, 15 dic 2026): el resto de las ideas aprobadas. Todo queda dentro de la plataforma (nada sale por
-- correo ni Telegram). Las reglas marcadas "propuesta" se revisan en la próxima reunión.
-- 1. Tiempo del servicio (horas) para el tiquete de orden de servicio.
-- 2. Insumos y consumibles por clave CNIS con consumo anual por equipo; la necesidad se calcula por unidad.
-- 3. Vales de equipo (salida a reparación, préstamo, resguardo), con regreso.
-- 4. Garantía por equipo (fecha de fin) para avisar vencimientos junto con los contratos.
-- 5. Alertas sanitarias (COFEPRIS, fabricante): Coordinación las registra por marca y modelo; la plataforma ubica los
--    equipos que coinciden y cada unidad marca la suya como atendida. También generan avisos, que esta vez ve la unidad.

-- 1. Tiempo del servicio ---------------------------------------------------------------------------
alter table servicios_equipo add column tiempo_horas numeric(6,1) check (tiempo_horas >= 0);
select ocultar_columnas('servicios_equipo', array['registrado_por']);

create or replace function registrar_servicio(p_equipo_id bigint, p_datos jsonb)
returns text language plpgsql security definer set search_path = public as $$
declare e equipos; v_folio text; v_tipo text := p_datos->>'tipo'; v_fecha date; v_falla bigint; v_contrato bigint;
  v_estado text := nullif(p_datos->>'estado_final', ''); v_horas numeric;
begin
  select * into e from equipos where id = p_equipo_id and estado_registro = 'activo';
  if e.id is null then raise exception 'El equipo no existe o está dado de baja'; end if;
  if not puede_prestar(e.clues) then
    raise exception 'Solo la unidad dueña, su oficina regional o Coordinación registran servicios';
  end if;
  if p_datos is null or jsonb_typeof(p_datos) <> 'object' then raise exception 'Datos del servicio no válidos'; end if;
  if v_tipo is null or v_tipo not in (select unnest(enum_range(null::tipo_servicio))::text) then
    raise exception 'Tipo de servicio no válido';
  end if;
  if v_estado is not null and v_estado not in (select unnest(enum_range(null::estado_final_servicio))::text) then
    raise exception 'Estado final no válido';
  end if;
  v_fecha := coalesce(nullif(p_datos->>'fecha', '')::date, current_date);
  if v_fecha > current_date then raise exception 'La fecha del servicio no puede ser futura'; end if;
  if coalesce(trim(p_datos->>'realizado_por'), '') = '' then raise exception 'Escriba quién realizó el servicio'; end if;
  v_falla := nullif(p_datos->>'reporte_falla_id', '')::bigint;
  if v_falla is not null and not exists (select 1 from reportes_falla where id = v_falla and equipo_id = p_equipo_id) then
    raise exception 'El reporte de falla es de otro equipo';
  end if;
  v_contrato := nullif(p_datos->>'contrato_id', '')::bigint;
  if v_contrato is not null and not exists (select 1 from contratos where id = v_contrato) then
    raise exception 'El contrato no existe';
  end if;
  v_horas := nullif(p_datos->>'tiempo_horas', '')::numeric;
  if v_horas < 0 then raise exception 'El tiempo no puede ser negativo'; end if;
  insert into servicios_equipo(equipo_id, clues, tipo, fecha, realizado_por, proveedor, contrato_id, orden_servicio,
    reporte_falla_id, diagnostico, acciones, refacciones, estado_final, observaciones, tiempo_horas, registrado_por, registrado_por_nombre)
  values (p_equipo_id, e.clues, v_tipo::tipo_servicio, v_fecha, trim(p_datos->>'realizado_por'),
    nullif(trim(p_datos->>'proveedor'), ''), v_contrato, nullif(trim(p_datos->>'orden_servicio'), ''), v_falla,
    nullif(trim(p_datos->>'diagnostico'), ''), nullif(trim(p_datos->>'acciones'), ''), nullif(trim(p_datos->>'refacciones'), ''),
    v_estado::estado_final_servicio, nullif(trim(p_datos->>'observaciones'), ''), v_horas, auth.uid(), mi_nombre())
  returning folio into v_folio;
  return v_folio;
end $$;

-- 2. Insumos ---------------------------------------------------------------------------------------
create table insumos (
  id bigint generated always as identity primary key,
  nombre text not null check (trim(nombre) <> ''),
  tipo text not null check (tipo in ('consumible', 'accesorio', 'refaccion')),
  unidad_medida text not null default 'pieza',
  cnis_clave text not null references cat_cnis(clave),
  consumo_anual numeric(10,2) not null check (consumo_anual >= 0), -- por equipo funcionando
  activo boolean not null default true,
  creado_en timestamptz not null default now(),
  unique (cnis_clave, nombre)
);
alter table insumos enable row level security;
revoke all on insumos from anon;
revoke insert, update, delete, truncate on insumos from authenticated;
grant select on insumos to authenticated;
create policy leer on insumos for select to authenticated using (mi_nivel() is not null);
create trigger insumos_bitacora after insert or update on insumos for each row execute function registrar_bitacora('id', 'sin_clues');

create or replace function guardar_insumo(p_id bigint, p_datos jsonb)
returns bigint language plpgsql security definer set search_path = public as $$
declare v_id bigint;
begin
  if not es_central() then raise exception 'Solo Coordinación o administrador manejan el catálogo de insumos'; end if;
  if coalesce(trim(p_datos->>'nombre'), '') = '' then raise exception 'Escriba el nombre del insumo'; end if;
  if coalesce(p_datos->>'tipo', '') not in ('consumible', 'accesorio', 'refaccion') then raise exception 'Tipo de insumo no válido'; end if;
  if not exists (select 1 from cat_cnis where clave = p_datos->>'cnis_clave') then raise exception 'La clave CNIS no existe'; end if;
  if coalesce(nullif(p_datos->>'consumo_anual', '')::numeric, -1) < 0 then raise exception 'Escriba el consumo anual por equipo'; end if;
  if p_id is null then
    insert into insumos(nombre, tipo, unidad_medida, cnis_clave, consumo_anual)
    values (trim(p_datos->>'nombre'), p_datos->>'tipo', coalesce(nullif(trim(p_datos->>'unidad_medida'), ''), 'pieza'),
            p_datos->>'cnis_clave', (p_datos->>'consumo_anual')::numeric)
    returning id into v_id;
  else
    update insumos set nombre = trim(p_datos->>'nombre'), tipo = p_datos->>'tipo',
      unidad_medida = coalesce(nullif(trim(p_datos->>'unidad_medida'), ''), 'pieza'), cnis_clave = p_datos->>'cnis_clave',
      consumo_anual = (p_datos->>'consumo_anual')::numeric, activo = coalesce((p_datos->>'activo')::boolean, true)
    where id = p_id returning id into v_id;
    if v_id is null then raise exception 'El insumo no existe'; end if;
  end if;
  return v_id;
end $$;

-- Necesidad anual por unidad: equipos activos que funcionan × consumo por equipo (propuesta).
create view necesidades_insumos with (security_invoker = true) as
select e.clues, u.nombre as unidad, u.oficina_id, i.id as insumo_id, i.nombre as insumo, i.tipo, i.unidad_medida,
       i.cnis_clave, c.nombre as nombre_cnis, count(*)::int as equipos, i.consumo_anual,
       (count(*) * i.consumo_anual)::numeric(12,2) as necesidad_anual
from insumos i join equipos e on e.cnis_clave = i.cnis_clave and e.estado_registro = 'activo' and e.estado = 'funcional'
join unidades u on u.clues = e.clues join cat_cnis c on c.clave = i.cnis_clave
where i.activo
group by e.clues, u.nombre, u.oficina_id, i.id, i.nombre, i.tipo, i.unidad_medida, i.cnis_clave, c.nombre, i.consumo_anual;
revoke all on necesidades_insumos from anon;
grant select on necesidades_insumos to authenticated;

-- 3. Vales de equipo -------------------------------------------------------------------------------
create sequence folio_vale_seq;
create table vales_equipo (
  id bigint generated always as identity primary key,
  folio text not null unique default 'VE-' || lpad(nextval('folio_vale_seq')::text, 5, '0'),
  equipo_id bigint not null references equipos(id),
  clues text not null references unidades(clues),
  tipo text not null check (tipo in ('salida_reparacion', 'prestamo', 'resguardo')),
  entrega text not null check (trim(entrega) <> ''),
  recibe text not null check (trim(recibe) <> ''),
  destino text,
  motivo text not null check (trim(motivo) <> ''),
  accesorios text,
  salida_en date not null default current_date,
  regreso_estimado date,
  regreso_en date,
  regreso_nota text,
  registrado_por uuid not null,
  registrado_por_nombre text not null,
  registrado_en timestamptz not null default now()
);
create index vales_equipo_clues_idx on vales_equipo(clues);
create unique index vale_abierto_unico on vales_equipo(equipo_id) where regreso_en is null and tipo <> 'resguardo';
alter table vales_equipo enable row level security;
revoke all on vales_equipo from anon;
revoke insert, update, delete, truncate on vales_equipo from authenticated;
grant select on vales_equipo to authenticated;
create policy leer on vales_equipo for select to authenticated using (puede_ver_clues(clues));
create trigger vales_equipo_bitacora after insert or update on vales_equipo for each row execute function registrar_bitacora('id', 'con_clues');
select ocultar_columnas('vales_equipo', array['registrado_por']);

create or replace function registrar_vale(p_equipo_id bigint, p_datos jsonb)
returns text language plpgsql security definer set search_path = public as $$
declare e equipos; v_folio text; v_tipo text := p_datos->>'tipo';
begin
  select * into e from equipos where id = p_equipo_id and estado_registro = 'activo';
  if e.id is null then raise exception 'El equipo no existe o fue eliminado del inventario'; end if;
  if not puede_prestar(e.clues) then raise exception 'Solo la unidad dueña, su oficina regional o Coordinación hacen vales'; end if;
  if coalesce(v_tipo, '') not in ('salida_reparacion', 'prestamo', 'resguardo') then raise exception 'Tipo de vale no válido'; end if;
  if coalesce(trim(p_datos->>'entrega'), '') = '' or coalesce(trim(p_datos->>'recibe'), '') = '' then
    raise exception 'Escriba quién entrega y quién recibe';
  end if;
  if coalesce(trim(p_datos->>'motivo'), '') = '' then raise exception 'Escriba el motivo del vale'; end if;
  if v_tipo <> 'resguardo' and exists (select 1 from vales_equipo where equipo_id = e.id and regreso_en is null and tipo <> 'resguardo') then
    raise exception 'El equipo ya tiene un vale de salida sin regreso';
  end if;
  insert into vales_equipo(equipo_id, clues, tipo, entrega, recibe, destino, motivo, accesorios, salida_en, regreso_estimado,
    registrado_por, registrado_por_nombre)
  values (e.id, e.clues, v_tipo, trim(p_datos->>'entrega'), trim(p_datos->>'recibe'), nullif(trim(p_datos->>'destino'), ''),
    trim(p_datos->>'motivo'), nullif(trim(p_datos->>'accesorios'), ''), coalesce(nullif(p_datos->>'salida_en', '')::date, current_date),
    nullif(p_datos->>'regreso_estimado', '')::date, auth.uid(), mi_nombre())
  returning folio into v_folio;
  return v_folio;
end $$;

create or replace function cerrar_vale(p_vale_id bigint, p_fecha date, p_nota text)
returns void language plpgsql security definer set search_path = public as $$
declare v vales_equipo;
begin
  select * into v from vales_equipo where id = p_vale_id for update;
  if v.id is null or not puede_ver_clues(v.clues) then raise exception 'El vale no existe'; end if;
  if not puede_prestar(v.clues) then raise exception 'Solo la unidad dueña, su oficina regional o Coordinación cierran vales'; end if;
  if v.regreso_en is not null then raise exception 'El vale ya está cerrado'; end if;
  if coalesce(p_fecha, current_date) < v.salida_en then raise exception 'El regreso no puede ser antes de la salida'; end if;
  update vales_equipo set regreso_en = coalesce(p_fecha, current_date), regreso_nota = nullif(trim(p_nota), '') where id = v.id;
end $$;

-- 4. Garantía --------------------------------------------------------------------------------------
alter table equipos add column garantia_fin date;
create or replace function fijar_garantia(p_equipo_id bigint, p_fin date)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not es_central() then raise exception 'Solo Coordinación o administrador manejan contratos'; end if;
  update equipos set garantia_fin = p_fin where id = p_equipo_id;
  if not found then raise exception 'El equipo no existe'; end if;
end $$;

-- Vencimientos de contratos (con equipos de la unidad) y garantías en los próximos 60 días o ya vencidos hace 30 (propuesta).
create view vencimientos with (security_invoker = true) as
select 'contrato'::text as tipo, c.id as referencia_id, c.numero as referencia, c.proveedor as detalle, c.vigencia_fin as vence,
       null::text as clues, (select count(*)::int from equipo_contratos ec where ec.contrato_id = c.id and ec.hasta is null) as equipos
from contratos c
where c.vigencia_fin between current_date - 30 and current_date + 60
  and (es_central() or exists (select 1 from equipo_contratos ec join equipos e on e.id = ec.equipo_id
                               where ec.contrato_id = c.id and ec.hasta is null and puede_ver_clues(e.clues)))
union all
select 'garantia', e.id, e.folio, e.nombre_original || coalesce(' · ' || e.marca, '') || coalesce(' ' || e.modelo, ''), e.garantia_fin, e.clues, 1
from equipos e
where e.estado_registro = 'activo' and e.garantia_fin between current_date - 30 and current_date + 60;
revoke all on vencimientos from anon;
grant select on vencimientos to authenticated;

-- 5. Alertas sanitarias ----------------------------------------------------------------------------
create sequence folio_alerta_seq;
create table alertas_sanitarias (
  id bigint generated always as identity primary key,
  folio text not null unique default 'AS-' || lpad(nextval('folio_alerta_seq')::text, 4, '0'),
  fuente text not null check (trim(fuente) <> ''),
  referencia text,
  fecha date not null default current_date,
  titulo text not null check (trim(titulo) <> ''),
  descripcion text,
  marca text not null check (trim(marca) <> ''),
  modelo text,           -- vacío = todos los modelos de la marca
  cnis_clave text references cat_cnis(clave),
  accion text,
  vigente boolean not null default true,
  creada_por uuid not null,
  creada_en timestamptz not null default now()
);
create table alerta_atenciones (
  alerta_id bigint not null references alertas_sanitarias(id),
  equipo_id bigint not null references equipos(id),
  nota text not null,
  atendida_por uuid not null,
  atendida_por_nombre text not null,
  atendida_en timestamptz not null default now(),
  primary key (alerta_id, equipo_id)
);
alter table alertas_sanitarias enable row level security;
alter table alerta_atenciones enable row level security;
revoke all on alertas_sanitarias, alerta_atenciones from anon;
revoke insert, update, delete, truncate on alertas_sanitarias, alerta_atenciones from authenticated;
grant select on alertas_sanitarias, alerta_atenciones to authenticated;
create policy leer on alertas_sanitarias for select to authenticated using (mi_nivel() is not null);
create policy leer on alerta_atenciones for select to authenticated using (puede_ver_equipo(equipo_id));
create trigger alertas_sanitarias_bitacora after insert or update on alertas_sanitarias for each row execute function registrar_bitacora('id', 'sin_clues');
create trigger alerta_atenciones_bitacora after insert on alerta_atenciones for each row execute function registrar_bitacora('alerta_id', 'sin_clues');
select ocultar_columnas('alertas_sanitarias', array['creada_por']);
select ocultar_columnas('alerta_atenciones', array['atendida_por']);

create or replace function normalizar_txt(t text) returns text language sql immutable as $$
  select regexp_replace(translate(lower(coalesce(t, '')), 'áéíóúü', 'aeiouu'), '[^a-z0-9]', '', 'g') $$;

-- Equipos que coinciden con una alerta (marca y, si se dio, modelo; sin distinguir mayúsculas, espacios ni guiones).
create view alertas_equipos with (security_invoker = true) as
select a.id as alerta_id, a.folio as alerta, e.id as equipo_id, e.folio, e.clues, u.nombre as unidad, u.oficina_id,
       e.nombre_original, e.marca, e.modelo, e.serie, e.estado,
       t.atendida_en, t.nota, t.atendida_por_nombre
from alertas_sanitarias a
join equipos e on e.estado_registro = 'activo' and normalizar_txt(e.marca) = normalizar_txt(a.marca)
  and (coalesce(trim(a.modelo), '') = '' or normalizar_txt(e.modelo) like '%' || normalizar_txt(a.modelo) || '%')
  and (a.cnis_clave is null or e.cnis_clave = a.cnis_clave)
join unidades u on u.clues = e.clues
left join alerta_atenciones t on t.alerta_id = a.id and t.equipo_id = e.id;
revoke all on alertas_equipos from anon;
grant select on alertas_equipos to authenticated;

-- Avisos: nuevo tipo; los de alertas sanitarias también los ve la unidad.
alter table avisos drop constraint avisos_tipo_check;
alter table avisos add constraint avisos_tipo_check check (tipo in ('falla_riesgo_alto', 'alerta_sanitaria'));
drop policy leer on avisos;
create policy leer on avisos for select to authenticated
  using (puede_ver_clues(clues) and (tipo = 'alerta_sanitaria' or mi_nivel() <> 'unidad'));
create or replace function marcar_avisos_leidos(p_ids bigint[])
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into avisos_leidos(aviso_id, user_id)
  select a.id, auth.uid() from avisos a
  where a.id = any(p_ids) and puede_ver_clues(a.clues) and (a.tipo = 'alerta_sanitaria' or mi_nivel() <> 'unidad')
  on conflict do nothing;
end $$;

create or replace function registrar_alerta_sanitaria(p_datos jsonb)
returns text language plpgsql security definer set search_path = public as $$
declare a alertas_sanitarias;
begin
  if not es_central() then raise exception 'Solo Coordinación o administrador registran alertas sanitarias'; end if;
  if coalesce(trim(p_datos->>'titulo'), '') = '' then raise exception 'Escriba el título de la alerta'; end if;
  if coalesce(trim(p_datos->>'fuente'), '') = '' then raise exception 'Escriba la fuente de la alerta'; end if;
  if coalesce(trim(p_datos->>'marca'), '') = '' then raise exception 'Escriba la marca del equipo afectado'; end if;
  insert into alertas_sanitarias(fuente, referencia, fecha, titulo, descripcion, marca, modelo, cnis_clave, accion, creada_por)
  values (trim(p_datos->>'fuente'), nullif(trim(p_datos->>'referencia'), ''), coalesce(nullif(p_datos->>'fecha', '')::date, current_date),
    trim(p_datos->>'titulo'), nullif(trim(p_datos->>'descripcion'), ''), trim(p_datos->>'marca'), nullif(trim(p_datos->>'modelo'), ''),
    nullif(p_datos->>'cnis_clave', ''), nullif(trim(p_datos->>'accion'), ''), auth.uid())
  returning * into a;
  -- Un aviso por unidad con equipos afectados.
  insert into avisos(tipo, clues, referencia, titulo, detalle)
  select 'alerta_sanitaria', x.clues, a.folio, 'Alerta sanitaria: ' || a.titulo,
    count(*) || ' equipo(s) ' || a.marca || coalesce(' ' || a.modelo, '') || ' en ' || min(u.nombre) || '. ' || coalesce(a.accion, '')
  from equipos x join unidades u on u.clues = x.clues
  where x.estado_registro = 'activo' and normalizar_txt(x.marca) = normalizar_txt(a.marca)
    and (coalesce(trim(a.modelo), '') = '' or normalizar_txt(x.modelo) like '%' || normalizar_txt(a.modelo) || '%')
    and (a.cnis_clave is null or x.cnis_clave = a.cnis_clave)
  group by x.clues;
  return a.folio;
end $$;

create or replace function cerrar_alerta_sanitaria(p_id bigint)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not es_central() then raise exception 'Solo Coordinación o administrador registran alertas sanitarias'; end if;
  update alertas_sanitarias set vigente = false where id = p_id;
  if not found then raise exception 'La alerta no existe'; end if;
end $$;

create or replace function atender_alerta(p_alerta_id bigint, p_equipo_id bigint, p_nota text)
returns void language plpgsql security definer set search_path = public as $$
declare e equipos;
begin
  select * into e from equipos where id = p_equipo_id;
  if e.id is null or not puede_prestar(e.clues) then raise exception 'Solo la unidad dueña, su oficina regional o Coordinación atienden la alerta'; end if;
  if not exists (select 1 from alertas_sanitarias where id = p_alerta_id and vigente) then raise exception 'La alerta no existe o ya se cerró'; end if;
  if coalesce(trim(p_nota), '') = '' then raise exception 'Escriba qué se hizo con el equipo'; end if;
  insert into alerta_atenciones(alerta_id, equipo_id, nota, atendida_por, atendida_por_nombre)
  values (p_alerta_id, p_equipo_id, trim(p_nota), auth.uid(), mi_nombre())
  on conflict (alerta_id, equipo_id) do update set nota = excluded.nota, atendida_por = excluded.atendida_por,
    atendida_por_nombre = excluded.atendida_por_nombre, atendida_en = now();
end $$;

revoke execute on function guardar_insumo, registrar_vale, cerrar_vale, fijar_garantia, registrar_alerta_sanitaria,
  cerrar_alerta_sanitaria, atender_alerta from public, anon;
grant execute on function guardar_insumo, registrar_vale, cerrar_vale, fijar_garantia, registrar_alerta_sanitaria,
  cerrar_alerta_sanitaria, atender_alerta, normalizar_txt to authenticated;
