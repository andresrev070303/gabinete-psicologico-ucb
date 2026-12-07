# CI obligatorio en nuevas invitaciones de usuarios

- Autor: andresrev070303
- Fecha: 2026-12-06
- Alcance autorizado: exigir CI en las nuevas invitaciones, junto con nombres y correo; revisar los campos de la base y recomendar el tratamiento de apellidos.

## Evidencia y decisiones

Se consultó la conexión configurada del backend con una transacción de solo lectura, sin recuperar nombres, correos ni documentos individuales. Coinciden el esquema conectado y el esquema versionado: `core.person` tiene nombres y apellidos obligatorios y no vacíos; documento de tipo y número opcionales; teléfono, fecha de nacimiento y sexo opcionales. `iam.account` tiene correo obligatorio y único ignorando mayúsculas, persona única, estado y autenticación. `iam.account_role` contiene las asignaciones de rol. Las siete cuentas existentes no tienen documento; ninguna carece de apellidos.

La solicitud exige CI para las invitaciones nuevas. Se recomienda mantener apellidos obligatorio, admitiendo un solo apellido y conservando las reglas de nombres acordadas. Esta recomendación corresponde al directorio institucional actual, no a una regla universal sobre nombres personales. No se solicita fecha de nacimiento, sexo, nombre de usuario ni contraseña en la invitación. La persona establece su contraseña al activar la cuenta.

Se reutilizan `identity_doc_type` y `identity_doc_number`, con tipo interno `ci` y la restricción única existente por tipo y número. El modal y el contrato HTTP separan `identityDocNumber` obligatorio (solo dígitos ASCII) e `identityDocComplement` opcional (letras ASCII y números, sin símbolos ni espacios internos). El backend valida las partes y compone automáticamente el documento completo. Se recortan los extremos, se conservan ceros iniciales y se convierte el complemento a mayúsculas. Se conserva el máximo técnico de 60 caracteres para el documento completo de la BD. La validación comprueba formato y duplicados; no certifica la identidad en SEGIP. Referencia del complemento: [guía oficial SIGEP](https://portal.sigep.gob.bo/wp-content/uploads/2021/12/guiaOperativa_RUPE_servicioWebSegip.pdf).

La pantalla conserva la cabecera de página y retira el título repetido dentro del listado. El buscador por nombre, correo o CI queda fuera de la tarjeta, junto a las acciones. El backend filtra todas las páginas dentro del alcance autorizado, con búsqueda literal, hasta 120 caracteres, NFC y comparación de mayúsculas Unicode mediante la collation ICU `und-x-icu`, cuya existencia se verificó en la BD conectada. La comparación sigue distinguiendo tildes. El formulario alinea nombres y apellidos, reserva una fila completa al correo y presenta CI con un complemento más pequeño. Las opciones de rol son compactas y el diseño móvil se adapta a una columna.

La obligatoriedad se aplica en las nuevas invitaciones del Director y del Administrador. No se aplica un `NOT NULL` global a la tabla compartida de personas ni se inventan documentos para las cuentas existentes. No se modifica la BD remota ni se ejecutan migraciones. El bootstrap y las ediciones anteriores conservan su contrato; completar los documentos de las cuentas existentes queda como trabajo separado.

## Implementación y verificación

- [x] Incorporar el validador puro y el campo obligatorio en los contratos y pipes de ambas invitaciones.
- [x] Guardar tipo y número en la transacción existente; traducir conflictos de documento a un error de campo sin exponer valores.
- [x] Añadir CI obligatorio al modal y validar en el cliente; conservar apellidos obligatorio y los permisos vigentes. Mostrar CI o «Sin registrar» en el listado, dentro del mismo alcance de autorización.
- [x] Probar normalización, formato, requeridos, conflicto de CI, persistencia, rollback y la conservación del flujo de invitación; ejecutar las verificaciones afectadas.
- [x] Actualizar las guías del backend y frontend con el contrato y los límites de esta entrega.
- [x] Separar CI numérico y complemento alfanumérico opcional, con errores independientes en cliente y servidor y composición automática al guardar.
- [x] Reorganizar modal y listado, eliminar la cabecera repetida y situar el buscador fuera de la tabla. Comprobar búsqueda, reinicio y conservación de paginación, caracteres literales y alcance de permisos.

Verificación: 263 pruebas de frontend y 311 de backend aprobadas; compilación de ambas aplicaciones aprobada. En PostgreSQL local temporal pasaron 115 pruebas de integración y 7 pruebas de transacciones auditadas, incluyendo CI obligatorio, complemento normalizado, persistencia, conflicto concurrente, ausencia de escrituras parciales, búsqueda antes de paginar y alcance de permisos. La búsqueda cubre mayúsculas acentuadas y entradas Unicode equivalentes tras NFC. El servidor temporal se detuvo al terminar. La BD conectada se inspeccionó únicamente en modo de solo lectura; no se modificaron registros remotos ni se enviaron invitaciones reales. La revisión visual se bloqueó porque Computer Use no pudo identificar con seguridad la URL de Chrome; no se afirma una comprobación visual del render.

Lint de ambas aplicaciones aprobado, sin avisos pendientes. No se ha ejecutado una revisión independiente Goldfish en este ajuste.
