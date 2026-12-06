# Validaciones de identidad y errores por campo

Implementación autorizada por el usuario a partir de `concepts_brief.md`. La contraseña nueva exige mínimo 10 caracteres, mayúscula, minúscula, dígito y símbolo. La ayuda visible no presenta el máximo técnico como un rango.

## Base de revisión

- Commit inicial: `b9953e4c68521c14add88f73cb54f01ea2214218`.
- Cambio previo: `concepts_brief.md`, sin seguimiento, contiene la definición acordada. No hay cambios previos de código.
- Arquitectura: monolito modular por dominio y capas según `apps/backend/README.md`; presentación React y clientes REST según `apps/frontend/README.md`.

## Ejecución

- [x] Ajustar `apps/backend/src/modules/identity/domain/identity-input.ts` y sus pruebas: correo coherente y contraseña nueva de 10 a 128 caracteres con composición; errores de dominio sin dependencia HTTP.
- [x] Ajustar `apps/backend/src/modules/identity/domain/account-lifecycle.rules.ts`, los pipes de login, invitación, activación y cambio, y un adaptador pequeño de errores de entrada en presentation; responder con códigos por campo sin exponer valores.
- [x] Añadir validaciones y traducción de errores de identidad en `apps/frontend/src/lib`, y un componente de error accesible en `src/components`. Conectar `auth.api.ts`, `useAuthentication.ts` y `accounts.api.ts` con ese contrato.
- [x] Ajustar `AuthenticationPanel.tsx`, `AccountsPanel.tsx`, `ActivationPanel.tsx`, `OwnAccessPanel.tsx`, `OperationalRoleFields.tsx` y los estilos de errores. Comprobar localmente campos y confirmación, mostrar los errores debajo de cada campo y mantener el rechazo de credenciales como error general.
- [x] Ajustar pruebas afectadas de frontend y backend, incluido `apps/frontend/src/App.spec.tsx` y los fixtures PostgreSQL de identidad y bootstrap, y añadir cobertura de límites, composición, Unicode, campos y compatibilidad de login.
- [x] Actualizar instrucciones de bootstrap, README de frontend y backend y `concepts_brief.md` con la política y los mensajes finales.
- [x] Ejecutar pruebas, compilación y lint de ambas aplicaciones, y pruebas de integración locales pertinentes. Revisar el diff y corregir fallos dentro del alcance.

## Ajuste de presentación solicitado después de implementar

- [x] Agrupar cada campo de la invitación con su error en `AccountsPanel.tsx` y `styles/layout.css`, para mantenerlos en la misma columna en escritorio y móvil.
- [x] Ajustar `styles/theme.css`: rojo más vivo, errores de campo explícitamente rojos y fondo rojo suave para controles inválidos, también con foco y autocompletado. Neutralizar el fondo azul del autocompletado en todos los campos de texto.
- [x] Separar los mensajes de longitud mínima y composición en `lib/identity-validation.ts`, tanto para validación local como para códigos del backend, y ajustar pruebas de validación y formularios.
- [x] Verificar pruebas de frontend, lint y compilación; actualizar el resumen de implementación. Pasaron las 226 pruebas del frontend, build y lint. Se comprobó que el error de correo está después de su entrada y dentro de su misma celda.

La inspección visual adicional quedó pendiente porque el host del navegador no está disponible. Se retiró el montaje de prueba con datos ficticios y se detuvo el servidor local usado para esa comprobación.

## Campos obligatorios y nombres

- [x] Diferenciar campos vacíos de formatos inválidos en los validadores de identidad del frontend y backend. Normalizar nombres con NFC, recorte y reducción de espacios; conservar mayúsculas, letras Unicode, guiones y apóstrofos; rechazar dígitos y otros símbolos.
- [x] Reutilizar esa validación en invitaciones y edición de cuentas, incluidos los errores HTTP por campo de `UpdateAccountPipe` y `AccountEditor.tsx`.
- [x] Marcar obligatorios en acceso y gestión de cuentas mediante `RequiredMark.tsx`, salvo en el login principal; mantener la asociación accesible entre etiqueta, campo y error.
- [x] Poner blanco el fondo de acceso y reforzar la sombra de la tarjeta en `styles/layout.css`. Mostrar el error general del login en rojo, sin fondo rosado, manteniendo los campos inválidos con el estilo acordado.
- [x] Ajustar pruebas de nombres, campos obligatorios y formularios; ejecutar pruebas, compilación y lint afectados; actualizar documentación.

Pasaron 244 pruebas de frontend, 295 de backend y las 117 comprobaciones de integración con PostgreSQL temporal, incluidas las transacciones auditadas. Compilación y lint correctos en ambas aplicaciones. El host de pestañas sigue indisponible; el acceso nativo tampoco permitió inspeccionar la ventana minimizada, por lo que no se afirma una comprobación visual del render.

## Límites

Sin evaluador de fortaleza, sin lista de contraseñas filtradas, sin cambio de hashing ni migraciones. Se conserva scrypt con sal aleatoria y la autenticación existente. Las reglas nuevas de composición no bloquean el login de contraseñas ya guardadas.

## Verificación

Últimas pruebas aprobadas: backend 295, frontend 244, PostgreSQL 110 y transacciones auditadas 7. Las 4 pruebas HTTP pasaron en el bloque inicial. Compilación y lint de ambas aplicaciones aprobados. PostgreSQL temporal detenido al finalizar. Se usaron datos ficticios, sin modificar Neon ni enviar correos. La revisión independiente Goldfish aún no se ha ejecutado.

Comandos: `npm run build` y `npm run lint` en cada aplicación; `npm test -- --maxWorkers=4` en ambas; `npm test -- --config ./vitest.config.e2e.ts --maxWorkers=4` y `npm run test:db` en backend.

Los pipes y las respuestas de excepción se apoyan en la [documentación de pipes de NestJS](https://docs.nestjs.com/pipes) y la [documentación de excepciones](https://docs.nestjs.com/exception-filters). La política de contraseña corresponde a la decisión explícita del usuario.

---

### Ciclo de supuestos

- `[UNVERIFIED]`: contrato externo pendiente de comprobar.
- `[ACK]`: supuesto aceptado con una comprobación pendiente.
