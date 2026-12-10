# Calendario compartido y reserva de ambientes

- Autor: andresrev070303.
- Fecha: 2026-12-09.
- Estado: análisis técnico inicial; pendiente de contrastar las fuentes institucionales antes de implementar las reglas que dependen de ellas.
- Base revisada: `fc9f6f410fe4c571b4eb0e305a2c5256d1594cf7`; el árbol de trabajo estaba limpio al comenzar.

## Solicitud

Implementar un calendario compartido para reservar ambientes del Gabinete. Quienes tengan acceso deben poder consultar el ambiente, el horario y quién lo reservó. Crear reservas mediante modal, con campos obligatorios señalados con asterisco y validación descriptiva debajo de cada campo, tanto en frontend como en backend. Los nombres de ambientes, las reglas de acceso y el diseño deben concordar con la propuesta, el perfil, las entrevistas y la bibliografía de arquitectura proporcionados por el autor.

## Evidencia disponible

- `apps/frontend/src/features/agenda/AgendaCalendar.tsx` presenta un calendario mensual de consulta. Actualmente no consulta ni guarda reservas.
- `apps/frontend/src/features/agenda/agenda.calendar.ts` calcula semanas desde el lunes y la fecha actual de Bolivia.
- La navegación actual incluye la agenda para Director y Psicólogo. `WorkspaceContent.tsx` todavía no pasa la identidad al calendario.
- `apps/backend/drizzle/0000_baseline.sql` ya define `agenda.room`, `agenda.appointment` y `agenda.appointment_history`.
- La restricción `room_no_overlap` impide reservas activas que se solapen en el mismo ambiente. `professional_no_overlap` evita solapamientos para el profesional. Ambas usan intervalos semiabiertos: una reserva puede comenzar cuando termina la anterior.
- `case_id` es nullable. La disponibilidad de una sala puede representarse sin incorporar datos del paciente a la reserva.
- La agenda ya tiene historial de cambios y auditoría de filas en PostgreSQL.
- Los módulos existentes siguen la estructura `domain`, `application`, `infrastructure` y `presentation`, con puertos, servicios de aplicación y adaptadores PostgreSQL. La aplicación es un monolito modular NestJS con React y TypeScript en el frontend.
- `IdentityTransactions` verifica la sesión y los permisos dentro de la transacción. Los formularios existentes ofrecen `FormField`, normalización NFC, mensajes por campo, `noValidate` y controles de petición abortables.

## Fuentes pendientes

La propuesta, el perfil, las entrevistas y la bibliografía indicada no se encontraron en el árbol del proyecto, incluyendo archivos ocultos fuera de dependencias y resultados de compilación. Una búsqueda acotada en Pages accesibles tampoco devolvió esas fuentes; esto no demuestra que no existan en otras ubicaciones.

Se solicitó al autor la ruta de los documentos. Hace falta leerlos para establecer:

1. Nombres reales y tipos de ambientes; no se ha definido un catálogo ficticio.
2. Personas autorizadas a reservar, consultar, modificar y cancelar, además de Director y Psicólogo mencionados en la solicitud.
3. Reglas institucionales de horarios, duración, anticipación y eventual aprobación de reservas.
4. Si el motivo es público o restringido y si el Director tiene acceso justificado a información del consultante en esta vista.
5. Bibliografía concreta con la que se debe contrastar la arquitectura.

## Propuesta de implementación para contrastar

### Calendario y formulario

Conservar la navegación mensual existente e incorporar reservas por ambiente, selección de día, detalle del horario y responsable, filtros por ambiente y actualización de la disponibilidad. La vista debe distinguir carga, lista vacía, fallo de conexión y conflicto al guardar. El catálogo debe usar los nombres institucionales verificados o los ya registrados en `agenda.room`.

Crear, editar y cancelar mediante modales accesibles, con retorno del foco al cerrar, bloqueo de envíos repetidos y conservación del contenido ante un error. Antes de guardar una edición, comparar valores normalizados para informar si no hay cambios.

### Datos y acceso

Mostrar ambiente, horario y responsable en la vista compartida. La propuesta inicial separa la información operativa de cualquier información del paciente; el rol Director por sí solo no acredita autorización para toda información clínica. La visibilidad de un motivo libre y cualquier vínculo con un caso deben resolverse con las fuentes antes de incorporarse a la API.

La autorización debe aplicarse en el backend y en las proyecciones SQL, además de controlar las acciones de la interfaz. Verificar la sesión y los permisos actuales dentro de cada transacción.

### Integridad

Reutilizar las tablas y restricciones existentes. Resolver conflictos también en PostgreSQL, porque una comprobación previa en pantalla no evita dos solicitudes simultáneas. Traducir la violación de la restricción de ambiente o profesional en un error de conflicto identificable y descriptivo. Mantener cancelación lógica e historial; no borrar reservas físicamente.

Fechas y horas se interpretan en `America/La_Paz` y se almacenan como `timestamptz`. Validar fechas reales, fin posterior al inicio y los límites institucionales que se confirmen en las fuentes. Los campos narrativos deben admitir números, tildes y puntuación cuando tengan sentido, normalizarse a NFC y recortarse; los identificadores y opciones deben validarse contra sus catálogos.

### Organización prevista

- Crear `apps/backend/src/modules/agenda/{domain,application,infrastructure,presentation}` y registrar su módulo.
- Ampliar `apps/frontend/src/features/agenda` con contratos, API, formulario, detalle de reserva y validación, reutilizando los componentes y utilidades actuales.
- Pasar la identidad a la agenda desde `WorkspaceContent` y aplicar las capacidades verificadas en la navegación.
- Añadir una migración incremental para permisos o campos que resulten necesarios. Conservar intactas las migraciones publicadas y documentar su aplicación.
- Añadir pruebas y actualizar los README y la guía funcional de agenda. No se han aplicado migraciones a una base externa.

## Verificación prevista

- Fechas imposibles, campos vacíos, horarios incompletos, fin anterior o igual al inicio y normalización de textos.
- Errores debajo del campo, asteriscos junto a la etiqueta, ausencia de avisos HTML nativos y mensaje de edición sin cambios.
- Dos solicitudes simultáneas para un mismo ambiente: una se guarda y la otra recibe conflicto.
- Solapamiento de un profesional entre dos ambientes y aceptación de reservas contiguas.
- Cancelación que libera el intervalo, conservación del historial y reversión completa ante un fallo.
- Usuario sin permiso, sesión revocada y modificación o cancelación de una reserva ajena.
- Proyecciones de respuesta que no expongan datos privados a otros usuarios del calendario.
- Respuestas antiguas al navegar entre meses, fallos de conexión y doble envío del formulario.
- Compilación, lint, pruebas del módulo y pruebas HTTP con PostgreSQL temporal.

## Límite del estado actual

Este documento registra la investigación y la propuesta inicial. No acredita conformidad con documentos que aún no se han leído, una revisión Goldfish independiente ni una implementación terminada. Las decisiones institucionales pendientes requieren las fuentes solicitadas.
