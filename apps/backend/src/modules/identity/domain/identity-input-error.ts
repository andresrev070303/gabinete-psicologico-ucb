export type IdentityInputCode =
  | 'required'
  | 'invalid_email'
  | 'invalid_name'
  | 'name_too_long'
  | 'invalid_identity_document'
  | 'invalid_identity_document_number'
  | 'invalid_identity_document_complement'
  | 'identity_document_too_long'
  | 'invalid_role'
  | 'password_too_short'
  | 'password_too_long'
  | 'password_composition';

export class IdentityInputError extends Error {
  constructor(
    readonly code: IdentityInputCode,
    message: string,
  ) {
    super(message);
    this.name = 'IdentityInputError';
  }
}
