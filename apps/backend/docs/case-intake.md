# Registro inicial de casos

La primera entrega del workflow integra el alta de una solicitud con la creación
del caso y, cuando corresponde, la actualización de la ficha de la persona. Se
accede desde **Casos** en el workspace.

## Alcance

- Buscar personas por CI o nombre y seleccionar una ficha existente.
- Registrar una persona nueva con CI obligatorio y complemento opcional. La fecha
  de nacimiento se guarda cuando se conoce; la edad se calcula al mostrarla.
- Guardar sexo, vínculo con la UCB, carrera/programa, contacto y ocupación. La
  ocupación usa catálogo y permite **Otro** con detalle.
- Mostrar la carrera sólo cuando la ocupación sea **Estudiante**. El catálogo
  inicial de Cochabamba se carga desde la oferta académica publicada por la UCB.
- Guardar el origen, canal de recepción y motivo informado como texto libre. El
  motivo se normaliza en Unicode y espacios; no se convierte en diagnóstico ni
  en categoría automática.
- Asignar opcionalmente un psicólogo activo. Con responsable el caso inicia
  **Asignado**; sin responsable inicia **En espera**.
- Advertir si la persona tiene un caso abierto y permitir vincular la nueva
  solicitud o confirmar explícitamente un caso independiente.
- Mostrar el estado e historial del caso, separar la ficha personal y dejar una
  pestaña de archivos que explica que la carga aún no está habilitada.

La atención urgente no tiene un campo distinto: toda solicitud usa el mismo
flujo. La pestaña de archivos no sube ni almacena documentos. La interfaz y la API
no capturan notas clínicas de sesión en esta primera entrega.

## Persistencia e integridad

Persona, solicitud, caso, responsable e historial inicial se guardan dentro de
una transacción. Si se vincula una solicitud a un caso abierto, se conserva el
estado y el responsable del caso. El CI de una persona existente no se modifica
desde este formulario. Las transiciones permitidas y el historial continúan
protegidos por las reglas de PostgreSQL ya definidas para el workflow.

Las consultas y mutaciones requieren `cases.intake.manage` y registran
auditoría. Dirección puede consultar todos los casos y ve quién los registró;
los psicólogos sólo reciben casos creados por su propia cuenta. La migración
`0011_case_intake.sql` instala el núcleo del catálogo y del workflow; `0012`
amplía las ocupaciones y carreras, y concede acceso de consulta/registro a
psicólogos manteniendo el filtro por creador en el backend.

## Activación

Desde `apps/backend`, configura `.env.migrations` con la conexión directa del
propietario y ejecuta `npm run db:migrate`. Después reinicia backend y frontend y
vuelve a iniciar sesión para cargar los permisos actualizados. El catálogo inicial
de carreras se basa en la [oferta de pregrado UCB Cochabamba](https://cba.ucb.edu.bo/oferta-pregrado-ucb-cochabamba/).
