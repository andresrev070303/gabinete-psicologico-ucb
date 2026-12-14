export type CatalogValue = Readonly<{ code: string; label: string }>;
export type CatalogOption = CatalogValue & Readonly<{ id: string }>;
export type ProgramOption = Readonly<{ id: string; name: string; institutionId: string }>;
export type ProfessionalOption = Readonly<{
  id: string;
  name: string;
  role?: 'psychologist' | 'assistant';
  roleLabel?: string;
}>;

export type CaseIntakeOptions = Readonly<{
  affiliationKinds: readonly CatalogValue[];
  sexValues: readonly CatalogValue[];
  sourceChannels: readonly CatalogValue[];
  origins: readonly CatalogOption[];
  occupations: readonly CatalogOption[];
  programs: readonly ProgramOption[];
  professionals: readonly ProfessionalOption[];
}>;

export type OpenCase = Readonly<{
  id: string;
  code: string;
  state: string;
  stateLabel: string;
  responsibleName: string | null;
}>;

export type PersonSearchResult = Readonly<{
  id: string;
  givenNames: string;
  familyNames: string;
  identityDocNumber: string;
  birthDate: string | null;
  sexRecorded: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  affiliationKind: string | null;
  academicProgramId: string | null;
  academicProgramName: string | null;
  occupationId: string | null;
  occupationCode: string | null;
  occupationLabel: string | null;
  occupationOther: string | null;
  openCases: readonly OpenCase[];
}>;

export type PersonDraft = Readonly<{
  id: string | null;
  givenNames: string;
  familyNames: string;
  identityDocNumber: string;
  identityDocComplement: string;
  birthDate: string | null;
  sexRecorded: string | null;
  affiliationKind: string;
  academicProgramId: string | null;
  occupationId: string | null;
  occupationOther: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
}>;

export type IntakeDraft = Readonly<{
  originId: string;
  originDetail: string | null;
  sourceChannel: string;
  consultationReason: string;
}>;

export type CreateCaseInput = Readonly<{
  person: PersonDraft;
  intake: IntakeDraft;
  responsibleAccountId: string | null;
  existingCaseId: string | null;
  confirmNewCase: boolean;
}>;

export type UpdateCaseInput = Readonly<{
  version: number;
  person: PersonDraft;
  intake: IntakeDraft;
  responsibleAccountId: string | null;
}>;

export type CaseStateEvent = Readonly<{
  id: string;
  changedAt: string;
  fromState: string | null;
  toState: string;
  toStateLabel: string;
  reason: string | null;
}>;

export type CaseWorkflowView = Readonly<{
  id: string;
  caseNumber: string;
  version?: number;
  state: string;
  stateLabel: string;
  openedAt: string;
  responsibleAccountId?: string | null;
  responsibleName: string | null;
  createdByName: string;
  person: Readonly<{
    id: string;
    givenNames: string;
    familyNames: string;
    identityDocNumber: string;
    birthDate: string | null;
    sexRecorded: string | null;
    contactEmail: string | null;
    contactPhone: string | null;
    affiliationKind: string | null;
    academicProgramId?: string | null;
    academicProgramName: string | null;
    occupationId?: string | null;
    occupationLabel: string | null;
    occupationOther: string | null;
  }>;
  intake?: IntakeDraft | null;
  stateHistory: readonly CaseStateEvent[];
  linkedRequest: boolean;
}>;

export type CaseSummary = Readonly<{
  id: string;
  caseNumber: string;
  state: string;
  stateLabel: string;
  openedAt: string;
  personName: string;
  identityDocNumber: string;
  responsibleName: string | null;
  createdByName: string;
}>;
