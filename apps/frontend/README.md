# Gabinete UCB — Frontend

Aplicación React + TypeScript + Vite del Gabinete de Servicios Psicológicos.
La interfaz está en español; los identificadores y contratos de código están en inglés.

## Desarrollo local

Desde esta carpeta:

```powershell
npm ci
npm run dev -- --port 5173 --strictPort
```

Configura `VITE_API_URL=/api` en tu archivo `.env` local, usando `.env.example` como referencia.
El proxy de Vite reenvía `/api` al backend local en `http://localhost:3000`.
En Render conserva la configuración existente del proxy y las cookies de sesión.
Las variables `VITE_*` son públicas: no deben contener contraseñas, tokens ni credenciales de Neon.

## Organización

- `src/components`: marca, iconos, controles compartidos de búsqueda, carga y retroalimentación.
- `src/features/auth`: presentación y estado del acceso; utiliza el cliente HTTP existente.
- `src/features/accounts`: invitaciones, activación, administración, sesiones y auditoría.
- `src/features/practicum`: prácticas, tareas, cronómetro y registros de horas.
- `src/features/institutional`: gestión unificada de actividades, convenios, proyectos y equipo.
- `src/features/notifications`: campana de avisos internos persistentes y lectura bajo demanda.
- `src/features/agenda`: calendario mensual compartido, consulta de feriados y reserva de ambientes.
- `src/features/cases`: recepción inicial de solicitudes, búsqueda/registro de personas, vinculación/apertura de casos y consulta de workflow.
- `src/features/health`: verificación del estado de conectividad con el backend y base de datos.
- `src/features/workspace`: estructura autenticada, navegación por perfil y composición de pantallas.
- `src/lib`: cliente HTTP y funciones de presentación en español.
- `src/styles`: colores, tipografía, componentes y adaptación a pantallas pequeñas.

Esta organización corresponde a la presentación del sistema cliente-servidor con backend monolítico modular por dominio y capas, comunicado mediante REST/HTTPS. Los componentes reutilizan los contratos y clientes API actuales; las reglas de negocio y la autorización se mantienen en el backend.

## Perfiles y alcance visual

| Perfil existente   | Vista preparada                                                                                         |
| ------------------ | ------------------------------------------------------------------------------------------------------- |
| Administrador      | Dirección del Gabinete, auditoría autorizada y estado del servicio                                      |
| Director           | Usuarios autorizados, practicantes, gestión institucional, agenda, casos; evaluaciones y reportes (*Próximamente*) |
| Psicólogo          | Agenda, casos, gestión institucional, prácticas supervisadas; evaluaciones (*Próximamente*)             |
| Auxiliar / pasante | Mis actividades y horas, agenda, casos, gestión institucional; mi práctica (*Próximamente*)             |
| Tesista            | Mis actividades y horas, gestión institucional; proyecto, mi práctica y documentos (*Próximamente*)     |

Los menús de cuentas y auditoría requieren los permisos recibidos de la API. Invitación, edición de rol y reincorporación permiten seleccionar un único rol operativo. La edición ofrece **Sin rol operativo** para retirar expresamente el acceso. Las cuentas previas con varios perfiles requieren elegir cuál conservar al editar; abrir el formulario no modifica sus accesos. Sus menús siguen combinándose sin duplicados. El backend también rechaza nuevas asignaciones múltiples. Ocultar controles en el frontend no sustituye la autorización del backend.

Pasante es una denominación de práctica dentro del perfil auxiliar existente; este rediseño no agrega un sexto rol de seguridad.

Usuarios, invitaciones, activación, mi cuenta, auditoría, prácticas, gestión institucional, notificaciones, agenda y recepción inicial de casos utilizan sus operaciones actuales de la API. Prácticas ya utiliza la API: el estudiante registra tiempo y el Director consulta los mismos registros y totales, sin aprobación; el Psicólogo puede consultar sus prácticas supervisadas. Evaluaciones, Reportes, Proyecto, Documentos y la pestaña de Archivos dentro de un caso muestran **Próximamente** (previstos para la segunda etapa del proyecto), sin simular guardados.

**Usuarios**, **Practicantes** (también las supervisiones del Psicólogo) y **Gestión institucional** comparten la distribución del listado: buscador y acciones fuera de la tarjeta de la tabla, sin títulos repetidos. El componente `ListSearch` consulta la API 300 ms después de la última pulsación; Buscar o Enter aplican inmediatamente el texto y Limpiar vuelve a la primera página sin filtro. Las coincidencias son parciales por nombre/correo/CI en Usuarios, nombre/correo en Practicantes y nombre/institución en Gestión institucional. El filtro se conserva al paginar, actualizar y volver desde un detalle; las peticiones anteriores se cancelan y sus respuestas no pueden reemplazar resultados nuevos. Se puede seguir escribiendo mientras carga y se conservan las filas anteriores hasta recibir la respuesta.

Los tres listados anteriores se ordenan en el servidor antes de paginar, por nombre completo o título, con orden español que respeta tildes y ñ y un identificador como desempate. Las personas del equipo y los registros relacionados de Gestión institucional siguen el mismo criterio. Registro de horas y Auditoría también separan sus controles de la tarjeta, pero conservan el orden cronológico de sus historiales. En **Casos**, `CasesPanel` muestra la tabla de casos dentro del alcance autorizado, permite filtrar en cliente por nombre, CI o número de caso, abrir el asistente de recepción (`CaseIntakeWizard`) y consultar el workflow y la ficha personal (`CaseWorkflowView`, cuya pestaña Archivos permanece informativa como *Próximamente*).

**Nuevo usuario** abre un modal con nombres y apellidos juntos, correo en una fila completa y CI junto a **Complemento**. Los nombres, apellidos, CI, correo y, para Dirección, un rol operativo son obligatorios; se admite un solo apellido. El CI acepta únicamente dígitos ASCII; el complemento acepta letras ASCII y números, sin espacios internos ni símbolos. Se recortan sus espacios externos y se conserva el CI como texto. El cliente envía las partes separadas y el backend las combina, conservando ceros iniciales y normalizando el complemento a mayúsculas. El rol se muestra en opciones compactas y el modal se adapta a una columna en pantallas pequeñas. La lista muestra el CI completo o **Sin registrar** para cuentas anteriores. Los errores de cada campo y los duplicados aparecen debajo de la entrada correspondiente. El modal se cierra con Cancelar, la X o Escape; mientras se envía, bloquea el cierre y los envíos repetidos. Al crear la invitación, cierra el modal, actualiza la lista y conserva el resultado de entrega o el enlace privado. Al cancelar y volver a abrir, comienza sin datos ni errores anteriores.

**Mi agenda** muestra un calendario mensual compartido (lunes a domingo con domingos bloqueados para reserva, semanas iniciando en lunes y zona horaria de Bolivia) para Dirección, Psicólogo y Auxiliar/pasante. Permite avanzar y retroceder meses, volver a Hoy, filtrar por ambiente (Sala 1, Sala 2, Cámara Gesell y NeuroLab), consultar etiquetas informativas de feriados nacionales y departamentales, y crear, editar o cancelar reservas de ambientes (vinculadas a un caso abierto accesible para Consulta, Evaluación o Sesión, o independientes para Entrevista, Práctica u Otro).

Antes de probar prácticas, aplica la migración del backend siguiendo la [guía de Neon y prácticas](../backend/docs/practicum.md). No se agregan variables de entorno ni cambia `VITE_API_URL=/api`.

El estudiante abre **Mis actividades y horas** directamente, sin inscripción adicional ni supervisor.
**Crear** y **Play** abren el mismo modal con Proyecto, Actividad y Descripción;
admite opciones nuevas y actividades asignadas por Dirección. El Director ve el
directorio de practicantes y puede asignar con el mismo modal, seleccionando al
destinatario. Se necesita la migración `0007_entry_details_actions.sql`. Proyecto y Actividad usan listas desplegables propias con búsqueda y teclado. Retomar inicia directamente. Actividades y Registro de horas se presentan en pestañas. Las actividades son filas compactas: la activa se fija primero y cambia Retomar por el contador y Detener a la derecha. Las filas de horas del estudiante muestran Eliminar, Editar y Retomar. El Director sólo ve registros y totales, sin columna Acciones; la asignación permanece en el directorio. No hay migraciones posteriores a `0007` para este ajuste. Editar abre Proyecto, Actividad y Descripción sin campos de hora; Eliminar pide confirmación y conserva el borrado lógico. Historial se retira de la interfaz y se conserva la auditoría interna. Se retira el registro manual y el formulario de estado de actividades. Stop congela el contador y el de la tabla al pulsarlo, con confirmación del servidor y recuperación visible si falla.

El acceso continúa siendo por invitación. La ayuda del login explica cómo contactar al responsable; no ofrece registro público ni una recuperación pública inexistente.

Los formularios de acceso e invitación normalizan el correo a minúsculas y recortan sus espacios externos. Los errores de validación aparecen en español debajo del campo, sin avisos nativos del navegador; el backend repite las comprobaciones y devuelve códigos por campo. Las contraseñas nuevas exigen mínimo 10 caracteres, mayúscula, minúscula, dígito y símbolo, con un límite técnico de 128 caracteres Unicode. Se conservan los espacios y no se evalúa su fortaleza. El login verifica la contraseña existente sin exigirle la política de creación vigente.

Los obligatorios de acceso y cuentas muestran un asterisco, salvo en el login principal, y un mensaje específico cuando están vacíos. Nombres y apellidos se normalizan a NFC, se recortan y se reducen sus espacios repetidos conservando las mayúsculas y tildes originales. Admiten letras Unicode, guiones y apóstrofos; rechazan números y otros símbolos. La misma validación se utiliza al invitar y editar cuentas. El acceso tiene fondo blanco y tarjeta con sombra; el error de credenciales aparece como texto rojo sin fondo rosado.

**Gestionar cuenta** reúne datos personales y rol en un solo formulario con **Guardar cambios**. El cliente compara los valores normalizados y muestra **No hay cambios para guardar** sin llamar a la API cuando no se modificaron. El guardado conjunto es una sola transacción; cambiar únicamente datos personales conserva las sesiones. Las acciones de desactivación, nueva invitación y recuperación mantienen sus formularios separados y validación propia, sin avisos HTML nativos. Las confirmaciones de desactivación y recuperación se exigen también en el backend; sus errores y los del motivo aparecen debajo del control correspondiente. La autenticación reciente sigue siendo obligatoria para las operaciones administrativas; su mensaje explica cuándo volver a iniciar sesión. El modal devuelve el foco al botón de la lista al cerrar con la X, el botón de cierre o Escape e impide cerrar y reenviar mientras guarda.

**Nuevo usuario** admite teléfono de contacto opcional, editable después. Los campos opcionales de cuentas no llevan esa palabra en la etiqueta: el asterisco distingue los obligatorios. Registro, edición y contacto propio recortan espacios externos, reducen espacios repetidos y guardan un valor vacío como nulo. Admiten dígitos ASCII, `+` solo al inicio, espacios, guiones, puntos y paréntesis, hasta 50 caracteres; los errores aparecen debajo del campo.

Los modales de prácticas (crear, asignar y editar actividad) y Gestión institucional (crear/editar registro y añadir institución) usan la misma presentación de errores: obligatorios con `*`, `noValidate`, entrada roja y mensaje descriptivo debajo, enlazado mediante `aria-describedby`. `FormField`, `FieldError` y `useFieldErrors` comparten la presentación; las reglas y traducciones se mantienen por módulo. Se distingue un campo vacío de uno corto, largo, con caracteres de control o una selección no disponible. El cambio de estado de una práctica también valida su estado y motivo. Las confirmaciones sin campos no añaden requisitos.

En estos modales los textos se normalizan a NFC y se recortan antes de enviarse. Los nombres de proyectos, actividades e instituciones, títulos y lugares conservan números, tildes y puntuación; deben incluir alguna letra o número. Las entradas de una línea reducen los espacios repetidos. Las descripciones conservan párrafos y espacios internos; si quedan vacías se envían como `null`. Los códigos opcionales admiten letras, números, espacios, puntos, guiones, guiones bajos y barras. Se conservan las mayúsculas originales. El backend repite las comprobaciones y devuelve códigos por campo; el cliente sólo traduce campos y códigos conocidos, sin mostrar mensajes internos del servidor.

Las actividades institucionales requieren fecha y hora de inicio válidas; el fin es opcional y, si se indica, necesita fecha y hora y debe ser posterior al inicio. Las vigencias de convenios y proyectos son opcionales: no se admite fin sin inicio y pueden comenzar y terminar el mismo día. Se permiten fechas futuras para planificar; una actividad ya completada no puede trasladarse al futuro. Los horarios se interpretan en Bolivia y las fechas imposibles (incluido el año cero) se rechazan.

## Estilo y accesibilidad

Paleta: amarillo `#FFC145`, celeste `#2D9CDB`, azul `#1B4F72`, crema `#FDF6E3` y texto `#2C3E50`. Se usa una sola familia tipográfica del sistema. El workspace tiene un menú lateral azul compacto, con perfil y accesos por rol, selección amarilla y cierre de sesión al pie. En pantallas pequeñas se abre como diálogo nativo. La cabecera mantiene la campana y Mi cuenta. El inicio presenta accesos rápidos en tarjetas, con acentos crema, amarillo y azul, sin cifras de ejemplo ni gráficos decorativos. El saludo utiliza la hora de Bolivia: Buenos días de 06:00 a 11:59, Buenas tardes de 12:00 a 18:59 y Buenas noches en el resto del horario. Se actualiza cada minuto y al recuperar el foco, sin consultas de red ni efectos en el vencimiento de sesión. Incluye estados de error, foco visible, etiquetas de campos, mostrar/ocultar contraseña y enlace para saltar al contenido.

El símbolo de la aplicación es propio de esta interfaz y no representa un logotipo oficial de la universidad. No se incorporan fuentes externas ni bibliotecas nuevas.

## Verificación

```powershell
npm run lint
npm test
npm run test:cov
npm run build
```

Las pruebas usan respuestas HTTP simuladas y no conectan con Neon ni envían correos.
Comprueba también el login, menú móvil y formularios en el navegador antes de publicar cambios visuales.

# Gestión institucional y campana

La sección **Gestión institucional** ofrece una lista común y un formulario con un desplegable de tipos. Dirección administra los registros; las demás cuentas operativas consultan los registros asignados. La campana muestra avisos internos persistentes y permite abrir el registro y marcarlo leído. Se actualiza cada 60 segundos en pestañas visibles, al recuperar el foco y al abrirla. No envía correo.

Antes de probar, aplica la migración `0008` del backend y vuelve a ingresar para actualizar los permisos. Se conserva `VITE_API_URL=/api`. Los detalles y el procedimiento de Neon están en [la guía del backend](../backend/docs/institutional.md).
