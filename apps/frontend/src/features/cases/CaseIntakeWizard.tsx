import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { FormField } from '../../components/FormField';
import { LoadingIndicator } from '../../components/LoadingIndicator';
import { useActionFeedback } from '../../components/ActionFeedback';
import { useAsyncMutation, useAsyncResource } from '../../lib/useAsyncResource';
import { FormValidationError, getTextError, hasErrors, normalizeText } from '../../lib/form-validation';
import { useFieldErrors } from '../../lib/useFieldErrors';
import {
  combineIdentityDocument,
  getContactPhoneError,
  getEmailError,
  getIdentityDocumentComplementError,
  getIdentityDocumentNumberError,
  getNameError,
  normalizeContactPhone,
  normalizeEmail,
  normalizeName,
} from '../../lib/identity-validation';
import { caseTextRules, caseValidationMessages } from './cases.validation';
import { createCase, searchPeople, updateCase } from './cases.api';
import type { CaseIntakeOptions, CaseWorkflowView, PersonDraft, PersonSearchResult } from './cases.types';

type PersonForm = {
  id: string | null;
  givenNames: string;
  familyNames: string;
  identityDocNumber: string;
  identityDocComplement: string;
  birthDate: string;
  sexRecorded: string;
  affiliationKind: string;
  academicProgramId: string;
  occupationId: string;
  occupationOther: string;
  contactEmail: string;
  contactPhone: string;
};
type IntakeForm = {
  originId: string;
  originDetail: string;
  sourceChannel: string;
  consultationReason: string;
};
const emptyPerson: PersonForm = {
  id: null, givenNames: '', familyNames: '', identityDocNumber: '',
  identityDocComplement: '', birthDate: '', sexRecorded: '', affiliationKind: '',
  academicProgramId: '', occupationId: '', occupationOther: '', contactEmail: '', contactPhone: '',
};
const emptyIntake: IntakeForm = { originId: '', originDetail: '', sourceChannel: '', consultationReason: '' };
function initialPerson(person: PersonSearchResult, options: CaseIntakeOptions): PersonForm {
  const [number, complement = ''] = person.identityDocNumber.split('-', 2);
  const studentOccupationId = options.occupations.find((item) => item.code === 'student')?.id ?? '';
  return {
    id: person.id,
    givenNames: person.givenNames,
    familyNames: person.familyNames,
    identityDocNumber: number ?? person.identityDocNumber,
    identityDocComplement: complement,
    birthDate: person.birthDate ?? '',
    sexRecorded: ['female', 'male', 'not_disclosed'].includes(person.sexRecorded ?? '') ? person.sexRecorded ?? '' : '',
    affiliationKind: person.affiliationKind ?? '',
    academicProgramId: person.academicProgramId ?? '',
    occupationId: person.occupationId ?? (person.affiliationKind === 'student' && person.academicProgramId ? studentOccupationId : ''),
    occupationOther: person.occupationOther ?? '',
    contactEmail: person.contactEmail ?? '',
    contactPhone: person.contactPhone ?? '',
  };
}

function initialPersonFromCase(existingCase: CaseWorkflowView, options: CaseIntakeOptions): PersonForm {
  const person = existingCase.person;
  const [number, complement = ''] = person.identityDocNumber.split('-', 2);
  const studentOccupationId = options.occupations.find((item) => item.code === 'student')?.id ?? '';
  return {
    id: person.id,
    givenNames: person.givenNames,
    familyNames: person.familyNames,
    identityDocNumber: number ?? person.identityDocNumber,
    identityDocComplement: complement,
    birthDate: person.birthDate ?? '',
    sexRecorded: ['female', 'male', 'not_disclosed'].includes(person.sexRecorded ?? '') ? person.sexRecorded ?? '' : '',
    affiliationKind: person.affiliationKind ?? '',
    academicProgramId: person.academicProgramId ?? '',
    occupationId: person.occupationId ?? (person.affiliationKind === 'student' && person.academicProgramName ? studentOccupationId : ''),
    occupationOther: person.occupationOther ?? '',
    contactEmail: person.contactEmail ?? '',
    contactPhone: person.contactPhone ?? '',
  };
}

function initialIntakeFromCase(existingCase: CaseWorkflowView): IntakeForm {
  if (!existingCase.intake) return emptyIntake;
  return {
    originId: existingCase.intake.originId,
    originDetail: existingCase.intake.originDetail ?? '',
    sourceChannel: existingCase.intake.sourceChannel,
    consultationReason: existingCase.intake.consultationReason,
  };
}

function withOtherLast<T extends Readonly<{ code: string }>>(items: readonly T[]): readonly T[] {
  return [...items].sort((a, b) => Number(a.code === 'other') - Number(b.code === 'other'));
}

export function CaseIntakeWizard({
  options,
  defaultResponsibleAccountId,
  initialCase = null,
  onCreated,
}: {
  options: CaseIntakeOptions;
  defaultResponsibleAccountId: string;
  initialCase?: CaseWorkflowView | null;
  onCreated: (item: CaseWorkflowView) => void;
}) {
  const isEdit = Boolean(initialCase);
  const [personForm, setPersonForm] = useState<PersonForm>(() =>
    initialCase ? initialPersonFromCase(initialCase, options) : emptyPerson,
  );
  const [intake, setIntake] = useState<IntakeForm>(() =>
    initialCase ? initialIntakeFromCase(initialCase) : emptyIntake,
  );
  const [selectedPerson, setSelectedPerson] = useState<PersonSearchResult | null>(null);
  const [registeringNewPerson, setRegisteringNewPerson] = useState(isEdit);
  const [searchText, setSearchText] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [responsibleAccountId, setResponsibleAccountId] = useState(() =>
    initialCase ? (initialCase.responsibleAccountId ?? '') : defaultResponsibleAccountId,
  );
  const [existingCaseId, setExistingCaseId] = useState('');
  const [caseChoice, setCaseChoice] = useState<'new' | 'link'>('new');
  const action = useAsyncMutation();
  const feedback = useActionFeedback();
  const { fieldErrors, setFieldErrors, clearFieldError } = useFieldErrors<string>();

  useEffect(() => {
    if (isEdit) return;
    const timer = window.setTimeout(() => setSearchQuery(searchText.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [isEdit, searchText]);
  const searchLoader = useCallback((signal: AbortSignal) => searchPeople(searchQuery, signal), [searchQuery]);
  const people = useAsyncResource(searchLoader, !isEdit && !selectedPerson && searchQuery.length >= 2);
  const openCases = selectedPerson?.openCases ?? [];
  const selectedOpenCase = openCases.find((item) => item.id === existingCaseId) ?? openCases[0];
  const selectedOccupation = options.occupations.find((item) => item.id === personForm.occupationId);
  const occupationIsOther = selectedOccupation?.code === 'other';
  const occupationIsStudent = selectedOccupation?.code === 'student';
  const needsCaseChoice = !isEdit && openCases.length > 0;
  const waitingWithoutResponsible = !responsibleAccountId && caseChoice === 'new';
  const canClearResponsible = !isEdit || initialCase?.state === 'waiting';

  function setPersonField(field: keyof PersonForm, value: string) {
    setPersonForm((current) => ({ ...current, [field]: value }));
    clearFieldError(field);
  }
  function setIntakeField(field: keyof IntakeForm, value: string) {
    setIntake((current) => ({ ...current, [field]: value }));
    clearFieldError(field);
  }
  function selectPerson(person: PersonSearchResult) {
    setSelectedPerson(person);
    setRegisteringNewPerson(false);
    setPersonForm(initialPerson(person, options));
    setSearchText('');
    setSearchQuery('');
    setFieldErrors({});
    setCaseChoice(person.openCases.length ? 'link' : 'new');
    setExistingCaseId(person.openCases[0]?.id ?? '');
  }
  function registerNewPerson() {
    const query = searchQuery || searchText.trim();
    setSelectedPerson(null);
    setRegisteringNewPerson(true);
    setPersonForm({ ...emptyPerson, ...( /^\d+$/u.test(query) ? { identityDocNumber: query } : { givenNames: query }) });
    setSearchText('');
    setSearchQuery('');
    setFieldErrors({});
  }

  function validatePerson(): boolean {
    const errors: Record<string, string | undefined> = {
      givenNames: getNameError(personForm.givenNames, 'givenNames'),
      familyNames: getNameError(personForm.familyNames, 'familyNames'),
      identityDocNumber: isEdit || selectedPerson ? undefined : getIdentityDocumentNumberError(personForm.identityDocNumber),
      identityDocComplement: isEdit || selectedPerson ? undefined : getIdentityDocumentComplementError(personForm.identityDocComplement),
      affiliationKind: personForm.affiliationKind ? undefined : caseValidationMessages.affiliationKind?.required,
      contactEmail: personForm.contactEmail.trim() ? getEmailError(normalizeEmail(personForm.contactEmail)) : undefined,
      contactPhone: personForm.contactPhone.trim() ? getContactPhoneError(personForm.contactPhone) : undefined,
    };
    if (personForm.birthDate) {
      const date = new Date(`${personForm.birthDate}T00:00:00Z`);
      if (!/^\d{4}-\d{2}-\d{2}$/u.test(personForm.birthDate) || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== personForm.birthDate)
        errors.birthDate = 'Ingresa una fecha válida.';
      else if (personForm.birthDate > new Intl.DateTimeFormat('en-CA', { timeZone: 'America/La_Paz' }).format(new Date()))
        errors.birthDate = 'La fecha de nacimiento no puede estar en el futuro.';
    }
    if (occupationIsOther && !personForm.occupationOther.trim())
      errors.occupationOther = 'Especifica la ocupación.';
    if (personForm.occupationId && !options.occupations.some((item) => item.id === personForm.occupationId))
      errors.occupationId = 'Selecciona una ocupación disponible.';
    if (occupationIsStudent && personForm.academicProgramId && !options.programs.some((item) => item.id === personForm.academicProgramId))
      errors.academicProgramId = 'Selecciona un programa disponible.';
    setFieldErrors(errors);
    return !hasErrors(errors);
  }

  function validateIntake(): boolean {
    const errors: Record<string, string | undefined> = {
      originId: intake.originId ? undefined : 'Selecciona el origen de la solicitud.',
      sourceChannel: intake.sourceChannel ? undefined : 'Selecciona cómo se recibió la solicitud.',
      consultationReason: getTextError(intake.consultationReason, caseTextRules.consultationReason),
    };
    if (intake.originId && options.origins.find((item) => item.id === intake.originId)?.code === 'other' && !intake.originDetail.trim())
      errors.originDetail = 'Especifica el origen.';
    setFieldErrors((current) => ({ ...current, ...errors }));
    return !hasErrors(errors);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (action.busy) return;
    const personValid = validatePerson();
    const intakeValid = validateIntake();
    if (!personValid || !intakeValid) return;
    const document = combineIdentityDocument(personForm.identityDocNumber, personForm.identityDocComplement);
    const person: PersonDraft = {
      id: initialCase?.person.id ?? selectedPerson?.id ?? null,
      givenNames: normalizeName(personForm.givenNames),
      familyNames: normalizeName(personForm.familyNames),
      identityDocNumber: personForm.identityDocNumber.trim(),
      identityDocComplement: personForm.identityDocComplement.trim().toUpperCase(),
      birthDate: personForm.birthDate || null,
      sexRecorded: personForm.sexRecorded || null,
      affiliationKind: personForm.affiliationKind,
      academicProgramId: personForm.academicProgramId || null,
      occupationId: personForm.occupationId || null,
      occupationOther: personForm.occupationOther.trim() ? normalizeText(personForm.occupationOther) : null,
      contactEmail: personForm.contactEmail.trim() ? normalizeEmail(personForm.contactEmail) : null,
      contactPhone: normalizeContactPhone(personForm.contactPhone),
    };
    if (!document) return;
    setFieldErrors({});
    const confirmed = await feedback.confirm(
      isEdit
        ? {
            title: 'Guardar cambios del caso',
            message: 'Se actualizarán los datos del caso y el responsable asignado.',
            confirmLabel: 'Guardar cambios',
          }
        : {
            title: 'Registrar caso',
            message: caseChoice === 'link'
              ? 'La solicitud se vinculará al caso abierto seleccionado y quedará disponible para su seguimiento.'
              : 'Se guardarán los datos de identificación y la solicitud para iniciar el seguimiento del caso.',
            confirmLabel: 'Registrar caso',
          },
    );
    if (!confirmed) return;
    const intakePayload = {
      originId: intake.originId,
      originDetail: intake.originDetail.trim() ? normalizeText(intake.originDetail) : null,
      sourceChannel: intake.sourceChannel,
      consultationReason: normalizeText(intake.consultationReason, true),
    };
    await action.run(
      (signal) =>
        isEdit && initialCase
          ? updateCase(
              initialCase.id,
              {
                version: initialCase.version ?? 1,
                person,
                intake: intakePayload,
                responsibleAccountId: responsibleAccountId || null,
              },
              signal,
            )
          : createCase(
              {
                person,
                intake: intakePayload,
                responsibleAccountId: caseChoice === 'link' ? null : responsibleAccountId || null,
                existingCaseId: caseChoice === 'link' ? selectedOpenCase?.id ?? null : null,
                confirmNewCase: caseChoice === 'new' && needsCaseChoice,
              },
              signal,
            ),
      (item) => {
        onCreated(item);
        feedback.success(isEdit ? 'Caso actualizado correctamente.' : 'Caso registrado correctamente.');
      },
      (failure) => {
        if (failure instanceof FormValidationError) {
          setFieldErrors(failure.fields);
          return true;
        }
        return false;
      },
    );
  }

  const searchBusy = people.busy || searchText.trim() !== searchQuery;
  const searchResults = searchBusy || people.error ? [] : people.data ?? [];
  return (
    <section className="case-intake-panel surface-panel" aria-label={isEdit ? `Editar caso ${initialCase?.caseNumber}` : 'Registrar un caso'}>
      <div className="case-intake-heading">
        <div>
          <span className="eyebrow">Atención psicológica</span>
          <h2 id="case-intake-dialog-title">
            {isEdit ? `Editar caso ${initialCase?.caseNumber}` : 'Registrar nuevo caso'}
          </h2>
        </div>
      </div>

      <form noValidate onSubmit={(event) => void submit(event)}>
          <div className="case-form-section">
            <h3>Datos de la persona</h3>
            {!isEdit && (
              <>
                <FormField label="Buscar una persona existente por nombre o CI">
                  {(props) => <input {...props} autoComplete="off" maxLength={80} value={searchText} onChange={(event) => { setSearchText(event.target.value); setSelectedPerson(null); setRegisteringNewPerson(false); setCaseChoice('new'); setExistingCaseId(''); }} placeholder="Escribe un nombre o CI para buscar" />}
                </FormField>
                {searchText.trim().length >= 2 && !selectedPerson && (
                  <div className="case-search-results" aria-live="polite">
                    {searchBusy && <LoadingIndicator label="Buscando persona" />}
                    {people.error && !searchBusy && <p role="alert">{people.error} <button type="button" onClick={() => void people.refresh()}>Reintentar</button></p>}
                    {!searchBusy && !people.error && searchResults.map((person) => (
                      <button className="case-person-result" key={person.id} type="button" onClick={() => selectPerson(person)}>
                        <span><strong>{person.givenNames} {person.familyNames}</strong><small>CI {person.identityDocNumber}</small></span>
                        {person.openCases.length > 0 && <span className="case-result-badge">{person.openCases.length} caso{person.openCases.length === 1 ? '' : 's'} abierto{person.openCases.length === 1 ? '' : 's'}</span>}
                      </button>
                    ))}
                    {!searchBusy && !people.error && searchResults.length === 0 && <div className="case-search-empty"><p>No encontramos una persona con esa búsqueda. Puedes registrarla como nueva.</p></div>}
                  </div>
                )}
                {selectedPerson && (
                  <div className="case-selected-person">
                    <div><strong>Persona seleccionada</strong><span>{selectedPerson.givenNames} {selectedPerson.familyNames} · CI {selectedPerson.identityDocNumber}</span></div>
                    <button type="button" onClick={() => { setSelectedPerson(null); setRegisteringNewPerson(false); setPersonForm(emptyPerson); setCaseChoice('new'); setExistingCaseId(''); }}>Cambiar persona</button>
                  </div>
                )}
                {!selectedPerson && !registeringNewPerson && (!searchText.trim() || searchText.trim().length < 2 || (!searchBusy && !people.error && searchResults.length === 0)) && (
                  <button className="case-secondary-action" type="button" onClick={registerNewPerson}>Registrar persona nueva</button>
                )}
              </>
            )}
            {(isEdit || selectedPerson || registeringNewPerson) && <>
            {needsCaseChoice && (
              <fieldset className="case-open-cases">
                <legend>Esta persona ya tiene un caso abierto</legend>
                <label className="case-radio-option"><input type="radio" name="caseChoice" value="link" checked={caseChoice === 'link'} onChange={() => setCaseChoice('link')} />Vincular la solicitud al caso existente</label>
                <FormField label="Caso abierto" required={caseChoice === 'link'}>
                  {(props) => <select {...props} value={existingCaseId} disabled={caseChoice !== 'link'} onChange={(event) => setExistingCaseId(event.target.value)}><option value="" hidden>Selecciona un caso</option>{openCases.map((item) => <option key={item.id} value={item.id}>{item.code} · {item.stateLabel}{item.responsibleName ? ` · ${item.responsibleName}` : ''}</option>)}</select>}
                </FormField>
                <label className="case-radio-option"><input type="radio" name="caseChoice" value="new" checked={caseChoice === 'new'} onChange={() => setCaseChoice('new')} />Crear un caso independiente</label>
              </fieldset>
            )}

            <div className="case-form-grid">
              <FormField label="Nombres" required error={fieldErrors.givenNames}>{(props) => <input {...props} autoComplete="given-name" maxLength={160} value={personForm.givenNames} onChange={(event) => setPersonField('givenNames', event.target.value)} />}</FormField>
              <FormField label="Apellidos" required error={fieldErrors.familyNames}>{(props) => <input {...props} autoComplete="family-name" maxLength={160} value={personForm.familyNames} onChange={(event) => setPersonField('familyNames', event.target.value)} />}</FormField>
              <div className="case-identity-document-fields">
                <FormField label="CI" required error={fieldErrors.identityDocNumber}>{(props) => <input {...props} inputMode="numeric" autoComplete="off" maxLength={60} placeholder="Ej. 1234567" readOnly={isEdit || !!selectedPerson} value={personForm.identityDocNumber} onChange={(event) => setPersonField('identityDocNumber', event.target.value)} />}</FormField>
                <FormField label="Complemento" error={fieldErrors.identityDocComplement}>{(props) => <input {...props} autoComplete="off" maxLength={60} placeholder="Ej. 1A" readOnly={isEdit || !!selectedPerson} value={personForm.identityDocComplement} onChange={(event) => setPersonField('identityDocComplement', event.target.value)} />}</FormField>
              </div>
              <FormField label="Fecha de nacimiento" error={fieldErrors.birthDate}>{(props) => <input {...props} type="date" max={new Intl.DateTimeFormat('en-CA', { timeZone: 'America/La_Paz' }).format(new Date())} value={personForm.birthDate} onChange={(event) => setPersonField('birthDate', event.target.value)} />}</FormField>
              <FormField label="Sexo registrado" error={fieldErrors.sexRecorded}>{(props) => <select {...props} value={personForm.sexRecorded} onChange={(event) => setPersonField('sexRecorded', event.target.value)}><option value="" hidden>Selecciona el sexo</option>{options.sexValues.map((item) => <option key={item.code} value={item.code}>{item.label}</option>)}</select>}</FormField>
              <FormField label="Vínculo con la UCB" required error={fieldErrors.affiliationKind}>{(props) => <select {...props} value={personForm.affiliationKind} onChange={(event) => setPersonField('affiliationKind', event.target.value)}><option value="" hidden>Selecciona el vínculo</option>{options.affiliationKinds.map((item) => <option key={item.code} value={item.code}>{item.label}</option>)}</select>}</FormField>
              <FormField label="Ocupación" error={fieldErrors.occupationId}>{(props) => <select {...props} value={personForm.occupationId} onChange={(event) => { const next = options.occupations.find((option) => option.id === event.target.value); setPersonField('occupationId', event.target.value); if (next?.code !== 'other') setPersonField('occupationOther', ''); if (next?.code !== 'student') setPersonField('academicProgramId', ''); }}><option value="" hidden>Selecciona la ocupación</option>{withOtherLast(options.occupations).map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select>}</FormField>
              {selectedOccupation?.code === 'student' && <FormField label="Carrera o programa" error={fieldErrors.academicProgramId}>{(props) => <select {...props} value={personForm.academicProgramId} onChange={(event) => setPersonField('academicProgramId', event.target.value)}><option value="" hidden>Selecciona carrera o programa</option>{options.programs.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>}</FormField>}
              {occupationIsOther && <FormField label="Especifica la ocupación" required error={fieldErrors.occupationOther}>{(props) => <input {...props} maxLength={140} value={personForm.occupationOther} onChange={(event) => setPersonField('occupationOther', event.target.value)} />}</FormField>}
              <FormField label="Teléfono" error={fieldErrors.contactPhone}>{(props) => <input {...props} type="tel" autoComplete="tel" maxLength={50} value={personForm.contactPhone} onChange={(event) => setPersonField('contactPhone', event.target.value)} />}</FormField>
              <FormField label="Correo" error={fieldErrors.contactEmail}>{(props) => <input {...props} type="email" autoComplete="email" maxLength={254} value={personForm.contactEmail} onChange={(event) => setPersonField('contactEmail', event.target.value)} />}</FormField>
            </div>
            </>}
          </div>

          <div className="case-form-section">
            <h3>Datos de la solicitud</h3>
            <div className="case-form-grid">
              <FormField label="Origen de la solicitud" required error={fieldErrors.originId}>{(props) => <select {...props} value={intake.originId} onChange={(event) => setIntakeField('originId', event.target.value)}><option value="" hidden>Selecciona el origen</option>{withOtherLast(options.origins).map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select>}</FormField>
              {options.origins.find((item) => item.id === intake.originId)?.code === 'other' && <FormField label="Especifica el origen" required error={fieldErrors.originDetail}>{(props) => <input {...props} maxLength={200} value={intake.originDetail} onChange={(event) => setIntakeField('originDetail', event.target.value)} />}</FormField>}
              <FormField label="Canal de recepción" required error={fieldErrors.sourceChannel}>{(props) => <select {...props} value={intake.sourceChannel} onChange={(event) => setIntakeField('sourceChannel', event.target.value)}><option value="" hidden>Selecciona cómo se recibió</option>{options.sourceChannels.map((item) => <option key={item.code} value={item.code}>{item.label}</option>)}</select>}</FormField>
              <FormField label="Motivo de consulta" required error={fieldErrors.consultationReason}>{(props) => <textarea {...props} rows={4} maxLength={800} value={intake.consultationReason} onChange={(event) => setIntakeField('consultationReason', event.target.value)} placeholder="Describe brevemente el motivo informado por la persona." />}</FormField>
            </div>
          </div>

          <div className="case-form-section">
            <h3>Responsable</h3>
            {!isEdit && caseChoice === 'link' && selectedOpenCase ? (
              <div className="case-link-summary"><strong>Solicitud vinculada a {selectedOpenCase.code}</strong><span>El caso conservará su estado «{selectedOpenCase.stateLabel}» y responsable actual.</span></div>
            ) : (
              <FormField label="Responsable del caso" error={fieldErrors.responsibleAccountId}>
                {(props) => (
                  <select
                    {...props}
                    value={responsibleAccountId}
                    onChange={(event) => {
                      setResponsibleAccountId(event.target.value);
                      clearFieldError('responsibleAccountId');
                    }}
                  >
                    {canClearResponsible ? (
                      <option value="">Sin asignar · quedará En espera</option>
                    ) : (
                      <option value="" hidden>Selecciona un responsable</option>
                    )}
                    {options.professionals.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                        {item.roleLabel ? ` · ${item.roleLabel}` : ''}
                      </option>
                    ))}
                  </select>
                )}
              </FormField>
            )}
            {needsCaseChoice && caseChoice === 'new' && <p className="case-open-warning" role="status">Se abrirá un caso independiente aunque la persona tenga otro caso abierto. El servidor volverá a comprobar esta decisión al guardar.</p>}
            <div className="case-review-card">
              <strong>Resumen antes de guardar</strong>
              <span>{personForm.givenNames} {personForm.familyNames} · CI {combineIdentityDocument(personForm.identityDocNumber, personForm.identityDocComplement)}</span>
              <span>{options.origins.find((item) => item.id === intake.originId)?.label || 'Origen sin seleccionar'} · {intake.sourceChannel ? options.sourceChannels.find((item) => item.code === intake.sourceChannel)?.label : 'Canal sin seleccionar'}</span>
              <p>{intake.consultationReason}</p>
              <small>
                {isEdit
                  ? responsibleAccountId
                    ? initialCase?.state === 'waiting'
                      ? 'Al guardar, el caso pasará de En espera a Asignado.'
                      : 'Se actualizarán los datos del caso y el responsable asignado.'
                    : 'El caso permanecerá En espera.'
                  : caseChoice === 'link'
                    ? 'Se agregará la solicitud al caso existente.'
                    : waitingWithoutResponsible
                      ? 'El nuevo caso iniciará En espera.'
                      : 'El nuevo caso iniciará Asignado.'}
              </small>
            </div>
          </div>

        {action.error && <p className="feedback" role="alert">{action.error}</p>}
        <div className="case-wizard-actions">
          <button type="submit" className="primary-button" disabled={action.busy || (!isEdit && caseChoice === 'link' && !selectedOpenCase)}>
            {action.busy
              ? 'Guardando caso…'
              : isEdit
                ? 'Guardar cambios'
                : caseChoice === 'link'
                  ? 'Vincular solicitud'
                  : 'Crear caso'}
          </button>
        </div>
      </form>
    </section>
  );
}
