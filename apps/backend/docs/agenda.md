# Calendario compartido y reserva de ambientes

La agenda tiene una vista mensual. Dirección, psicólogos y auxiliares/pasantes pueden consultar la ocupación y reservar Sala 1, Sala 2, Cámara Gesell y NeuroLab. La oficina de la responsable queda fuera del catálogo reservable. Tesistas y administradores técnicos no reciben estos permisos.

Se usa la arquitectura acordada de monolito modular: `src/modules/agenda/domain`, `application`, `infrastructure` y `presentation`. Las reglas no dependen de NestJS; el servicio coordina una unidad de trabajo y el adaptador PostgreSQL reutiliza la transacción autenticada. Las exclusiones de PostgreSQL resuelven las carreras entre solicitudes. Se conserva una sola tabla de ocupación, sin sincronización con TimeTree ni nueva infraestructura.

## Reglas del flujo

- De lunes a sábado, con horas de Bolivia (`America/La_Paz`). No se impone un horario de apertura.
- Duración inicial de 60 minutos, editable hasta 120 minutos. Es una decisión operativa para este bloque, no una prescripción de duración clínica.
- Fecha y horas separadas, formato `HH:mm`, usando el mismo componente de entrada que Gestión institucional (`1500` → `15:00`; `15:60` → `16:00`; no se admite `25:00` ni pasar de medianoche). Fin posterior al inicio y en el mismo día. No se crean reservas con inicio pasado.
- Consulta, Evaluación y Sesión requieren un caso existente, abierto y disponible para el usuario. Entrevista, Práctica y Otro no llevan caso en esta versión. Otro aparece al final.
- El mismo selector «Paciente» permite buscar por nombre y elegir un caso registrado. Los psicólogos y auxiliares/pasantes solo reciben nombres de sus casos asignados; Dirección puede consultar los casos disponibles con su permiso de coordinación y lectura de pacientes. No existe un campo separado para buscar códigos. El calendario compartido muestra ambiente, horario y quién reservó; no devuelve caso, tipo de atención ni nota privada.
- El servidor obtiene el autor desde la sesión. Dirección puede modificar o cancelar reservas futuras de otras personas; conserva al autor original. Los demás gestionan sus reservas futuras.
- Cambiar el caso requiere cancelar y crear una nueva reserva; se mantiene la protección de integridad existente.
- Cancelar libera el horario y conserva el registro. Las reservas pasadas son de consulta, incluso para Dirección. Una reserva no equivale a una sesión clínica realizada ni registra horas de práctica.
- La nota operativa es opcional, de hasta 500 caracteres, con tildes, números y puntuación. Está disponible para el autor y Dirección. No se solicitan diagnósticos ni motivos clínicos.

Los campos obligatorios llevan `*`. Los errores aparecen debajo del campo. El backend rechaza identificadores inválidos, campos adicionales o autoría enviada por el cliente, controles no permitidos, fechas imposibles y referencias no autorizadas. Los valores se normalizan a NFC.

## Feriados informativos

El mes muestra etiquetas de feriados nacionales y departamentales. No bloquean fechas, no cancelan reservas, no modifican su duración ni crean reglas de cierre del Gabinete. Se mantiene la validación existente de lunes a sábado.

`GET /agenda/holidays?from=AAAA-MM-DD&to=AAAA-MM-DD` requiere el acceso autenticado a agenda, valida la ventana de hasta 42 días y acepta únicamente los dos extremos. No permite URLs externas enviadas por el cliente. El servicio verifica el acceso y termina la transacción antes de consultar la fuente pública.

Los feriados nacionales se leen del calendario público de Google «Festivos en Bolivia», en español, mediante su enlace iCalendar de solo lectura. No usa calendarios personales, cuentas de pacientes ni clave de Google Cloud. Se incluyen eventos de día completo clasificados por esa fuente como «Día festivo»; se excluyen celebraciones y eventos cancelados. Se conserva el nombre suministrado por Google, incluidos medios días o fechas adicionales.

La descarga tiene un límite de 512 KiB y ocho segundos, una actualización cada 24 horas, una única petición concurrente por instancia y reintentos espaciados cinco minutos tras fallar. Se puede servir la última descarga correcta durante siete días, señalando que es una copia anterior. Si no hay datos para el año consultado, la respuesta lo indica y las reservas siguen disponibles. La caché es local al proceso; se vuelve a obtener al reiniciar el backend.

La prueba real realizada el 9 de diciembre de 2026 confirmó que ese calendario público de Google no trae aniversarios departamentales. Por ello `domain/bolivia-holidays.ts` complementa los nueve aniversarios con un catálogo de fechas, basado en la [referencia BO de Google](https://support.google.com/business/answer/6333474?hl=es). Incluye las dos fechas adicionales del 25 de septiembre de 2026 para Santa Cruz y Pando, verificadas en [Ministerio de Trabajo](https://mintrabajo.gob.bo/index.php/lista-comunicados-page/page/2/) y [Gaceta Oficial](https://www.gacetaoficialdebolivia.gob.bo/normas/listadonor/11/page%3A2). Esas excepciones no se repiten en años posteriores.

### Actualización departamental automática

El adaptador `CalendarificHolidaySource` consulta la [API REST v2 de Calendarific](https://calendarific.com/api-documentation) desde el backend, con Bolivia, año y tipo local. Google sigue siendo la fuente nacional. Los nueve departamentos figuran en la [cobertura publicada del proveedor](https://calendarific.com/supported-countries); que un departamento esté admitido no garantiza que cada declaración reciente ya esté cargada.

La comprobación real del 9 de diciembre de 2026, con la clave configurada, devolvió cero feriados locales para 2026 (también al filtrar Cochabamba) y seis para 2027: Oruro, Chuquisaca, La Paz, Santa Cruz, Potosí y Beni. No devolvió Cochabamba, Tarija ni Pando para 2027. Esos vacíos activan el respaldo y su aviso; esta fuente no permite garantizar cobertura departamental completa ni eliminar toda revisión de casos excepcionales. Si el proveedor incorpora las fechas faltantes, la siguiente actualización las usará automáticamente.

Los datos externos sustituyen las fechas de respaldo para el departamento y año del que haya información. Esto evita mantener simultáneamente la fecha habitual y una fecha trasladada. Los departamentos sin datos siguen usando el catálogo recurrente, identificado como respaldo en la interfaz. No se inventan traslados ni se repiten las excepciones de 2026. Se conserva la decisión de omitir Urkupiña.

Se consulta el año actual de Bolivia, el anterior y el siguiente, únicamente cuando el período visible los necesita. Los demás años conservan el catálogo de respaldo. Cada año tiene caché de 24 horas y una única solicitud concurrente por instancia. Los fallos se reintentan como máximo cada seis horas; los rechazos de credenciales o cuota suspenden las consultas al proveedor durante 24 horas. Una copia anterior dura como máximo siete días y se informa como tal. La caché es del proceso; los reinicios y otras instancias también consumen cuota. No se consulta una vez por usuario ni por reserva.

La respuesta externa tiene un límite de 512 KiB y ocho segundos. Se validan el país, el año, las fechas, los tipos de feriado y los departamentos. Se excluyen celebraciones sin carácter de feriado. No se envían nombres de pacientes, usuarios, notas o reservas. Solo el servidor conoce la clave; no se registran URLs ni errores que puedan contenerla. La interfaz muestra la atribución a Calendarific y diferencia datos actualizados, copias anteriores, respaldo y ausencia de configuración. El calendario abierto revisa los feriados cada hora, además de hacerlo al abrir, cambiar de mes o recuperar el foco.

El [plan gratuito publicado](https://calendarific.com/pricing) permite 500 consultas al mes, exige atribución y actualiza su conjunto de datos trimestralmente; limita también los años disponibles. Solicitar una descarga diaria no acelera la publicación del proveedor. No se garantiza actualización inmediata de nuevos decretos. Los nombres habituales se presentan en español; cuando la cuenta devuelve un nombre nuevo en inglés, se muestra «Feriado departamental de [departamento]» en lugar de inventar una traducción.

Para activarlo:

1. Crear una cuenta de Calendarific y obtener su clave privada.
2. Definir `CALENDARIFIC_API_KEY=tu_clave` en `apps/backend/.env` para desarrollo y en las variables del servicio backend para producción. No ponerla en el frontend, en variables `VITE_*` ni en `.env.migrations`.
3. Reiniciar el backend y desplegar el frontend. Permitir HTTPS de salida a `calendarific.com` y `calendar.google.com`.
4. Abrir Mi agenda. Si el proveedor devuelve fechas departamentales, aparecerá su atribución; si no cubre todos los departamentos/años consultados se avisará del respaldo. La ausencia o invalidez de la clave no impide reservar.

`GET /agenda/holidays` añade `departmentalStatus` (`available`, `stale`, `fallback`, `not_configured`) y `departmentalUpdatedAt`, sin exponer credenciales. Un estado `available` significa que todos los departamentos/años consultados tienen datos externos en caché; no certifica la integridad de la fuente ni la fecha de sus decretos. `departmentalUpdatedAt` es la fecha de descarga más antigua entre los años consultados, no la fecha de actualización editorial del proveedor.

No se agregan tablas ni migraciones para esta sincronización. No existe un formulario de cierres institucionales en este alcance. Las etiquetas siguen siendo informativas y no bloquean reservas.

## Integridad y privacidad

Se reutilizan `agenda.room`, `agenda.appointment`, `agenda.appointment_history` y las exclusiones `room_no_overlap` y `professional_no_overlap`. `reservation_booker_no_overlap` también impide que un auxiliar/pasante reserve dos ambientes simultáneamente. Un auxiliar no se guarda como psicólogo. Las restricciones usan intervalos `[inicio, fin)`: una reserva puede empezar exactamente al terminar otra.

`is_room_reservation` distingue el flujo nuevo de las citas anteriores: no se cambian sus estados, casos ni horarios retroactivamente. No se eliminan citas ni salas antiguas. `bookable` separa la posibilidad de reservar una sala de su consulta histórica.

Las altas usan un UUID estable y una huella del contenido normalizado. Reintentar la misma alta conserva un único registro, incluso si se perdió la primera respuesta. Reutilizar el UUID con otro contenido devuelve conflicto. Las ediciones comprueban la versión y bloquean la fila; un conflicto revierte todo y conserva el horario anterior. La cancelación repetida de una reserva futura ya cancelada no agrega cambios.

La lista usa una ventana máxima de 42 días entre extremos y páginas de 200 registros. El frontend recorre las páginas y aborta solicitudes obsoletas. Busca hasta 50 casos por consulta; escribe parte del nombre para acotar los resultados. La búsqueda viaja en el cuerpo de la petición y no en la URL. El detalle muestra los últimos 100 cambios, sin exponer notas anteriores. El calendario se actualiza al guardar, recuperar foco y periódicamente mientras la pestaña está visible.

Las búsquedas de pacientes y la lectura de nombres en detalles privados generan `audit.access_event`, usando el contexto verificado y sin copiar nombres. Los cambios conservan actor, sesión y petición; la auditoría de filas guarda nombres de columnas, no valores privados. Los errores controlados registran operación, referencia de petición y resultado, sin cuerpo, consultas SQL ni parámetros. La referencia vuelve en el error para diagnóstico. No se ha configurado un proveedor externo de telemetría como parte de este cambio.

## Aplicación en Neon

1. Revisa primero el catálogo existente en el SQL Editor de la rama elegida:

   ```sql
   SELECT id, name, kind, active FROM agenda.room ORDER BY name;
   SELECT id, room_id, booked_by_account_id, starts_at, ends_at, appointment_status
   FROM agenda.appointment ORDER BY starts_at DESC LIMIT 20;
   ```

   Si ya hay salas con nombres distintos para esos mismos ambientes, concilia los nombres/IDs antes de migrar; no borres reservas para hacerlo. La migración reutiliza coincidencias conocidas y se detiene ante coincidencias ambiguas. La disponibilidad anterior y las exclusiones de sala/profesional se conservan.

2. Prueba primero en una rama de desarrollo. Desde `apps/backend`, usa la conexión **directa del propietario** en `.env.migrations`, variable `MIGRATION_DATABASE_URL`, pooling OFF y `sslmode=verify-full`. Mantén la conexión de ejecución `gabinete_app` con pooling ON en el entorno del backend. No copies claves al frontend.

3. Ejecuta:

   ```powershell
   npm run db:migrate
   ```

   Se aplican `0009_room_reservations.sql` y `0010_scoped_patient_lookup.sql` después de `0008`. Si ya aplicaste `0009`, el comando solo aplica `0010`; no edites ni repitas una migración anterior. El comando compila y verifica la historia antes de migrar. No ejecutes otra vez el SQL inicial ni el bootstrap de administrador en una instalación existente. No hace falta crear otro proyecto Neon ni reinstalar PostgreSQL.

4. Comprueba en el SQL Editor:

   ```sql
   SELECT name, active, bookable FROM agenda.room ORDER BY name;
   SELECT column_name, data_type FROM information_schema.columns
   WHERE table_schema='agenda' AND table_name='appointment'
     AND column_name IN ('is_room_reservation','operational_note','version_no','request_fingerprint');
   SELECT conname FROM pg_constraint
   WHERE conrelid='agenda.appointment'::regclass
     AND conname IN ('room_no_overlap','professional_no_overlap','reservation_booker_no_overlap');
   SELECT r.code AS role, p.code AS permission
   FROM iam.role_permission rp JOIN iam.role r ON r.id=rp.role_id
   JOIN iam.permission p ON p.id=rp.permission_id
   WHERE p.code LIKE 'agenda.%' AND rp.revoked_at IS NULL ORDER BY r.code,p.code;
   SELECT has_table_privilege('gabinete_app','agenda.appointment','INSERT') AS can_insert,
          has_table_privilege('gabinete_app','agenda.appointment','UPDATE') AS can_update,
          has_function_privilege('gabinete_app','agenda.record_patient_lookup(uuid)','EXECUTE') AS can_audit_read;
   ```

   Deben existir los cuatro campos, las tres exclusiones y ocho concesiones nuevas: cuatro para Dirección, dos para Psicólogo y dos para Auxiliar/pasante. No se restauran concesiones previamente revocadas. La migración concede los privilegios SQL al rol `gabinete_app`, si existe.

5. Despliega backend y frontend, o reinicia ambos en desarrollo. Cierra sesión e ingresa nuevamente para obtener los permisos actualizados en la navegación. Prueba con dos cuentas el mismo horario y comprueba que solo se guarda una reserva.

El bootstrap nuevo también instala el catálogo para una base vacía. Esta particularidad no cambia las instrucciones para una instalación existente. Para volver a una versión anterior de la aplicación, conserva la migración y sus datos; no borres el histórico para revertir la interfaz.

## Cuatro casos ficticios de desarrollo

Se preparó `scripts/seed-agenda-demo.mjs`; no se ejecuta con las migraciones ni al iniciar la aplicación. Crea cuatro personas ficticias, cuatro casos y sus asignaciones, sin cuentas de paciente ni diagnósticos. Es repetible y usa la auditoría normal, sin desactivar triggers.

Usa exclusivamente una rama de desarrollo y una conexión de propietario asignada explícitamente a `AGENDA_DEMO_DATABASE_URL`. Inicia sesión como Dirección en esa rama y obtén los identificadores de Dirección y del psicólogo o auxiliar/pasante que hará las pruebas. Después:

```powershell
$env:AGENDA_DEMO_DATABASE_URL = 'CONEXION_DIRECTA_DE_LA_RAMA_DE_DESARROLLO'
node ./scripts/seed-agenda-demo.mjs --confirm-development --director UUID_DIRECTOR --assignee UUID_PRACTICANTE_O_PSICOLOGO
Remove-Item Env:AGENDA_DEMO_DATABASE_URL
```

El script no lee `.env` ni `.env.migrations` y exige la confirmación de desarrollo. Esa confirmación no detecta automáticamente si elegiste una rama productiva: verifica la conexión antes de ejecutarlo. Usa los códigos `DEMO-AGENDA-001` a `004` en el selector. El personal continúa siendo la cuenta existente; los pacientes no inician sesión.

## Verificación local

```powershell
npm run build
npm test
npm run lint
npm run test:db
```

Las pruebas PostgreSQL usan un clúster local temporal, un rol de ejecución restringido y bases aisladas. Cubren privacidad de respuestas, casos asignados, concurrencia, adyacencia, reversión de ediciones, versiones, cancelación e historial. Desde `apps/frontend`, ejecuta también `npm test`, `npm run lint` y `npm run build`.
