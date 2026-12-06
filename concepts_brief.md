# Validaciones de identidad

- **Autor:** andresrev070303
- **Fecha:** 2026-12-06
- **Estado:** Implementado y verificado con pruebas automatizadas locales.

## Descripción

El login, las invitaciones de cuentas y los formularios para establecer o cambiar la contraseña deben aplicar reglas coherentes. El backend valida los datos y el frontend muestra mensajes en español debajo del campo correspondiente, sin avisos nativos del navegador.

## Reglas acordadas

### Correo electrónico

- Es obligatorio en el login y en las invitaciones de cuentas, incluidas las que gestiona el director.
- Se quitan únicamente los espacios externos y se convierte la dirección a minúsculas. Por ejemplo, `Usuario@Ejemplo.com` se procesa como `usuario@ejemplo.com`.
- Se valida la dirección completa: un único `@`, una parte local y un dominio válidos, sin espacios internos ni caracteres de control. Se conserva el límite de 254 caracteres del correo y de 64 para la parte local.
- Se conserva la dirección del usuario: no se eliminan puntos ni sufijos como `+equipo`.
- Al invitar, un correo duplicado después de normalizarse produce un error asociado al campo correo. La comprobación de unicidad en la base de datos sigue resolviendo también los envíos concurrentes.
- El formato no demuestra que exista el buzón. El flujo de invitación y activación comprueba el acceso a esa dirección.

### Nombres y apellidos

- Son obligatorios. Si están vacíos, se informa que los nombres o los apellidos son obligatorios, según el campo.
- Se normalizan a NFC, se recortan espacios externos y se reducen espacios repetidos entre palabras. Se conservan las tildes y las mayúsculas o minúsculas que escribe la persona; no se convierten automáticamente a otro estilo.
- Se admiten letras Unicode, espacios, guiones y apóstrofos entre segmentos del nombre. Se rechazan números, otros símbolos y caracteres de control. El límite sigue siendo de 160 caracteres después de normalizar.
- Estas reglas se aplican en invitaciones, edición de cuentas y bootstrap. El backend informa los errores por campo; el frontend distingue campo obligatorio, formato y exceso de longitud.
- La preservación de la escritura considera las variaciones descritas en [Personal names around the world, W3C](https://www.w3.org/International/questions/qa-personal-names).

### Contraseña nueva

- La longitud permitida es de **10 a 128 caracteres**, incluidos ambos límites. Diez es el mínimo, no una longitud exacta.
- La ayuda inicial presenta el mínimo y los tipos de caracteres requeridos. Un campo vacío informa que la nueva contraseña es obligatoria. Si tiene de 1 a 9 caracteres, el error es «La contraseña debe tener mínimo 10 caracteres». Al alcanzar el mínimo, si falta algún tipo de carácter, el error es «La contraseña debe incluir al menos una mayúscula, una minúscula, un número y un símbolo». El máximo técnico no se presenta como un rango; una entrada que lo supere recibe el mensaje «La contraseña es demasiado larga».
- Debe incluir al menos una letra mayúscula, una letra minúscula, un dígito y un carácter especial de puntuación o símbolo. Los espacios y los caracteres de control no cumplen el requisito de carácter especial.
- No se agrega un verificador de contraseñas débiles, comunes o filtradas, ni una lista de bloqueo.
- La aplicación no recorta espacios ni convierte la contraseña a mayúsculas o minúsculas. Se conserva el soporte actual para espacios y caracteres Unicode.
- La política se aplica al establecer la contraseña desde una invitación o recuperación y al cambiarla desde la propia cuenta. El comando de creación del administrador usa el mismo validador.
- La confirmación debe coincidir exactamente y se comprueba en el frontend; no es necesario enviarla al backend.
- El backend utiliza el servicio existente de scrypt con sal aleatoria para generar y verificar el hash. La biblioteca aplica su normalización Unicode interna de forma consistente en ambas operaciones.

### Login

- Se exige un correo con formato válido y una contraseña no vacía, conservando los límites técnicos de entrada.
- No se aplica a la contraseña ingresada la política de longitud y composición para contraseñas nuevas; se verifica contra el hash guardado.
- Si las credenciales no coinciden, se conserva un mensaje general que no identifica cuál de los dos datos es incorrecto.
- La pantalla de acceso tiene fondo blanco y una tarjeta con sombra. El mensaje de credenciales incorrectas se muestra solo en rojo, sin fondo rosado.
- Los campos obligatorios de acceso y gestión de cuentas se identifican con un asterisco, salvo en el login principal; los atributos de accesibilidad conservan el nombre de cada campo y su condición obligatoria.

## Implementación

1. **Backend:** las reglas permanecen en el dominio de identidad. Los pipes reutilizan el mismo validador de correo y el validador de contraseña nueva, que exige los cuatro tipos de caracteres. Un adaptador de presentación transforma los errores de dominio en una respuesta `400` con `code: validation_failed` y códigos en `fieldErrors`, sin incluir valores ingresados.
2. **Cliente de la API:** interpreta esos errores y conserva la asociación con el campo. Los errores de formato tienen mensajes controlados en español. El conflicto de correo se muestra bajo el correo; la contraseña actual incorrecta se muestra bajo su campo en el formulario autenticado.
3. **Formularios:** desactivar la validación nativa mediante `noValidate` y mostrar los errores debajo del campo, asociados mediante `aria-invalid` y `aria-describedby`. Aplicar esto al login, las invitaciones y los formularios de activación, recuperación y cambio de contraseña.
4. **Validación local:** comprobar campos obligatorios, formato, longitud, composición de contraseña nueva y confirmación antes de enviar. El backend vuelve a comprobar las reglas que le corresponden. La longitud se cuenta de la misma manera en ambos lados, siguiendo el conteo Unicode actual del backend.
5. **Presentación:** mostrar errores al intentar enviar; después, permitir corregir y volver a validar el campo. Los problemas de conexión, enlaces inválidos y credenciales rechazadas tienen mensajes generales. Al desactivar la validación nativa en invitaciones, mantener las comprobaciones existentes de nombres y roles.
6. **Verificación:** ajustar las pruebas de validadores, respuestas de API y formularios para cubrir los límites de 9, 10, 128 y 129 caracteres; normalización y formato de correo; confirmación; errores por campo; y preservación de la contraseña enviada. Comprobar también contraseñas nuevas que cumplen los cuatro tipos de caracteres, rechazar las que omiten cualquiera de ellos y verificar que un espacio no sustituye al carácter especial.

## Decisiones y límites del alcance

El alcance es la validación de correo y contraseña y su presentación en los flujos de acceso y cuentas. No incluye un cambio del método de autenticación ni un evaluador de fortaleza de contraseña.

Se descartó exigir al menos 15 caracteres porque el usuario eligió un mínimo de 10. Se descartó limitar el máximo a 15 para permitir contraseñas más largas. Se exige al menos una mayúscula, una minúscula, un dígito y un carácter especial. El usuario excluyó el verificador de contraseñas débiles.

## Verificación

Pasaron 295 pruebas unitarias del backend, 244 del frontend, 110 pruebas con PostgreSQL temporal y 7 comprobaciones de transacciones auditadas. Las 4 pruebas HTTP pasaron en el bloque inicial. La compilación y el lint de ambas aplicaciones finalizaron sin errores. Las pruebas verifican límites, composición, Unicode, preservación de contraseñas, normalización de nombres y correo y errores por campo. Los flujos locales de invitación, edición de cuentas, activación, recuperación, cambio de contraseña y revocación de sesiones también pasaron.

La validación local y la del backend cuentan caracteres Unicode de forma coherente; se retiraron las restricciones nativas de contraseña que usaban otro conteo. Las invitaciones comprueban también los campos obligatorios y el rol después de desactivar los avisos del navegador.

Cada campo de invitación agrupa su etiqueta, entrada y mensaje en la misma celda de la cuadrícula. El color de error es un rojo más vivo, con fondo rojo suave y foco rojo en los controles inválidos; el autocompletado utiliza el fondo neutro o de error correspondiente. Tras este ajuste pasaron las 226 pruebas del frontend, su compilación y lint. La inspección visual adicional no pudo realizarse porque el navegador conectado no estaba disponible.

La revisión realizada corresponde a lectura del código y pruebas automatizadas. La revisión Goldfish independiente es una etapa posterior del flujo EGM.
