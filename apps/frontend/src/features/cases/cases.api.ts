import { isNullableText, isRecord, requestJson } from '../../lib/api-response';
import { caseErrorMessages, caseValidationMessages } from './cases.validation';
import type {
  CaseIntakeOptions,
  CaseSummary,
  CaseStateEvent,
  CaseWorkflowView,
  CreateCaseInput,
  IntakeDraft,
  OpenCase,
  PersonSearchResult,
  UpdateCaseInput,
} from './cases.types';

const isCatalogValue = (value: unknown) => isRecord(value) &&
  ['code','label'].every((key) => typeof value[key] === 'string');
const isCatalogOption = (value: unknown) => isRecord(value) &&
  ['id','code','label'].every((key) => typeof value[key] === 'string');
const isProgram = (value: unknown) => isRecord(value) &&
  ['id','name','institutionId'].every((key) => typeof value[key] === 'string');
const isProfessional = (value: unknown) => isRecord(value) &&
  ['id','name'].every((key) => typeof value[key] === 'string') &&
  (value.role === undefined || value.role === 'psychologist' || value.role === 'assistant') &&
  (value.roleLabel === undefined || typeof value.roleLabel === 'string');
const isOpenCase = (value: unknown): value is OpenCase => isRecord(value) &&
  ['id','code','state','stateLabel'].every((key) => typeof value[key] === 'string') &&
  isNullableText(value.responsibleName);
const isPerson = (value: unknown): value is PersonSearchResult => isRecord(value) &&
  ['id','givenNames','familyNames','identityDocNumber'].every((key) => typeof value[key] === 'string') &&
  ['birthDate','sexRecorded','contactEmail','contactPhone','affiliationKind','academicProgramId',
    'academicProgramName','occupationId','occupationCode','occupationLabel','occupationOther'].every((key) => isNullableText(value[key])) &&
  Array.isArray(value.openCases) && value.openCases.every(isOpenCase);
const isOptions = (value: unknown): value is CaseIntakeOptions => isRecord(value) &&
  ['affiliationKinds','sexValues','sourceChannels'].every((key) => Array.isArray(value[key]) && value[key].every(isCatalogValue)) &&
  ['origins','occupations'].every((key) => Array.isArray(value[key]) && value[key].every(isCatalogOption)) &&
  Array.isArray(value.programs) && value.programs.every(isProgram) &&
  Array.isArray(value.professionals) && value.professionals.every(isProfessional);
const isStateEvent = (value: unknown): value is CaseStateEvent => isRecord(value) &&
  ['id','changedAt','toState','toStateLabel'].every((key) => typeof value[key] === 'string') &&
  isNullableText(value.fromState) && isNullableText(value.reason);
const isCaseSummary = (value: unknown): value is CaseSummary => isRecord(value) &&
  ['id','caseNumber','state','stateLabel','openedAt','personName','identityDocNumber','createdByName'].every((key) => typeof value[key] === 'string') &&
  isNullableText(value.responsibleName);
const isIntake = (value: unknown): value is IntakeDraft => isRecord(value) &&
  ['originId', 'sourceChannel', 'consultationReason'].every((key) => typeof value[key] === 'string') &&
  isNullableText(value.originDetail);
const isWorkflow = (value: unknown): value is CaseWorkflowView => {
  if (!isRecord(value) || !isRecord(value.person)) return false;
  const person = value.person;
  return ['id','caseNumber','state','stateLabel','openedAt'].every((key) => typeof value[key] === 'string') &&
    (value.version === undefined || typeof value.version === 'number') &&
    (value.responsibleAccountId === undefined || isNullableText(value.responsibleAccountId)) &&
    typeof value.linkedRequest === 'boolean' && isNullableText(value.responsibleName) && typeof value.createdByName === 'string' &&
    ['id','givenNames','familyNames','identityDocNumber'].every((key) => typeof person[key] === 'string') &&
    (person.academicProgramId === undefined || isNullableText(person.academicProgramId)) &&
    (person.occupationId === undefined || isNullableText(person.occupationId)) &&
    ['birthDate','sexRecorded','contactEmail','contactPhone','affiliationKind','academicProgramName','occupationLabel','occupationOther'].every((key) => isNullableText(person[key])) &&
    (value.intake === undefined || value.intake === null || isIntake(value.intake)) &&
    Array.isArray(value.stateHistory) && value.stateHistory.every(isStateEvent);
};

const options = { messages: caseErrorMessages, validation: caseValidationMessages };

export const getCaseIntakeOptions = (signal: AbortSignal) =>
  requestJson('cases/intake/options', signal, isOptions, { messages: caseErrorMessages });

export const getCases = (signal: AbortSignal) =>
  requestJson('cases', signal, (value): value is readonly CaseSummary[] => Array.isArray(value) && value.every(isCaseSummary), { messages: caseErrorMessages });

export const searchPeople = (search: string, signal: AbortSignal) =>
  requestJson(
    'cases/intake/people/search',
    signal,
    (value): value is readonly PersonSearchResult[] => Array.isArray(value) && value.every(isPerson),
    { method: 'POST', input: { search }, messages: caseErrorMessages },
  );

export const createCase = (input: CreateCaseInput, signal: AbortSignal) =>
  requestJson('cases', signal, isWorkflow, { ...options, method: 'POST', input });

export const updateCase = (id: string, input: UpdateCaseInput, signal: AbortSignal) =>
  requestJson(`cases/${encodeURIComponent(id)}`, signal, isWorkflow, { ...options, method: 'PATCH', input });

export const getCaseWorkflow = (id: string, signal: AbortSignal) =>
  requestJson(`cases/${encodeURIComponent(id)}/workflow`, signal, isWorkflow, { messages: caseErrorMessages });
