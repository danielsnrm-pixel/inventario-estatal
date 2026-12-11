-- Catálogos: oficinas regionales, unidades (CLUES), CNIS y áreas estándar.
create type nivel_tec as enum ('alta','mediana','baja');

create table oficinas_regionales (
  id serial primary key,
  nombre text not null unique
);

create table unidades (
  clues text primary key,
  nombre text not null,
  tipo text,
  nivel_atencion text,
  oficina_id int not null references oficinas_regionales(id),
  es_hospital boolean not null default false,
  puede_dar_altas boolean not null default false
);

create table cat_cnis (
  clave text primary key,
  nombre text not null,
  tipo_bien text,
  nivel_tecnologico nivel_tec not null,
  criticidad smallint not null check (criticidad between 1 and 3)
);

-- Costo de referencia por clave CNIS: tabla aparte, solo visible para Coordinación y administrador.
create table cnis_costos (
  clave text primary key references cat_cnis(clave),
  costo_referencia numeric not null
);

create table areas (
  id serial primary key,
  nombre text not null unique
);
