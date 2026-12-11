-- Inventario de equipos, costos (aparte) y clasificación heredada del CNIS.
create type estado_funcional as enum ('funcional','no_funcional','espera_baja');
create type estado_registro as enum ('activo','baja');
create sequence folio_seq;

create table equipos (
  id bigint generated always as identity primary key,
  folio text not null unique default 'EM-' || lpad(nextval('folio_seq')::text, 6, '0'),
  clues text not null references unidades(clues),
  area_id int references areas(id),
  area_original text,
  nombre_original text not null,
  cnis_clave text references cat_cnis(clave),
  marca text,
  modelo text,
  serie text,
  num_inventario text,
  anio_adquisicion smallint,
  estado estado_funcional not null,
  nivel_tecnologico nivel_tec,
  criticidad smallint check (criticidad between 1 and 3),
  clasificacion_ajustada boolean not null default false,
  tipo_mantenimiento text,
  contrato text,
  estado_registro estado_registro not null default 'activo',
  importacion_id bigint,
  archivo_origen text,
  creado_en timestamptz not null default now()
);
create index equipos_clues_idx on equipos(clues);
create index equipos_cnis_idx on equipos(cnis_clave);
create index equipos_serie_idx on equipos(clues, serie);

-- Costo por equipo: tabla aparte para poder ocultarla por completo a unidades y oficinas.
create table equipo_costos (
  equipo_id bigint primary key references equipos(id),
  costo numeric not null
);

create or replace function equipos_heredar_clasificacion() returns trigger
language plpgsql set search_path = public as $$
begin
  if not new.clasificacion_ajustada and new.cnis_clave is not null then
    select nivel_tecnologico, criticidad into new.nivel_tecnologico, new.criticidad
    from cat_cnis where clave = new.cnis_clave;
  end if;
  return new;
end $$;
create trigger equipos_heredar_clasificacion
  before insert or update of cnis_clave, clasificacion_ajustada on equipos
  for each row execute function equipos_heredar_clasificacion();

create or replace function cnis_propagar_clasificacion() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update equipos set nivel_tecnologico = new.nivel_tecnologico, criticidad = new.criticidad
  where cnis_clave = new.clave and not clasificacion_ajustada;
  return new;
end $$;
create trigger cnis_propagar_clasificacion
  after update of nivel_tecnologico, criticidad on cat_cnis
  for each row execute function cnis_propagar_clasificacion();
