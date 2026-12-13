import type { AuditContext } from '../../../infrastructure/database/audited-transaction.js';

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

export type CaseIntakeOptions = Readonly<{
  affiliationKinds: readonly Readonly<{ code: string; label: string }>[];
  sexValues: readonly Readonly<{ code: string; label: string }>[];
  sourceChannels: readonly Readonly<{ code: string; label: string }>[];
  origins: readonly Readonly<{ id: string; code: string; label: string }>[];
  occupations: readonly Readonly<{ id: string; code: string; label: string }>[];
  programs: readonly Readonly<{ id: string; name: string; institutionId: string }>[];
  professionals: readonly Readonly<{ id: string; name: string }>[];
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
  state: string;
  stateLabel: string;
  openedAt: string;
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
    academicProgramName: string | null;
    occupationLabel: string | null;
    occupationOther: string | null;
  }>;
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

export interface CaseIntakeUnitOfWork {
  options(): Promise<CaseIntakeOptions>;
  list(): Promise<readonly CaseSummary[]>;
  searchPeople(search: string): Promise<readonly PersonSearchResult[]>;
  create(input: CreateCaseInput): Promise<CaseWorkflowView>;
  detail(caseId: string): Promise<CaseWorkflowView>;
}

export interface CaseIntakeStore {
  run<T>(actor: AuditContext, mutation: boolean, work: (unit: CaseIntakeUnitOfWork) => Promise<T>): Promise<T>;
}
