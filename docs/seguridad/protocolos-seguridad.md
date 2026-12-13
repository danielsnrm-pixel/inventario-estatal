# Protocolos de ciberseguridad — Plataforma de Inventario Estatal de Equipo Médico (IMSS-Bienestar SLP)

Versión 1 · 13 de diciembre de 2026 · Responsable: administrador de la plataforma (Daniel)

Este documento reúne la revisión de seguridad de la etapa 1 y los protocolos para operar la plataforma: cuentas y
contraseñas, acceso y sesiones, llaves, respaldos, datos personales y respuesta a incidentes. Se revisa cada seis
meses o después de cualquier incidente o cambio grande.

---

## 1. Estado actual

**Lo que la plataforma ya tiene**

- Los permisos los aplica la base de datos (seguridad por fila de PostgreSQL), no la pantalla. Aunque alguien llame
  a la API directamente, cada usuario solo ve y cambia lo que le toca. 206 pruebas automáticas lo comprueban (184 de la base y 22 de la app).
- Cuentas solo por invitación (nadie se registra solo). Verificación en dos pasos (2FA) obligatoria para
  oficinas regionales, Coordinación y administrador: sin ella esas cuentas no ven ningún dato (regionales desde 0015).
- Desactivar a un usuario le quita el acceso a los datos de inmediato y bloquea su inicio de sesión.
- Nada se borra: los equipos se dan de baja y la bitácora no se puede editar ni borrar. Solo el administrador la consulta.
- La llave de servicio vive solo en la función de servidor `gestionar-usuario`; la app solo lleva la llave pública.
- Supabase cifra la conexión (HTTPS) y los datos guardados.

**Lo que se corrigió en esta revisión** (migración `0014_revision_seguridad.sql`, cambios en la app y en la función)

| Hallazgo | Riesgo | Corrección |
|---|---|---|
| Coordinación podía mover un perfil a otra cuenta o reescribir quién y cuándo lo creó | Medio | La base ya no lo permite |
| En los directorios, quien capturaba podía poner a otra persona como autor del registro | Bajo | El autor y la fecha los pone la base |
| Dos funciones sin `search_path` fijo (lo marca el revisor de seguridad de Supabase) | Bajo | Fijado |
| La sesión no se cerraba nunca por inactividad | Medio | La app cierra la sesión tras 30 minutos sin uso |
| La app no tenía política de seguridad de contenido (CSP) | Medio | CSP agregada: solo corre código de la propia app y de SheetJS, y los datos solo van a Supabase |
| La función de usuarios devolvía el detalle de errores internos y aceptaba llamadas de cualquier sitio si faltaba `APP_URL` | Bajo | Mensaje genérico (el detalle queda en el registro de Supabase) y solo responde a la app |
| La función de usuarios usaba la última versión 2.x de la librería sin fijarla | Bajo | Versión fija 2.120.0 |
| `xlsx` 0.18.5 (con vulnerabilidades conocidas) figuraba como dependencia de producción | Bajo | Pasó a dependencia de pruebas; la app usa SheetJS 0.20.3. `npm audit` de producción: 0 vulnerabilidades |

Se revisó también sin encontrar problemas: llaves o contraseñas en el código y en todo el historial de git (no hay),
seguridad por fila activa en todas las tablas, sin permisos para usuarios anónimos, funciones privilegiadas con
`search_path` fijo, escape de texto en todas las pantallas (evita inyección de código) y la lógica de la 2FA.

**Pendientes que dependen de una decisión o del panel de Supabase** (detalle en cada sección)

1. Contratar el plan **Pro** de Supabase: lo necesitan los respaldos diarios, los límites de sesión del servidor y el
   bloqueo de contraseñas filtradas.
2. Guardar SheetJS dentro de la app (`app/vendor/`) en lugar de cargarlo del sitio de SheetJS (sección 5).
3. Publicar la app en un servicio que permita encabezados de seguridad (sección 5).
4. Cumplir lo que pide la ley de datos personales: aviso de privacidad, inventario en el documento de seguridad,
   instrumento con Supabase como encargado (sección 7).

---

## 2. Cuentas y contraseñas

**Reglas**

- Una cuenta por persona, con correo institucional. No se comparten cuentas, ni siquiera dentro de una unidad.
- Las cuentas solo se crean por invitación desde *Administración › Usuarios*. El registro abierto queda desactivado.
- Contraseña: mínimo 12 caracteres, con mayúsculas, minúsculas y números. Se recomienda una frase larga.
  No se reutiliza la del correo ni la de otros sistemas. Nunca se envía por correo ni por WhatsApp.
- 2FA obligatoria para administrador, Coordinación y oficinas regionales, con una app de
  autenticación en el celular. Opcional para unidades.
- Si alguien pierde el celular de la 2FA, Coordinación o el administrador le reinician la verificación desde
  *Administración › Usuarios*, después de confirmar su identidad por teléfono o en persona, nunca solo por correo.

**Altas, cambios y bajas**

| Evento | Quién | Plazo |
|---|---|---|
| Alta de usuario | Coordinación o administrador, con solicitud del jefe de la unidad o de la región | Al recibir la solicitud |
| Cambio de puesto o de unidad | Desactivar la cuenta e invitar con el nivel nuevo | El mismo día del cambio |
| Baja (renuncia, cambio de adscripción, licencia larga) | Coordinación o administrador desactivan la cuenta | El mismo día |
| Revisión de usuarios activos | Administrador | Cada mes |

**Configuración en el panel de Supabase**

- *Authentication › Sign In / Providers*: desactivar "Allow new users to sign up".
- *Authentication › Sign In / Providers › Email › Password*: longitud mínima 12 y requisito de dígitos, minúsculas
  y mayúsculas. Activar **"Prevent use of leaked passwords"** (requiere plan Pro), que rechaza contraseñas que aparecen
  en filtraciones conocidas (servicio HaveIBeenPwned).
- *Authentication › Multi-Factor*: TOTP habilitado.
- La app ya pide lo mismo (12 caracteres con mayúsculas, minúsculas y números). Si se cambia la regla en el panel,
  cambiar también `MIN_CONTRASENA` en `app/js/seguridad.js`.

---

## 3. Acceso: límites de intentos y sesiones

**Límites de intentos de inicio de sesión**

Supabase limita por dirección IP los intentos contra su servicio de acceso. Valores por defecto: 150 solicitudes
cada 5 minutos para inicio de sesión y renovación de sesión, 30 cada 5 minutos para recuperación de contraseña, y
15 por minuto para los códigos de la 2FA (este último no se puede cambiar). Supabase no bloquea una cuenta después de
varios intentos fallidos; la defensa contra quien adivine contraseñas es la combinación de contraseña larga,
bloqueo de contraseñas filtradas, 2FA y límite de intentos.

Configuración recomendada (*Authentication › Rate Limits*):

- Bajar el límite de inicio de sesión y renovación a unas 60 solicitudes cada 5 minutos por IP. Ojo: varias personas
  de una misma unidad pueden salir a internet con la misma IP; si alguien reporta bloqueos, subirlo.
- Dejar la recuperación de contraseña en 30 cada 5 minutos.

Mejora futura: activar CAPTCHA (Cloudflare Turnstile) en el inicio de sesión. Requiere un cambio pequeño en la app.

**Sesiones**

- La app cierra la sesión sola después de **30 minutos sin actividad** y lo avisa al volver a entrar.
- El botón *Salir* cierra la sesión en el servidor. Al terminar en una computadora compartida, siempre usar *Salir*.
- Con plan Pro, en *Authentication › Sessions*: limitar la sesión a **12 horas** (time-box) y cerrar por inactividad a
  las **8 horas** en el servidor, como respaldo del cierre que hace la app. El token de acceso queda en 1 hora
  (valor por defecto).
- Un usuario desactivado deja de ver datos de inmediato, aunque su sesión siga abierta.

---

## 4. Llaves y secretos

| Llave | Dónde vive | Quién la ve | Si se filtra |
|---|---|---|---|
| Llave pública (anon / publishable) | `app/js/config.js` | Cualquiera: es pública por diseño | Nada: los permisos los pone la base |
| Llave de servicio (service_role / secret) | Solo en la función `gestionar-usuario`, como secreto de Supabase | Nadie la copia a la app, a git ni a archivos | Rotarla de inmediato (sección 8) |
| Contraseña de la base de datos | Gestor de contraseñas del administrador | Solo el administrador | Cambiarla en *Project Settings › Database* |
| Cuenta de Supabase del proyecto | Administrador, con 2FA activada en supabase.com | Solo el administrador (y un respaldo designado) | Cambiar contraseña, revisar miembros del proyecto |

**Reglas**

- Nunca se guardan llaves en git, Excel, correos ni chats. El repositorio ya ignora `.env`.
- La cuenta de supabase.com del administrador lleva 2FA. Se recomienda una segunda persona de confianza con acceso,
  para no depender de una sola cuenta.
- Rotar la llave de servicio y la contraseña de la base cada año y siempre que salga del equipo alguien que las conoció.
- Antes de cada publicación, revisar que no haya llaves en el código (`git grep -nE "service_role|sb_secret|eyJhbGci"`).

---

## 5. Aplicación web y dependencias

- **Política de seguridad del contenido (CSP)**: está en `app/index.html`. Solo deja correr el código de la app y de
  SheetJS, y solo deja enviar datos a `*.supabase.co`. Si se usa un dominio propio para Supabase, agregarlo a
  `connect-src`. Si se cambia el pequeño script en línea de `index.html`, hay que recalcular su hash
  (`sha256`) en la CSP, o la app dejará de detectar los enlaces de invitación.
- **SheetJS**: hoy se carga desde `cdn.sheetjs.com`. Antes de producción, descargar
  `https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js` a `app/vendor/xlsx.full.min.js`, cambiar la
  etiqueta `<script>` a `vendor/xlsx.full.min.js` y quitar `https://cdn.sheetjs.com` de la CSP. Así ningún sitio
  externo puede cambiar el código que corre con la sesión del administrador.
- **Publicación**: la beta va en GitHub Pages, que sirve HTTPS pero no permite encabezados de seguridad: la CSP va en
  la etiqueta meta de `index.html` y la app se niega a abrirse dentro de otra página. Usarla con usuarios y datos de
  prueba. En producción (GoDaddy) `deploy/godaddy/.htaccess` agrega `Strict-Transport-Security`,
  `X-Frame-Options: DENY`, `frame-ancestors 'none'`, `X-Content-Type-Options: nosniff` y `Referrer-Policy: no-referrer`.
- **Configuración publicada**: en GitHub solo van la URL y la llave pública de Supabase, como variables del
  repositorio; el flujo de publicación rechaza una llave de servicio.
- **Dependencias**: cada tres meses, `npm audit` y revisar versiones de `app/vendor/supabase.js`, SheetJS y la
  librería de la función. Actualizar a propósito, correr las pruebas (`npm run test:db` y `npm run test:app`) y publicar.
- **Revisor de seguridad de Supabase**: cada mes, *Advisors › Security Advisor* del panel. Corregir todo lo que marque
  como error.

---

## 6. Respaldos y recuperación

**Objetivos**

- Pérdida máxima aceptable de datos: 24 horas (con PITR, minutos).
- Tiempo máximo para volver a operar: 1 día hábil.

**Respaldos**

1. **Supabase (automático)**: el plan Pro hace un respaldo diario y guarda los últimos 7 días. El plan gratuito no
   ofrece respaldos descargables, por eso el Pro es requisito para producción. Opcional: *Point in Time Recovery*
   (complemento de pago) para restaurar a cualquier minuto.
2. **Respaldo propio (semanal, cada lunes)**: copia completa con la herramienta de Supabase, desde la carpeta del
   proyecto:
   ```bash
   npx supabase db dump --remote -f respaldo_esquema.sql
   npx supabase db dump --remote --data-only -f respaldo_datos.sql
   ```
   Comprimir ambos archivos con contraseña (7-Zip, cifrado AES-256), guardar el archivo en el almacenamiento
   institucional (no en una memoria USB ni en el correo) y guardar la contraseña en el gestor de contraseñas.
   Conservar las últimas 8 semanas y un respaldo por mes durante un año. Los respaldos contienen datos personales:
   se tratan con el mismo cuidado que la plataforma.
3. **Código**: el repositorio en git es el respaldo del código y de la estructura de la base (migraciones).

**Recuperación**

| Caso | Qué hacer |
|---|---|
| Cambios equivocados en algunos equipos | Revisar la bitácora (quién, cuándo, valor anterior) y corregir desde la app o con una solicitud autorizada |
| Daño amplio o borrado de datos | Restaurar el respaldo diario en *Database › Backups* (avisa a todos antes: la plataforma se detiene unos minutos y se pierde lo capturado después del respaldo) |
| Proyecto de Supabase perdido o inaccesible | Crear un proyecto nuevo, aplicar las migraciones (`npx supabase db push --remote`), cargar `respaldo_datos.sql`, volver a crear las cuentas y actualizar `app/js/config.js` |

**Prueba de restauración (cada tres meses)**: restaurar el último respaldo propio en un proyecto de prueba, comprobar
que el número de equipos por unidad coincide y anotar fecha, resultado y tiempo que tomó.

---

## 7. Datos personales

**Ley que aplica.** IMSS-Bienestar es un organismo público descentralizado federal, así que es *sujeto obligado* y le
aplica la **Ley General de Protección de Datos Personales en Posesión de Sujetos Obligados** (nueva ley publicada en el
DOF el 20 de marzo de 2025, última reforma 14 de noviembre de 2025), no la ley para particulares. La autoridad
garante federal ahora es la **Secretaría Anticorrupción y Buen Gobierno** (art. 81), que sustituye al INAI.
IMSS-Bienestar también tiene sus propias *Políticas internas de protección de datos personales* y una Unidad de
Transparencia; este apartado se debe validar con ellas.

**Qué datos personales trata la plataforma**

| Datos | De quién | Quién los ve |
|---|---|---|
| Nombre y correo institucional | Usuarios de la plataforma | El propio usuario, Coordinación, administrador; la regional ve los de sus unidades |
| Nombre, puesto, teléfono y correo | Personal de las unidades (directorio) | Oficina regional (sus unidades), Coordinación, administrador |
| Nombre de contacto, teléfono y correo | Proveedores | Oficina regional, Coordinación, administrador |
| Quién hizo cada cambio | Usuarios | Solo el administrador (bitácora) |

No se guardan datos sensibles ni datos de pacientes. El inventario de equipo no es dato personal.

**Obligaciones y cómo se cumplen**

| Obligación (artículo) | Acción |
|---|---|
| Aviso de privacidad integral y simplificado (arts. 21-22) | Pedir a la Unidad de Transparencia un aviso para "Directorio y usuarios de la Plataforma de Inventario Estatal" y mostrar el simplificado en la pantalla de inicio y en el formulario del directorio |
| Medidas de seguridad administrativas, físicas y técnicas (arts. 25-27) | Este documento y la configuración descrita aquí |
| Documento de seguridad: inventario de datos, funciones, análisis de riesgo y de brecha, plan de trabajo, monitoreo y capacitación (arts. 28-30) | Incorporar la plataforma al documento de seguridad de IMSS-Bienestar con la tabla de arriba, los roles de la sección 2 y los pendientes de la sección 1. Actualizarlo ante cambios grandes o vulneraciones |
| Cómputo en la nube (arts. 57-58) | Supabase actúa como encargado. Revisar y archivar sus términos, su política de privacidad y su acuerdo de tratamiento de datos (DPA): confidencialidad, no se adueña de los datos, los borra al terminar y avisa de subcontratistas. Los servidores de Supabase están fuera de México: documentarlo y elegir la región más cercana |
| Derechos ARCO: respuesta en 20 días, prorrogables 10 (arts. 44-47) | Las solicitudes las recibe la Unidad de Transparencia; el administrador corrige o da de baja el registro en el directorio (se marca inactivo) |
| Vulneraciones (arts. 32-35) y su bitácora (art. 33) | Sección 8 |

**Reglas de manejo**

- Capturar en el directorio solo lo necesario: nombre, puesto, teléfono y correo institucionales. No celulares
  personales sin consentimiento.
- La bitácora guarda los valores anteriores de cada cambio, incluidos datos del directorio. Si un titular pide la
  cancelación, se marca inactivo el registro y se deja constancia; la bitácora se conserva como registro de auditoría,
  lo cual debe quedar explicado en el aviso de privacidad.
- Las descargas en Excel solo contienen inventario, no el directorio. Si en el futuro se agrega exportar el
  directorio, debe quedar en la bitácora.

---

## 8. Respuesta a incidentes

**Qué es un incidente**: cualquier acceso, uso, copia, cambio o pérdida de información no autorizados, o la
sospecha de que pasó. Ejemplos: una contraseña compartida o robada, un celular con la 2FA perdido, una llave
expuesta, cambios masivos que nadie reconoce, una computadora robada con sesión abierta, un archivo de respaldo
extraviado.

**Quién hace qué**

| Rol | Persona | Contacto |
|---|---|---|
| Responsable del incidente | Administrador (Daniel) | *(llenar)* |
| Respaldo | *(designar en Coordinación)* | *(llenar)* |
| Enlace con Unidad de Transparencia / Protección de Datos | *(llenar)* | *(llenar)* |
| Área de TI de IMSS-Bienestar SLP | *(llenar)* | *(llenar)* |

Cualquier usuario que note algo raro avisa al administrador de inmediato, por teléfono, sin esperar a confirmarlo.

**Pasos**

1. **Contener (primera hora)**: desactivar las cuentas involucradas en *Administración › Usuarios*; si hay sospecha
   de llave expuesta, rotarla (abajo). Anotar la hora de cada acción.
2. **Evaluar (primer día)**: revisar la bitácora (qué cambió, quién, cuándo) y los registros de Supabase
   (*Logs › Auth* para inicios de sesión y *Logs › API*). Determinar qué datos se afectaron, de cuántas personas y si
   hay datos personales.
3. **Corregir**: revertir cambios con la bitácora o restaurar un respaldo (sección 6). Cambiar contraseñas y reiniciar
   la 2FA de las cuentas afectadas.
4. **Notificar**: si se afectaron datos personales de forma que pueda dañar significativamente a sus titulares, avisar
   sin dilación a los titulares y, por medio de la Unidad de Transparencia, a la Secretaría Anticorrupción y Buen
   Gobierno (arts. 34-35). El aviso dice qué pasó, qué datos, qué se hizo y qué puede hacer la persona.
5. **Registrar**: anotar el incidente en la bitácora de vulneraciones (art. 33): descripción, fecha, causa y
   acciones correctivas. Se lleva en un archivo controlado por el administrador, aparte de la plataforma.
6. **Aprender (en 2 semanas)**: reunión breve, qué se cambia para que no se repita, y actualizar este documento y el
   documento de seguridad.

**Guías rápidas**

- **Cuenta comprometida**: desactivar la cuenta → revisar en la bitácora lo que hizo desde la hora sospechosa →
  revertir → reactivar cuando la persona cambie su contraseña y se reinicie su 2FA.
- **Llave de servicio expuesta**: en *Project Settings › API Keys* generar una llave nueva y revocar la anterior →
  `npx supabase secrets set` si aplica y volver a publicar la función `gestionar-usuario` → revisar en los registros qué
  se hizo con la llave vieja. La llave de servicio salta los permisos de la base, por eso es el incidente más grave.
- **Contraseña de la base expuesta**: cambiarla en *Project Settings › Database* y revisar conexiones recientes.
- **Celular con 2FA perdido o robado**: reiniciar la 2FA del usuario y cambiar su contraseña.
- **Cambios masivos no reconocidos**: desactivar la cuenta que los hizo, evaluar el alcance en la bitácora y decidir
  entre corregir a mano o restaurar el respaldo.
- **Respaldo extraviado**: está cifrado; cambiar la contraseña del respaldo para los siguientes, evaluar si la
  contraseña pudo exponerse y registrar el incidente.

---

## 9. Calendario de revisión

| Frecuencia | Actividad | Responsable |
|---|---|---|
| Semanal | Respaldo propio cifrado | Administrador |
| Mensual | Revisión de usuarios activos; Security Advisor de Supabase; revisar *Logs › Auth* en busca de intentos fallidos repetidos | Administrador |
| Trimestral | Prueba de restauración; `npm audit` y actualización de dependencias | Administrador |
| Anual | Rotar llave de servicio y contraseña de la base; revisar este documento y el aviso de privacidad | Administrador |
| Al dar de alta usuarios | Capacitación breve: contraseña, 2FA, no compartir cuenta, usar *Salir*, avisar incidentes | Coordinación |

---

## 10. Lista de verificación antes de producción

- [ ] Plan Pro contratado; respaldos diarios visibles en *Database › Backups*
- [ ] Registro abierto desactivado; contraseña mínima 12 con requisitos; contraseñas filtradas bloqueadas
- [ ] Límites de intentos ajustados; límites de sesión (12 h / 8 h) configurados
- [ ] SMTP propio configurado; plantillas de correo en español
- [ ] *Site URL* y *Redirect URLs* solo con la dirección pública de la app
- [ ] SheetJS dentro de `app/vendor/` y CSP actualizada
- [ ] App publicada con HTTPS y, si es posible, encabezados de seguridad
- [ ] Llave de servicio solo como secreto de la función; cuenta de supabase.com con 2FA
- [ ] Security Advisor sin errores
- [ ] Primer respaldo propio hecho y una restauración de prueba exitosa
- [ ] Aviso de privacidad publicado; plataforma incluida en el documento de seguridad; DPA de Supabase archivado
- [ ] Tabla de contactos de incidentes llenada
