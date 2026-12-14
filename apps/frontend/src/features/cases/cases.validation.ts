import { textMessages } from '../../lib/form-validation';
import type { ValidationMessages } from '../../lib/form-validation';

export const caseTextRules = {
  givenNames: { label: 'Los nombres', min: 1, max: 160 },
  familyNames: { label: 'Los apellidos', min: 1, max: 160 },
  contactPhone: { label: 'El teléfono', max: 50, optional: true },
  originDetail: { label: 'El detalle del origen', max: 200, optional: true },
  occupationOther: { label: 'La ocupación', max: 140, optional: true },
  consultationReason: { label: 'El motivo de consulta', min: 2, max: 800, multiline: true },
} as const;

const identityDocumentMessages = {
  required: 'El CI es obligatorio.',
  invalid_identity_document_number: 'El CI debe contener solo números.',
  invalid_identity_document_complement: 'El complemento admite letras y números, sin espacios.',
  identity_document_too_long: 'El CI y el complemento superan el máximo permitido.',
  invalid_identity_document: 'Revisa el CI y su complemento.',
  immutable: 'El CI de una persona existente no se cambia desde el alta de un caso.',
  duplicate: 'Ese CI ya está registrado. Busca y selecciona a la persona existente.',
};
const selectMessages = {
  required: 'Selecciona una opción.',
  invalid_choice: 'Selecciona una opción disponible.',
  invalid: 'La opción dejó de estar disponible. Actualiza el formulario.',
  not_applicable: 'Este dato no corresponde a la opción seleccionada.',
};
const dateMessages = {
  required: 'Ingresa la fecha de nacimiento.',
  invalid_date: 'Ingresa una fecha válida.',
  future_date: 'La fecha de nacimiento no puede estar en el futuro.',
};
export const caseValidationMessages: ValidationMessages = {
  ...Object.fromEntries(Object.entries(caseTextRules).map(([field, rule]) => [field, textMessages(rule)])),
  identityDocNumber: identityDocumentMessages,
  identityDocComplement: identityDocumentMessages,
  birthDate: dateMessages,
  sexRecorded: selectMessages,
  affiliationKind: selectMessages,
  academicProgramId: selectMessages,
  occupationId: selectMessages,
  originId: selectMessages,
  originDetail: textMessages(caseTextRules.originDetail),
  sourceChannel: selectMessages,
  responsibleAccountId: selectMessages,
  consultationReason: textMessages(caseTextRules.consultationReason),
  contactEmail: {
    required: 'El correo es obligatorio.',
    invalid_email: 'Ingresa un correo válido.',
  },
  contactPhone: {
    invalid: 'Ingresa un teléfono válido.',
    invalid_contact_phone: 'Ingresa un teléfono válido.',
    contact_phone_too_long: 'El teléfono no debe superar 50 caracteres.',
  },
};

export const caseErrorMessages = {
  forbidden: 'Tu cuenta no tiene permiso para registrar casos.',
  not_found: 'La persona o el caso dejó de estar disponible. Vuelve a buscar.',
  invalid_input: 'Revisa los datos del formulario.',
  identity_document_conflict: 'Ese CI ya está registrado. Busca y selecciona a la persona existente.',
  open_case_exists: 'La persona ya tiene un caso abierto. Actualiza la búsqueda y elige vincularlo o confirma que es otro caso.',
  case_not_linkable: 'El caso seleccionado ya no está abierto. Actualiza la búsqueda.',
  case_outside_scope: 'Esta persona tiene un caso abierto que no puedes consultar. Solicita a Dirección que revise o vincule la nueva solicitud.',
  invalid_responsible: 'Selecciona un responsable válido para este caso.',
  version_conflict: 'El caso cambió en otra ventana. Cierra y vuelve a abrirlo para ver los datos actuales.',
  unavailable: 'No pudimos guardar el caso. Intenta nuevamente.',
};
