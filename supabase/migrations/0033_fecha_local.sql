-- La fecha de "hoy" es la de San Luis Potosí.
-- La base trabaja en hora universal (UTC): current_date cambiaba de día a las 6 p. m., y los préstamos, devoluciones, vales,
-- servicios, contratos, visitas y alertas sin fecha capturados después de esa hora quedaban con el día siguiente.
-- Regla para lo que sigue: una función que use current_date o convierta entre fecha y hora lleva
--   set timezone to 'America/Mexico_City'
-- y las vistas y valores por defecto usan hoy_local(). La prueba 33_fecha_local lo vigila.
-- No modifica registros existentes.

create function hoy_local() returns date language sql stable set search_path = public as
$$ select (now() at time zone 'America/Mexico_City')::date $$;
-- Las vistas corren con los permisos de quien consulta.
revoke execute on function hoy_local from public, anon;
grant execute on function hoy_local to authenticated, service_role;

-- 1. Valores por defecto
alter table prestamos alter column prestado_en set default hoy_local();
alter table vales_equipo alter column salida_en set default hoy_local();
alter table alertas_sanitarias alter column fecha set default hoy_local();

-- 2. Funciones: solo cambia la zona horaria con la que corren; su contenido y permisos quedan igual.
alter function registrar_devolucion(bigint) set timezone to 'America/Mexico_City';
alter function reasignar_equipo(bigint, text, text) set timezone to 'America/Mexico_City';
alter function dar_baja(bigint, text) set timezone to 'America/Mexico_City';
alter function crear_visita(text, date, numeric, jsonb) set timezone to 'America/Mexico_City';
alter function asignar_contrato(bigint, bigint, date) set timezone to 'America/Mexico_City';
alter function cerrar_contrato_equipo(bigint, bigint, date) set timezone to 'America/Mexico_City';
alter function registrar_servicio(bigint, jsonb) set timezone to 'America/Mexico_City';
alter function registrar_vale(bigint, jsonb) set timezone to 'America/Mexico_City';
alter function cerrar_vale(bigint, date, text) set timezone to 'America/Mexico_City';
alter function registrar_alerta_sanitaria(jsonb) set timezone to 'America/Mexico_City';
-- El filtro por día de la bitácora cortaba a las 6 p. m.
alter function consultar_bitacora(date, date, text, text, text, uuid, text, int, int) set timezone to 'America/Mexico_City';

-- 3. Vistas: misma definición que en 0026 y 0027, con hoy_local().
create or replace view calendario_preventivo with (security_invoker = true) as
with base as (
  select e.id as equipo_id, e.folio, e.clues, u.nombre as unidad, u.oficina_id, o.nombre as oficina,
         e.nombre_original, e.cnis_clave, c.nombre as nombre_cnis, e.marca, e.modelo, e.serie, a.nombre as area,
         coalesce(e.criticidad, c.criticidad) as criticidad, e.estado,
         coalesce(e.frecuencia_preventivo, c.frecuencia_preventivo)::int as frecuencia,
         (e.frecuencia_preventivo is not null) as frecuencia_propia,
         (select max(s.fecha) from servicios_equipo s where s.equipo_id = e.id and s.tipo = 'preventivo') as ultimo
  from equipos e join unidades u on u.clues = e.clues join oficinas_regionales o on o.id = u.oficina_id
  left join cat_cnis c on c.clave = e.cnis_clave left join areas a on a.id = e.area_id
  where e.estado_registro = 'activo')
select b.*, p.proximo,
  case when b.frecuencia is null then 'sin_frecuencia'
       when b.ultimo is null then 'sin_registro'
       when p.proximo < hoy_local() then 'vencido'
       when p.proximo <= hoy_local() + 30 then 'proximo'
       else 'al_corriente' end as estado_preventivo
from base b cross join lateral (select (b.ultimo + make_interval(months => b.frecuencia))::date as proximo) p;

create or replace view vencimientos with (security_invoker = true) as
select 'contrato'::text as tipo, c.id as referencia_id, c.numero as referencia, c.proveedor as detalle, c.vigencia_fin as vence,
       null::text as clues, (select count(*)::int from equipo_contratos ec where ec.contrato_id = c.id and ec.hasta is null) as equipos
from contratos c
where c.vigencia_fin between hoy_local() - 30 and hoy_local() + 60
  and (es_central() or exists (select 1 from equipo_contratos ec join equipos e on e.id = ec.equipo_id
                               where ec.contrato_id = c.id and ec.hasta is null and puede_ver_clues(e.clues)))
union all
select 'garantia', e.id, e.folio, e.nombre_original || coalesce(' · ' || e.marca, '') || coalesce(' ' || e.modelo, ''), e.garantia_fin, e.clues, 1
from equipos e
where e.estado_registro = 'activo' and e.garantia_fin between hoy_local() - 30 and hoy_local() + 60;
