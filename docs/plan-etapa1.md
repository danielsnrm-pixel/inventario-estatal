# Plataforma de Inventario Estatal — Etapa 1 (base de datos) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Base de datos estatal de equipo médico en Supabase, con permisos por jerarquía, bitácora inmutable, solicitudes de cambio, altas habilitables, préstamos, importación, y una app web mínima para consultar, filtrar, descargar y operar esos flujos.

**Architecture:** Toda la lógica de permisos y bitácora vive en PostgreSQL (RLS + triggers + funciones RPC `security definer`), de modo que la app es una página estática delgada que solo llama a Supabase. Las migraciones SQL se prueban con pgTAP en una instancia local de Supabase; la app se prueba con Playwright contra esa misma instancia.

**Tech Stack:** Supabase (PostgreSQL 15+, Auth, RLS), Supabase CLI, pgTAP, HTML + JS (ES modules) con `@supabase/supabase-js` v2 y SheetJS para Excel, Playwright.

**Spec:** `/mnt/project-files/diseno/2026-12-11-plataforma-inventario-estatal-etapa1-diseno.md` (también como Claude Doc: https://claude.ai/artifact/1i8tXyiXUWA1Qa2Qp8CtnR)

## Global Constraints

- Niveles de usuario: `unidad`, `oficina_regional`, `coordinacion`, `admin`.
- Unidad y oficina regional nunca leen costos (ni por tabla, vista, RPC ni descarga).
- Cada usuario de unidad solo ve su CLUES (más los equipos que tiene en préstamo); oficina regional solo sus unidades.
- Nada se borra físicamente: `DELETE` sobre equipos, solicitudes, préstamos y bitácora está prohibido para todos los roles de la app.
- La bitácora no admite `UPDATE` ni `DELETE`, ni siquiera para `admin`.
- Estado funcional: `funcional`, `no_funcional`, `espera_baja`. Estado del registro: `activo`, `baja`.
- Nivel tecnológico: `alta`, `mediana`, `baja`. Criticidad: 1, 2, 3.
- Folio interno: `EM-` + 6 dígitos (`EM-000001`), único y permanente.
- Cambios a serie, marca, modelo, número de inventario y año de adquisición desde unidad u oficina regional solo por solicitud autorizada por `coordinacion` o `admin`.
- Clave CNIS, clasificación, costo y mantenimiento solo los cambian `coordinacion` y `admin`.
- Unidad cambia directo solo `area_id` y `estado`.
- Textos de interfaz en español.

## Review Focus

1. Un usuario de unidad que llama la API REST directamente con el `id` de un equipo de otra unidad → recibe 0 filas (Task 3).
2. Un usuario de unidad que hace `UPDATE equipos SET serie=...` directo por la API → error, nada cambia, nada en bitácora (Task 3).
3. Cualquier rol que intenta `DELETE` en equipos o bitácora → error (Task 2, Task 3).
4. Archivo de importación con una serie repetida dentro de la misma unidad, o CLUES/CNIS inexistente → ese renglón se rechaza con motivo y el resto entra (Task 7).
5. Unidad que recibe un equipo en préstamo → lo ve, pero no ve su costo ni puede cambiarle serie, área ni estado (Task 6).

---

## File Structure

```
plataforma-inventario/
├── supabase/
│   ├── config.toml                      (generado por `supabase init`)
│   ├── migrations/
│   │   ├── 0001_catalogos.sql           oficinas, unidades, cat_cnis, areas
│   │   ├── 0002_perfiles.sql            perfiles de usuario + funciones de contexto
│   │   ├── 0003_equipos.sql             equipos, folio, costos, clasificación heredada
│   │   ├── 0004_bitacora.sql            bitácora + trigger genérico
│   │   ├── 0005_permisos.sql            RLS y guardia de columnas
│   │   ├── 0006_solicitudes.sql         solicitudes de cambio + autorizar
│   │   ├── 0007_altas_bajas.sql         alta habilitable, baja y reversión
│   │   ├── 0008_prestamos.sql           préstamos y reasignación
│   │   ├── 0009_importacion.sql         importaciones + importar_equipos
│   │   ├── 0010_endurecimiento.sql      ajustes de la revisión
│   │   ├── 0011_unidades_por_region.sql registrar unidad al importar, unidades visibles por región
│   │   ├── 0012_directorios_bitacora_admin.sql directorios de personal y proveedores; bitácora solo admin
│   │   └── 0013_usuarios_y_2fa.sql      alta/baja por admin y Coordinación, 2FA obligatoria central
│   ├── functions/gestionar-usuario/     invitar, desactivar, reactivar, reiniciar 2FA (llave de servicio)
├── .github/workflows/pages.yml          publica app/ en GitHub Pages (beta)
├── deploy/godaddy/                      .htaccess y pasos para pasar a GoDaddy
│   ├── seed.sql                         datos mínimos de prueba (2 oficinas, 3 unidades, 5 CNIS, usuarios por nivel)
│   └── tests/
│       ├── 01_catalogos.test.sql … 09_importacion.test.sql   (pgTAP, uno por migración)
│       └── helpers.sql                   `login_como(email)` para simular usuarios
├── app/
│   ├── index.html                       login + shell
│   ├── js/config.js                     SUPABASE_URL, SUPABASE_ANON_KEY
│   ├── js/api.js                        cliente y llamadas
│   ├── js/inventario.js                 tabla, filtros, edición área/estado, descarga Excel
│   ├── js/solicitudes.js                crear / autorizar solicitudes
│   ├── js/prestamos.js                  registrar préstamo / devolución
│   └── js/admin.js                      permisos de alta, usuarios, importación
├── tests/e2e/*.spec.js                  Playwright
└── README.md                            instalación y despliegue
```

---

### Task 1: Proyecto, catálogos y perfiles

**Files:**
- Create: `supabase/` (via `supabase init`), `supabase/migrations/0001_catalogos.sql`, `0002_perfiles.sql`, `supabase/seed.sql`, `supabase/tests/helpers.sql`, `01_catalogos.test.sql`, `02_perfiles.test.sql`, `README.md`

**Interfaces:**
- Produces:
  - `oficinas_regionales(id serial pk, nombre text unique not null)`
  - `unidades(clues text pk, nombre text not null, tipo text, nivel_atencion text, oficina_id int not null references oficinas_regionales, es_hospital boolean not null default false)`
  - `cat_cnis(clave text pk, nombre text not null, tipo_bien text, nivel_tecnologico nivel_tec not null, criticidad smallint not null check (criticidad between 1 and 3), costo_referencia numeric)` — `costo_referencia` revocado a `authenticated` (lectura de costo solo vía `costo_cnis` en Task 3)
  - `areas(id serial pk, nombre text unique not null)`
  - enums `nivel_usuario('unidad','oficina_regional','coordinacion','admin')`, `nivel_tec('alta','mediana','baja')`
  - `perfiles(user_id uuid pk references auth.users, nombre text not null, nivel nivel_usuario not null, clues text references unidades, oficina_id int references oficinas_regionales, activo boolean not null default true)` con check: `unidad` ⇒ `clues` no nulo; `oficina_regional` ⇒ `oficina_id` no nulo
  - `unidades.puede_dar_altas boolean not null default false`
  - Funciones `stable security definer`: `mi_nivel() returns nivel_usuario`, `mi_clues() returns text`, `mi_oficina() returns int`, `es_central() returns boolean` (coordinacion o admin, y activo). Usuario inactivo o sin perfil ⇒ `mi_nivel()` null.
  - `helpers.sql`: `login_como(p_email text)` que fija `request.jwt.claims` y `role = authenticated`.

- [ ] **Step 1:** `supabase init` y `supabase start`; verificar `supabase status` muestra API y DB arriba.
- [ ] **Step 2: Tests fallidos** — `01_catalogos.test.sql`: `has_table` para las 4 tablas; insertar CNIS con criticidad 4 lanza error; `02_perfiles.test.sql`: perfil `unidad` sin clues lanza error; tras `login_como('unidad.a@test')` `mi_clues()` = `'SLTEST000001'`; tras `login_como('inactivo@test')` `mi_nivel()` is null; `es_central()` true para `coord@test`, false para `unidad.a@test`.
- [ ] **Step 3:** `supabase test db` → FAIL.
- [ ] **Step 4:** Escribir migraciones 0001–0002 y `seed.sql` (oficinas `Huasteca Norte`, `Centro`; unidades `SLTEST000001` hospital y `SLTEST000002` centro de salud en `Centro`, `SLTEST000003` en `Huasteca Norte`; usuarios `unidad.a@test`, `unidad.b@test` (SLTEST000002), `unidad.c@test` (SLTEST000003), `regional.centro@test`, `coord@test`, `admin@test`, `inactivo@test`).
- [ ] **Step 5:** `supabase db reset && supabase test db` → PASS.
- [ ] **Step 6:** Commit `feat: catálogos y perfiles`.

### Task 2: Equipos, costos y bitácora

**Files:**
- Create: `0003_equipos.sql`, `0004_bitacora.sql`, `03_equipos.test.sql`, `04_bitacora.test.sql`

**Interfaces:**
- Consumes: Task 1.
- Produces:
  - enums `estado_funcional('funcional','no_funcional','espera_baja')`, `estado_registro('activo','baja')`
  - `equipos(id bigint identity pk, folio text unique not null default 'EM-' || lpad(nextval('folio_seq')::text, 6, '0'), clues text not null references unidades, area_id int references areas, area_original text, nombre_original text not null, cnis_clave text references cat_cnis, marca text, modelo text, serie text, num_inventario text, anio_adquisicion smallint, estado estado_funcional not null, nivel_tecnologico nivel_tec, criticidad smallint check (criticidad between 1 and 3), clasificacion_ajustada boolean not null default false, tipo_mantenimiento text, contrato text, estado_registro estado_registro not null default 'activo', importacion_id bigint, archivo_origen text, creado_en timestamptz default now())`
  - `equipo_costos(equipo_id bigint pk references equipos, costo numeric not null)`
  - Trigger `equipos_heredar_clasificacion` (before insert/update of `cnis_clave`): si `clasificacion_ajustada` es false copia nivel y criticidad de `cat_cnis`.
  - Trigger `cnis_propagar_clasificacion` (after update on `cat_cnis`): actualiza equipos con esa clave y `clasificacion_ajustada = false`.
  - `bitacora(id bigint identity pk, en timestamptz not null default now(), user_id uuid, nivel nivel_usuario, tabla text not null, registro_id text not null, accion text not null, dato text, antes jsonb, despues jsonb, solicitud_id bigint, clues text)` — `accion` ∈ `alta, modificacion, baja, reversion_baja, importacion, cambio_autorizado, prestamo, devolucion, reasignacion, permiso_altas`.
  - Función `registrar_bitacora()` trigger genérico: una fila por columna cambiada en UPDATE; una fila con `despues` completo en INSERT; toma la acción de `current_setting('app.accion', true)` o `'modificacion'`. Se aplica a `equipos`, `equipo_costos`, `unidades` (columna `puede_dar_altas`) y, en tareas siguientes, `solicitudes_cambio`, `prestamos`.
  - Revocar `UPDATE, DELETE` sobre `bitacora` a `authenticated`, `anon` y `service_role`; trigger `bitacora_inmutable` que lanza excepción en UPDATE/DELETE (cubre también al dueño).

- [ ] **Step 1: Tests fallidos** — folio del primer equipo = `'EM-000001'`; equipo con CNIS de criticidad 1 hereda 1; cambiar criticidad del CNIS a 2 actualiza el equipo heredado y no el que tiene `clasificacion_ajustada = true`; UPDATE de `estado` crea 1 fila en bitácora con `antes->>'estado' = 'funcional'` y `despues->>'estado' = 'no_funcional'`; `UPDATE bitacora` y `DELETE FROM bitacora` como `postgres` lanzan error.
- [ ] **Step 2:** `supabase test db` → FAIL.
- [ ] **Step 3:** Escribir 0003–0004.
- [ ] **Step 4:** `supabase db reset && supabase test db` → PASS.
- [ ] **Step 5:** Commit `feat: equipos, clasificación heredada y bitácora`.

### Task 3: Permisos (RLS y guardia de columnas)

**Files:**
- Create: `0005_permisos.sql`, `05_permisos.test.sql`

**Interfaces:**
- Consumes: Tasks 1–2.
- Produces:
  - `puede_ver_clues(p_clues text) returns boolean` (admin/coord: todo; regional: unidades de `mi_oficina()`; unidad: `mi_clues()`).
  - Políticas RLS en `equipos` SELECT: `puede_ver_clues(clues)` o equipo en préstamo activo hacia `mi_clues()` (la tabla `prestamos` llega en Task 6; aquí la política usa la función `en_prestamo_a(equipo_id, clues) returns boolean` creada como stub que devuelve false y que Task 6 reemplaza).
  - `equipos` UPDATE: `puede_ver_clues(clues)`; sin INSERT ni DELETE directo para no centrales (altas solo por RPC en Task 5).
  - Trigger `equipos_guardia_columnas` (before update): si no `es_central()`, cualquier cambio fuera de `area_id` y `estado` lanza `'Solo puede cambiar área o estado; para otros datos envíe una solicitud'`; oficina regional no cambia nada (pendiente en spec → por defecto sin permiso de edición). Se salta cuando `current_setting('app.rpc', true) = 'on'` (lo fijan las RPC internas).
  - `equipo_costos`, `cat_cnis.costo_referencia`: solo `es_central()`. Vista `costo_cnis(clave, costo_referencia)` con `security_invoker` y filtro `es_central()`.
  - `bitacora` SELECT: `es_central()` o `puede_ver_clues(clues)`.
  - `perfiles`: cada quien lee el suyo; `es_central()` lee todos; solo `admin` escribe.
  - Sin DELETE en ninguna tabla para `authenticated`.

- [ ] **Step 1: Tests fallidos** — como `unidad.a@test`: `select count(*) from equipos where clues='SLTEST000003'` = 0; `update equipos set estado='no_funcional'` en su equipo → 1 fila; `update equipos set serie='X'` → throws con el mensaje exacto; `delete from equipos` → throws o 0 filas y el equipo sigue; `select * from equipo_costos` → 0 filas; `select costo_referencia from cat_cnis` → error de permiso. Como `regional.centro@test`: ve SLTEST000001 y SLTEST000002, no SLTEST000003. Como `inactivo@test`: 0 equipos. Como `coord@test`: ve todo y lee costos.
- [ ] **Step 2:** FAIL. **Step 3:** escribir 0005. **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat: permisos por jerarquía`.

### Task 4: Solicitudes de cambio

**Files:**
- Create: `0006_solicitudes.sql`, `06_solicitudes.test.sql`

**Interfaces:**
- Consumes: Tasks 1–3.
- Produces:
  - `solicitudes_cambio(id bigint identity pk, equipo_id bigint not null references equipos, campo text not null check (campo in ('serie','marca','modelo','num_inventario','anio_adquisicion')), valor_actual text, valor_nuevo text not null, motivo text not null, solicitada_por uuid not null, solicitada_en timestamptz default now(), estado text not null default 'pendiente' check (estado in ('pendiente','autorizada','rechazada')), resuelta_por uuid, resuelta_en timestamptz, comentario text)`
  - RPC `solicitar_cambio(p_equipo_id bigint, p_campo text, p_valor_nuevo text, p_motivo text) returns bigint` — exige `puede_ver_clues` del equipo.
  - RPC `resolver_solicitud(p_id bigint, p_autorizar boolean, p_comentario text) returns void` — solo `es_central()`; si autoriza aplica el cambio con `app.accion='cambio_autorizado'` y `solicitud_id` en bitácora; solicitud ya resuelta → error `'La solicitud ya fue resuelta'`.
  - RLS: el solicitante ve las de sus unidades; central ve todas.

- [ ] **Step 1: Tests fallidos** — unidad solicita cambio de serie: equipo no cambia, solicitud `pendiente`; unidad llama `resolver_solicitud` → throws; coord autoriza → serie nueva, bitácora con `accion='cambio_autorizado'` y `solicitud_id`; resolver de nuevo → throws mensaje exacto; rechazo deja equipo igual y guarda comentario.
- [ ] **Step 2:** FAIL. **Step 3:** escribir 0006. **Step 4:** PASS. **Step 5:** Commit `feat: solicitudes de cambio`.

### Task 5: Altas habilitables, bajas y reversión

**Files:**
- Create: `0007_altas_bajas.sql`, `07_altas_bajas.test.sql`

**Interfaces:**
- Consumes: Tasks 1–4.
- Produces:
  - RPC `habilitar_altas(p_clues text, p_habilitar boolean) returns void` — solo `es_central()`; bitácora `accion='permiso_altas'`.
  - RPC `dar_alta_equipo(p_clues text, p_nombre_original text, p_marca text, p_modelo text, p_serie text, p_num_inventario text, p_area_id int, p_estado estado_funcional, p_anio smallint) returns text` (devuelve folio) — unidad solo si es su CLUES y `puede_dar_altas`; central siempre. Equipo queda con `cnis_clave` null ("pendiente de clave CNIS").
  - RPC `dar_baja(p_equipo_id bigint, p_motivo text)` y `revertir_baja(p_equipo_id bigint, p_motivo text)` — solo `es_central()`; acciones `baja` / `reversion_baja`.
  - Vista `equipos_pendientes_cnis` (central).

- [ ] **Step 1: Tests fallidos** — unidad sin permiso → `dar_alta_equipo` throws `'Su unidad no tiene habilitadas las altas'`; coord habilita → unidad da alta, recibe folio, equipo con `cnis_clave` null aparece en la vista; coord retira permiso → nueva alta throws; unidad llama `dar_baja` → throws; coord da baja → `estado_registro='baja'`, fila sigue existiendo; revertir → `activo`; bitácora tiene `permiso_altas`, `alta`, `baja`, `reversion_baja`.
- [ ] **Step 2:** FAIL. **Step 3:** escribir 0007. **Step 4:** PASS. **Step 5:** Commit `feat: altas habilitables y bajas`.

### Task 6: Préstamos y reasignación

**Files:**
- Create: `0008_prestamos.sql`, `08_prestamos.test.sql`

**Interfaces:**
- Consumes: Tasks 1–5 (reemplaza `en_prestamo_a`).
- Produces:
  - `prestamos(id bigint identity pk, equipo_id bigint not null references equipos, clues_origen text not null, clues_destino text not null references unidades, motivo text, prestado_en date not null default current_date, devuelto_en date, registrado_por uuid not null)`; índice único parcial: un préstamo abierto por equipo.
  - `en_prestamo_a(p_equipo_id bigint, p_clues text) returns boolean` real.
  - RPC `registrar_prestamo(p_equipo_id bigint, p_clues_destino text, p_motivo text) returns bigint` — unidad dueña o central; destino ≠ origen.
  - RPC `registrar_devolucion(p_prestamo_id bigint) returns void` — unidad dueña o central.
  - RPC `reasignar_equipo(p_equipo_id bigint, p_clues_nueva text, p_motivo text)` — solo central; cierra préstamo abierto si lo hay; acción `reasignacion`.
  - La guardia de columnas impide a la unidad destino cualquier UPDATE sobre equipos prestados.

- [ ] **Step 1: Tests fallidos** — unidad A presta a B: B ve el equipo, B no ve costo, B `update estado` → throws; segundo préstamo abierto del mismo equipo → throws; devolución → B deja de verlo; B intenta devolver → throws; unidad llama `reasignar_equipo` → throws; coord reasigna → `clues` nueva y bitácora `reasignacion`.
- [ ] **Step 2:** FAIL. **Step 3:** escribir 0008. **Step 4:** PASS. **Step 5:** Commit `feat: préstamos entre unidades`.

### Task 7: Importación

**Files:**
- Create: `0009_importacion.sql`, `09_importacion.test.sql`, `docs/formato_carga.md` (columnas del archivo de carga)

**Interfaces:**
- Consumes: Tasks 1–6.
- Produces:
  - `importaciones(id bigint identity pk, archivo text not null, hecha_por uuid not null, hecha_en timestamptz default now(), total int, aceptados int, rechazados int, rechazos jsonb)`
  - RPC `importar_equipos(p_archivo text, p_filas jsonb) returns importaciones` — solo `admin`. Cada fila: `clues, area, area_original, nombre_original, cnis_clave, marca, modelo, serie, num_inventario, estado, anio_adquisicion, tipo_mantenimiento, contrato, costo`. Rechaza la fila (con `{fila, motivo}` en `rechazos`) si: CLUES inexistente, CNIS no vacío e inexistente, estado inválido, o serie no vacía ya existente en la misma CLUES (en base o en el mismo archivo). Área inexistente se crea. Acción de bitácora `importacion` con `importacion_id`.

- [ ] **Step 1: Tests fallidos** — archivo de 4 filas (1 válida, 1 CLUES falsa, 1 serie repetida, 1 estado `'roto'`) → `aceptados=1`, `rechazados=3`, motivos exactos `'CLUES inexistente'`, `'Serie repetida en la unidad'`, `'Estado inválido'`; coord llama la RPC → throws; equipo aceptado tiene `archivo_origen` e `importacion_id`.
- [ ] **Step 2:** FAIL. **Step 3:** escribir 0009 y `formato_carga.md`. **Step 4:** PASS. **Step 5:** Commit `feat: importación de inventario`.

### Task 8: App web — login, inventario, filtros y descarga

**Files:**
- Create: `app/index.html`, `app/js/config.js`, `app/js/api.js`, `app/js/inventario.js`, `tests/e2e/inventario.spec.js`, `package.json` (Playwright)

**Interfaces:**
- Consumes: tablas y RPC de Tasks 1–7 vía `supabase-js`.
- Produces: `api.js` exporta `login(email, password)`, `miPerfil()`, `listarEquipos(filtros)`, `actualizarEquipo(id, {area_id?, estado?})`, `descargarExcel(filas, nombreArchivo)`.
- Pantalla: tabla con columnas folio, área, equipo (CNIS o nombre original), marca, modelo, serie, inventario, estado, nivel, criticidad; filtros por área, estado, nivel tecnológico, criticidad, texto libre; columna costo solo si `es_central`. Edición en línea de área y estado. Botón "Descargar Excel" exporta lo filtrado.

- [ ] **Step 1: Tests fallidos** — `unidad.a@test` inicia sesión y ve solo equipos de SLTEST000001 y no ve la columna Costo; filtra por estado `no_funcional` y la tabla solo muestra esos; cambia estado de un equipo y tras recargar persiste; descarga produce `.xlsx` con el mismo número de filas que la tabla filtrada; `coord@test` ve la columna Costo.
- [ ] **Step 2:** `npx playwright test tests/e2e/inventario.spec.js` → FAIL. **Step 3:** implementar. **Step 4:** PASS. **Step 5:** Commit `feat: app de inventario`.

### Task 9: App web — solicitudes, altas, préstamos y administración

**Files:**
- Create: `app/js/solicitudes.js`, `app/js/prestamos.js`, `app/js/admin.js`, `tests/e2e/flujos.spec.js`

**Interfaces:**
- Consumes: RPC de Tasks 4–7 y `api.js` de Task 8.
- Pantallas: botón "Solicitar cambio" en cada equipo; bandeja de solicitudes pendientes (central) con Autorizar / Rechazar + comentario; "Dar de alta equipo" visible solo si la unidad tiene altas habilitadas; "Prestar" / "Registrar devolución"; panel central: habilitar altas por unidad, equipos pendientes de CNIS, dar de baja / revertir; panel admin: importar archivo `.xlsx` (SheetJS → `importar_equipos`) mostrando aceptados y rechazos.

- [ ] **Step 1: Tests fallidos** — unidad solicita cambio de serie y coord lo autoriza desde la bandeja; botón "Dar de alta" ausente hasta que coord habilita; unidad A presta a B y B ve el equipo marcado "En préstamo"; admin importa el archivo de 4 filas de Task 7 y ve "1 aceptado, 3 rechazados".
- [ ] **Step 2:** FAIL. **Step 3:** implementar. **Step 4:** PASS. **Step 5:** Commit `feat: flujos de solicitudes, altas, préstamos e importación`.

### Task 11: Unidades por región al importar (cambio del 13 dic 2026)

**Files:**
- Create: `supabase/migrations/0011_unidades_por_region.sql`, `supabase/tests/11_unidades_por_region.test.sql`, `app/js/unidades.js`
- Modify: `app/js/admin.js`, `app/js/api.js`, `app/js/app.js`, `app/js/inventario.js`, `app/js/prestamos.js`, `app/index.html`, `tests/e2e/mock.js`, `tests/e2e/flujos.spec.js`, `docs/formato_carga.md`

**Interfaces:**
- Consumes: Tasks 1–7.
- Produces:
  - `oficinas_regionales.centros_salud_esperados int`, `hospitales_esperados int` (opcionales, los captura central).
  - `unidades.municipio text`, `registrada_por uuid`, `registrada_en timestamptz`; `importaciones.clues text`.
  - Política `leer` de `unidades`: central todas; oficina regional `oficina_id = mi_oficina()`; unidad `clues = mi_clues()`.
  - RPC `directorio_unidades() returns table(clues, nombre)`: todas las unidades, solo CLUES y nombre, para préstamos.
  - Vista `resumen_unidades` (security_invoker): unidad + región + número de equipos activos.
  - RPC `registrar_unidad(p_unidad jsonb) returns jsonb` — solo central. Campos: `clues, nombre, categoria ('centro_salud'|'hospital'), tipo, nivel_atencion, municipio, oficina_id`. Crea o actualiza; devuelve `{clues, nueva, oficina_anterior}`.
  - RPC `importar_inventario_unidad(p_unidad jsonb, p_archivo text, p_filas jsonb) returns jsonb` — solo admin. Registra la unidad y llama `importar_equipos` con la CLUES de la unidad en cada fila; rechaza el archivo completo si trae otra CLUES. Todo o nada.
  - Pestaña "Unidades" (oficina regional y central) y formulario "Importar inventario de una unidad" (admin).

- [x] **Step 1: Tests** — 22 pruebas pgTAP (visibilidad por nivel, validaciones, alta y actualización con cambio de región, archivo con otra CLUES, bitácora) y 3 de Playwright (importar unidad nueva y verla desde la región, coordinación ve todo y captura esperados, la unidad no ve la pestaña).
- [x] **Step 2–4:** implementar y PASS. **Step 5:** Commit `feat: registrar unidades y su región al importar inventario`.

### Task 12: Directorios y bitácora solo para el administrador (cambio del 13 dic 2026)

**Files:**
- Create: `supabase/migrations/0012_directorios_bitacora_admin.sql`, `supabase/tests/12_directorios_bitacora.test.sql`, `app/js/directorios.js`
- Modify: `app/js/api.js`, `app/js/app.js`, `app/index.html`, `tests/e2e/mock.js`, `tests/e2e/flujos.spec.js`, `supabase/tests/06_solicitudes.test.sql`, `supabase/tests/08_prestamos.test.sql` (leen la bitácora como admin)

**Interfaces:**
- `directorio_personal(id, clues → unidades, nombre, puesto, telefono, correo, activo, registrado_por, registrado_en)`.
- `proveedores(id, nombre, contacto, telefono, correo, servicio, activo, registrado_por, registrado_en)`.
- Funciones `puede_directorio()` (oficina_regional, coordinacion, admin) y `unidad_de_mi_region(clues)`.
- RLS: personal → leer/insertar/actualizar si `puede_directorio()` y la unidad está en su alcance; proveedores → si `puede_directorio()`. Sin `delete` (se marca `activo = false`). Triggers de bitácora en ambas.
- Bitácora: política `leer` = `es_admin()`.
- Pestaña "Directorios" (oficina regional y central): filtros, alta y edición en diálogo, descarga a Excel.

- [x] **Step 1: Tests** — 24 pgTAP (alcance por nivel, validación de correo y servicio, sin borrado, bitácora solo admin) y 2 Playwright.
- [x] **Step 2–4:** implementar y PASS. **Step 5:** Commit `feat: directorios de personal y proveedores; bitácora solo para el administrador`.

### Task 13: Usuarios y seguridad de acceso (decisión del 13 dic 2026)

**Files:**
- Create: `supabase/migrations/0013_usuarios_y_2fa.sql`, `supabase/tests/13_usuarios_2fa.test.sql`, `supabase/functions/gestionar-usuario/index.ts`, `app/js/seguridad.js`, `app/js/usuarios.js`, `tests/e2e/seguridad.spec.js`
- Modify: `supabase/tests/shim/00_supabase_shim.sql` (`auth.jwt()`), `supabase/tests/helpers.sql` (`login_como(email, aal)`), `app/js/app.js`, `app/js/api.js`, `app/js/admin.js`, `app/js/unidades.js`, `app/js/ui.js`, `app/index.html`, `tests/e2e/mock.js`, `README.md`

**Interfaces:**
- `perfiles.correo`, `creado_por`, `creado_en` (los dos últimos los pone un trigger).
- `sesion_2fa()` = claim `aal = 'aal2'`; `mi_nivel()`, `es_central()`, `es_admin()` devuelven nulo/falso para coordinación y admin sin 2FA. `mi_nivel_registrado()` para que la app sepa pedirla.
- `puede_gestionar_nivel(nivel)`: admin todos; coordinación todos menos admin. `puede_gestionar_usuario(uuid)`: lo anterior y no a sí mismo.
- RLS `perfiles`: leer = propio, central todos, regional los de unidad de su región; insertar/actualizar = `puede_gestionar_nivel` y no a sí mismo.
- Función `gestionar-usuario` (POST, sesión de quien llama): `invitar {nombre, correo, nivel, clues?, oficina_id?}`, `desactivar|reactivar {user_id}` (perfil + bloqueo en Auth), `reiniciar_2fa {user_id}`. Consulta los permisos a la base con la sesión del que llama.
- App: definir contraseña al llegar por invitación o recuperación; "¿Olvidó su contraseña?"; pedir código 2FA o registrarla (obligatoria para central); sección Usuarios en Administración; consulta de usuarios en Unidades para la regional.

- [x] **Step 1: Tests** — 24 pgTAP (2FA por nivel, quién da de alta a quién, baja inmediata, bitácora) y 7 Playwright (activar 2FA, pedir código, recuperar, definir contraseña, invitar/desactivar/reiniciar 2FA, límites de Coordinación, consulta regional). Revisión de tipos de la función con `deno check`.
- [ ] **Pendiente:** probar la función y los correos contra el proyecto real de Supabase (no se puede simular aquí).

### Task 14: Beta en GitHub Pages y migración a GoDaddy (13 dic 2026)

**Files:**
- Create: `.github/workflows/pages.yml`, `deploy/godaddy/.htaccess`, `deploy/godaddy/LEEME.md`
- Modify: `app/js/config.js`, `app/js/api.js` (aviso si falta configurar), `app/js/app.js` (no abrir dentro de otra página), `supabase/functions/gestionar-usuario/index.ts` (`APP_URL` con varias direcciones), `README.md`, `tests/e2e/seguridad.spec.js`

**Interfaces:**
- Flujo de Actions: escribe `app/js/config.js` desde las variables `SUPABASE_URL` y `SUPABASE_ANON_KEY`, rechaza llaves de servicio, agrega `.nojekyll` y publica `app/` con `configure-pages@v6`, `upload-pages-artifact@v5`, `deploy-pages@v5`.
- `APP_URL` de la función: lista separada por comas; la primera recibe las invitaciones, todas pasan CORS.
- La CSP sigue en la etiqueta meta (GitHub Pages no admite encabezados); en GoDaddy `.htaccess` agrega HSTS, `frame-ancestors 'none'`, `X-Frame-Options`, `nosniff`, `Referrer-Policy`.

- [x] Pruebas: 2 Playwright nuevas (aviso sin configuración, no se abre en marco), las 22 anteriores siguen pasando; guion del flujo probado con llave pública, JWT de servicio y `sb_secret_`.
- [ ] Pendiente de Daniel: crear el repositorio en GitHub, las dos variables y activar Pages con GitHub Actions.

### Task 15: Versión 1.0 — catálogos, plantilla, carga inicial y tablero (13 dic 2026)

**Files:**
- Create: `supabase/migrations/0016_catalogos_y_tablero.sql`, `supabase/tests/16_catalogos_tablero.test.sql`, `app/js/catalogos.js`, `app/js/tablero.js`, `app/plantillas/plantilla_inventario_unidad.xlsx`, `scripts/carga/plantilla_unidad.py`, `scripts/carga/procesar_carga.py`, `scripts/carga/catalogos_desde_inv2026.py`, `scripts/carga/test_procesar_carga.py`, `tests/e2e/v1.spec.js`, `docs/v1/guia-capacitacion.md`, `docs/v1/pasos-supabase-real.md`
- Modify: `app/index.html` (pestaña Tablero), `app/js/app.js`, `app/js/admin.js`, `app/js/api.js`, `app/js/ui.js`, `app/css/app.css`, `app/js/version.js` y `package.json` (1.0.0), `tests/e2e/mock.js`, `README.md`

**Interfaces:**
- `nivel_tec` agrega `mediana_baja`; `cat_cnis.nivel_tecnologico` y `criticidad` pueden quedar vacíos; `cat_cnis.clasificacion`.
- Tabla `cat_clues` (solo central la lee). RPC de administrador `cargar_catalogo_cnis|regiones|clues(p_filas jsonb)` → `{nuevas, actualizadas, rechazos[{fila, motivo}]}`; agregan y actualizan, no borran; un vacío no borra lo asignado.
- Vistas `tablero_totales` (región, estado, nivel, criticidad, sin CNIS → equipos) y `tablero_criticos` (criticidad 1 no funcional o en espera de baja), ambas `security_invoker`.

- [x] 31 pruebas pgTAP nuevas (215 en total); 3 Playwright nuevas (28 en total); 3 pruebas de Python del procesamiento.
- [x] Catálogos reales del libro INV2026 cargados en la base local: 640 claves CNIS y 312 CLUES sin rechazos.
- [ ] Pendiente de Daniel: pasos de `docs/v1/pasos-supabase-real.md`; revisar la criticidad sugerida.

### Task 10: Despliegue

**Files:**
- Modify: `README.md`

- [ ] **Step 1:** Documentar en `README.md`: crear proyecto Supabase (Daniel lo crea con su cuenta; Claude no inicia sesión por él), `supabase link`, `supabase db push`, crear usuarios iniciales, poner URL y anon key en `config.js`, publicar `app/` en GitHub Pages o en el dominio propio.
- [ ] **Step 2:** Verificación: con un proyecto de prueba, `supabase db push` sin errores y `supabase test db --linked` PASS.
- [ ] **Step 3:** Commit `docs: guía de despliegue`.
