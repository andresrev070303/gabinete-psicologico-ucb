import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { LoadingIndicator } from '../../components/LoadingIndicator';
import { useAsyncResource, useAsyncMutation } from '../../lib/useAsyncResource';
import {
  createRecord,
  updateRecord,
  getInstitutionalCatalog,
  createInstitution,
} from './institutional.api';
import {
  kindForType,
  scheduledDuration,
  typeLabels,
} from './institutional.presentation';
import { InstitutionalTeamPicker } from './InstitutionalTeamPicker';
import { ScheduleFields } from './ScheduleFields';
import { readSchedule, serializeSchedule } from './institutional.schedule';
import { FormField } from '../../components/FormField';
import { useActionFeedback } from '../../components/ActionFeedback';
import { useFieldErrors } from '../../lib/useFieldErrors';
import {
  FormValidationError,
  getTextError,
  hasErrors,
  normalizeText,
} from '../../lib/form-validation';
import {
  institutionalTextRules,
  recordFieldErrors,
  validateSchedule,
} from './institutional.validation';
import type {
  RecordDetails,
  RecordDraft,
  RecordType,
  TeamMember,
} from './institutional.types';

export function RecordDialog({
  details,
  accountId,
  onSaved,
  onClose,
}: {
  details?: RecordDetails;
  accountId: string;
  onSaved: (details: RecordDetails) => Promise<void>;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    heading = useId();
  const current = details?.record;
  const [type, setType] = useState<RecordType>(current?.type ?? 'workshop');
  const kind = kindForType(type);
  const [title, setTitle] = useState(current?.title ?? ''),
    [description, setDescription] = useState(current?.description ?? '');
  const [start, setStart] = useState(
      readSchedule(current?.startsAt ?? null, kind),
    ),
    [end, setEnd] = useState(readSchedule(current?.endsAt ?? null, kind));
  const [institutionId, setInstitutionId] = useState(
      current?.institutionId ?? '',
    ),
    [responsible, setResponsible] = useState(
      current?.responsibleAccountId ?? accountId,
    );
  const [members, setMembers] = useState<readonly string[]>(
    details?.team.map((member) => member.accountId) ?? [],
  );
  const [projectId, setProjectId] = useState(current?.projectId ?? ''),
    [agreementId, setAgreementId] = useState(current?.agreementId ?? '');
  const [newInstitution, setNewInstitution] = useState(false);
  const [institutionRequestId, setInstitutionRequestId] = useState(() =>
    crypto.randomUUID(),
  );
  const [linksOpen, setLinksOpen] = useState(
    !!(current?.projectId || current?.agreementId),
  );
  const [institutionName, setInstitutionName] = useState(''),
    [institutionKind, setInstitutionKind] = useState('school');
  const [ids] = useState(() => ({
    record: crypto.randomUUID(),
  }));
  const action = useAsyncMutation();
  const feedback = useActionFeedback();
  const { fieldErrors, setFieldErrors, clearFieldError } =
    useFieldErrors<string>();
  const institutionErrors = useFieldErrors<string>();
  const loader = useCallback(
    (signal: AbortSignal) => getInstitutionalCatalog(signal),
    [],
  );
  const catalog = useAsyncResource(loader);
  const people: TeamMember[] = [...(catalog.data?.people ?? [])];
  for (const person of details?.team ?? [])
    if (!people.some((item) => item.accountId === person.accountId))
      people.push(person);
  const selectedAgreement = catalog.data?.agreements.find(
    (item) => item.id === agreementId,
  );
  const blocked = action.busy || catalog.busy || !catalog.data;
  const serializedStart = serializeSchedule(start, kind);
  const serializedEnd = serializeSchedule(end, kind);
  const duration =
    kind === 'activity'
      ? scheduledDuration(serializedStart, serializedEnd)
      : null;
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => {
      if (element?.open) element.close();
    };
  }, []);
  function changeType(next: RecordType) {
    setFieldErrors({});
    const nextKind = kindForType(next);
    if (nextKind !== kind) {
      setStart(readSchedule(null, nextKind));
      setEnd(readSchedule(null, nextKind));
      setProjectId('');
      setAgreementId('');
    }
    setType(next);
  }
  async function addInstitution() {
    if (action.busy) return;
    const errors = {
      name: getTextError(institutionName, institutionalTextRules.name),
      kind: [
        'university',
        'ucb_unit',
        'company',
        'school',
        'ngo',
        'public',
        'other',
      ].includes(institutionKind)
        ? undefined
        : 'Selecciona un tipo de institución válido.',
    };
    institutionErrors.setFieldErrors(errors);
    action.clearError();
    if (hasErrors(errors)) return;
    const confirmed = await feedback.confirm({
      title: 'Agregar institución',
      message: `Se añadirá ${normalizeText(institutionName)} al catálogo institucional.`,
      confirmLabel: 'Agregar institución',
    });
    if (!confirmed) return;
    await action.run(
      (signal) =>
        createInstitution(
          {
            id: institutionRequestId,
            name: normalizeText(institutionName),
            kind: institutionKind,
          },
          signal,
        ),
      async (saved) => {
        setInstitutionId(saved.id);
        clearFieldError('institutionId');
        setNewInstitution(false);
        setInstitutionName('');
        setInstitutionRequestId(crypto.randomUUID());
        await catalog.refresh();
        feedback.success('Institución agregada correctamente.');
      },
      (failure) => {
        if (!(failure instanceof FormValidationError)) return false;
        institutionErrors.setFieldErrors(failure.fields);
        return true;
      },
    );
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (blocked || newInstitution) return;
    const data = new FormData(event.currentTarget);
    const venue = String(data.get('venue') ?? '');
    const code = String(data.get('code') ?? '');
    const errors = {
      title: getTextError(title, institutionalTextRules.title),
      description: getTextError(
        description,
        institutionalTextRules.description,
      ),
      venue:
        kind === 'activity'
          ? getTextError(venue, institutionalTextRules.venue)
          : undefined,
      code:
        kind !== 'activity'
          ? getTextError(code, institutionalTextRules.code)
          : undefined,
      institutionId: !institutionId
        ? kind === 'agreement'
          ? 'Selecciona una institución para el convenio.'
          : undefined
        : !catalog.data?.institutions.some((item) => item.id === institutionId)
          ? 'Selecciona una institución disponible.'
          : undefined,
      responsibleAccountId: !responsible
        ? 'Selecciona un responsable.'
        : !catalog.data?.people.some(
              (person) =>
                person.accountId === responsible &&
                person.roles.some((role) =>
                  ['director', 'psychologist'].includes(role),
                ),
            )
          ? 'Selecciona un responsable activo con perfil de Director o Psicólogo.'
          : undefined,
      memberAccountIds:
        members.length > 100
          ? 'El equipo no puede superar 100 integrantes.'
          : members.some(
                (id) =>
                  !catalog.data?.people.some(
                    (person) => person.accountId === id,
                  ),
              )
            ? 'Algún integrante ya no está disponible. Actualiza el equipo.'
            : undefined,
      projectId:
        kind === 'activity' &&
        projectId &&
        !catalog.data?.projects.some((item) => item.id === projectId)
          ? 'Selecciona un proyecto disponible.'
          : undefined,
      agreementId:
        kind === 'activity' &&
        agreementId &&
        (!selectedAgreement ||
          selectedAgreement.institutionId !== institutionId)
          ? 'Selecciona un convenio que corresponda a la institución.'
          : undefined,
      ...validateSchedule(start, end, kind, current?.status === 'completed'),
    };
    setFieldErrors(errors);
    action.clearError();
    if (hasErrors(errors)) return;
    const input: RecordDraft = {
      kind,
      type,
      title: normalizeText(title),
      description: normalizeText(description, true) || null,
      startsAt: serializedStart,
      endsAt: serializedEnd,
      institutionId: institutionId || null,
      responsibleAccountId: responsible,
      memberAccountIds: members,
      projectId: kind === 'activity' ? projectId || null : null,
      agreementId: kind === 'activity' ? agreementId || null : null,
      code: kind === 'activity' ? null : normalizeText(code) || null,
      venue: kind === 'activity' ? normalizeText(venue) || null : null,
    };
    const confirmed = await feedback.confirm({
      title: current ? 'Guardar cambios del registro' : 'Crear registro',
      message: current
        ? `Se actualizará “${normalizeText(title)}” en la gestión institucional.`
        : `Se creará “${normalizeText(title)}” en la gestión institucional.`,
      confirmLabel: current ? 'Guardar cambios' : 'Crear registro',
    });
    if (!confirmed) return;
    await action.run(
      (signal) =>
        current
          ? updateRecord(
              current,
              { ...input, version: current.version },
              signal,
            )
          : createRecord({ ...input, id: ids.record }, signal),
      async (saved) => {
        await onSaved(saved);
        feedback.success(current ? 'Registro actualizado correctamente.' : 'Registro creado correctamente.');
      },
      (failure) => {
        if (!(failure instanceof FormValidationError)) return false;
        setFieldErrors(recordFieldErrors(failure.fields));
        return true;
      },
    );
  }
  return (
    <dialog
      ref={dialog}
      className="institutional-dialog"
      aria-labelledby={heading}
      onCancel={(event) => {
        event.preventDefault();
        if (!action.busy) onClose();
      }}
    >
      <header>
        <div>
          <span className="eyebrow">GESTIÓN INSTITUCIONAL</span>
          <h2 id={heading}>{current ? 'Editar registro' : 'Crear registro'}</h2>
        </div>
        <button
          type="button"
          aria-label="Cerrar formulario"
          disabled={action.busy}
          onClick={onClose}
        >
          ×
        </button>
      </header>
      <form
        noValidate
        aria-label="Datos del registro institucional"
        onSubmit={(event) => {
          void submit(event);
        }}
      >
        {catalog.busy && <LoadingIndicator label="Cargando opciones" />}
        {catalog.error && (
          <p role="alert">
            {catalog.error}
            <button
              type="button"
              onClick={() => {
                void catalog.refresh();
              }}
            >
              Reintentar
            </button>
          </p>
        )}
        {action.error && (
          <p className="feedback" role="alert">
            {action.error}
          </p>
        )}
        <FormField
          label="¿Qué quieres registrar?"
          required
          error={fieldErrors.type}
        >
          {(props) => (
            <select
              {...props}
              value={type}
              disabled={blocked}
              onChange={(event) => changeType(event.target.value as RecordType)}
            >
              {Object.entries(typeLabels)
                .filter(
                  ([value]) =>
                    !current ||
                    kindForType(value as RecordType) === current.kind,
                )
                .map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
            </select>
          )}
        </FormField>
        <FormField label="Nombre" required error={fieldErrors.title}>
          {(props) => (
            <input
              {...props}
              value={title}
              onChange={(event) => {
                setTitle(event.target.value);
                clearFieldError('title');
              }}
              required
              minLength={3}
              maxLength={180}
              disabled={blocked}
            />
          )}
        </FormField>
        <FormField
          label={
            kind === 'agreement'
              ? 'Descripción del acuerdo'
              : 'Descripción u objetivo'
          }
          error={fieldErrors.description}
        >
          {(props) => (
            <textarea
              {...props}
              value={description}
              onChange={(event) => {
                setDescription(event.target.value);
                clearFieldError('description');
              }}
              maxLength={4000}
              rows={3}
              disabled={blocked}
            />
          )}
        </FormField>
        {kind === 'activity' ? (
          <div className="institutional-schedule-fields">
            <ScheduleFields
              label="Inicio"
              value={start}
              required
              disabled={blocked}
              dateError={fieldErrors.startDate}
              timeError={fieldErrors.startTime}
              onChange={(value) => {
                setStart(value);
                clearFieldError('startDate');
                clearFieldError('startTime');
                clearFieldError('endDate');
                clearFieldError('endTime');
              }}
            />
            <ScheduleFields
              label="Fin"
              value={end}
              disabled={blocked}
              minDate={start.date}
              dateError={fieldErrors.endDate}
              timeError={fieldErrors.endTime}
              onChange={(value) => {
                setEnd(value);
                clearFieldError('endDate');
                clearFieldError('endTime');
              }}
            />
          </div>
        ) : (
          <div className="institutional-form-grid">
            <FormField
              label="Inicio de vigencia"
              required={!!end.date}
              error={fieldErrors.startDate}
            >
              {(props) => (
                <input
                  {...props}
                  type="date"
                  value={start.date}
                  disabled={blocked}
                  required={!!end.date}
                  onChange={(event) => {
                    setStart({ ...start, date: event.target.value });
                    clearFieldError('startDate');
                    clearFieldError('endDate');
                  }}
                />
              )}
            </FormField>
            <FormField
              label="Fin de vigencia (opcional)"
              error={fieldErrors.endDate}
            >
              {(props) => (
                <input
                  {...props}
                  type="date"
                  value={end.date}
                  min={start.date || undefined}
                  disabled={blocked}
                  onChange={(event) => {
                    setEnd({ ...end, date: event.target.value });
                    clearFieldError('endDate');
                  }}
                />
              )}
            </FormField>
          </div>
        )}
        {kind === 'activity' && (
          <p className="institutional-help">
            Horario de Bolivia
            {duration ? ` · Duración programada: ${duration}` : ''}
            <br />
            Formato de 24 horas: por ejemplo, 09:00 o 15:00. Puedes escribir
            1500 para obtener 15:00.
          </p>
        )}
        {kind === 'activity' ? (
          <FormField key="venue" label="Lugar" error={fieldErrors.venue}>
            {(props) => (
              <input
                {...props}
                name="venue"
                defaultValue={current?.venue ?? ''}
                maxLength={160}
                disabled={blocked}
                onChange={() => clearFieldError('venue')}
              />
            )}
          </FormField>
        ) : (
          <FormField
            key="code"
            label="Código (opcional)"
            error={fieldErrors.code}
          >
            {(props) => (
              <input
                {...props}
                name="code"
                defaultValue={current?.code ?? ''}
                maxLength={60}
                disabled={blocked}
                onChange={() => clearFieldError('code')}
              />
            )}
          </FormField>
        )}
        <FormField
          label={`Institución${kind !== 'agreement' ? ' (opcional)' : ''}`}
          required={kind === 'agreement'}
          error={fieldErrors.institutionId}
        >
          {(props) => (
            <select
              {...props}
              value={institutionId}
              required={kind === 'agreement'}
              disabled={blocked || !!selectedAgreement}
              onChange={(event) => {
                setInstitutionId(event.target.value);
                clearFieldError('institutionId');
                clearFieldError('agreementId');
              }}
            >
              <option value="">
                {kind === 'agreement'
                  ? 'Seleccionar institución'
                  : 'Sin institución vinculada'}
              </option>
              {catalog.data?.institutions.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          )}
        </FormField>
        {!selectedAgreement && (
          <button
            type="button"
            className="institutional-text-button"
            disabled={blocked}
            onClick={() => {
              setNewInstitution((previous) => !previous);
              institutionErrors.setFieldErrors({});
            }}
          >
            {newInstitution
              ? 'Cancelar nueva institución'
              : '+ Añadir institución'}
          </button>
        )}
        {newInstitution && (
          <fieldset className="institutional-inline-form">
            <legend>Nueva institución</legend>
            <FormField
              label="Nombre de la institución"
              required
              error={institutionErrors.fieldErrors.name}
            >
              {(props) => (
                <input
                  {...props}
                  value={institutionName}
                  onChange={(event) => {
                    setInstitutionName(event.target.value);
                    institutionErrors.clearFieldError('name');
                  }}
                  required
                  minLength={3}
                  maxLength={200}
                  disabled={action.busy}
                />
              )}
            </FormField>
            <FormField
              label="Tipo de institución"
              required
              error={institutionErrors.fieldErrors.kind}
            >
              {(props) => (
                <select
                  {...props}
                  value={institutionKind}
                  onChange={(event) => {
                    setInstitutionKind(event.target.value);
                    institutionErrors.clearFieldError('kind');
                  }}
                  required
                  disabled={action.busy}
                >
                  {[
                    ['school', 'Colegio'],
                    ['university', 'Universidad'],
                    ['ucb_unit', 'Unidad UCB'],
                    ['company', 'Empresa'],
                    ['ngo', 'ONG'],
                    ['public', 'Institución pública'],
                    ['other', 'Otra'],
                  ].map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              )}
            </FormField>
            <button
              type="button"
              disabled={action.busy}
              onClick={() => {
                void addInstitution();
              }}
            >
              Guardar institución
            </button>
          </fieldset>
        )}
        <FormField
          label="Responsable"
          required
          error={fieldErrors.responsibleAccountId}
        >
          {(props) => (
            <select
              {...props}
              value={responsible}
              required
              disabled={blocked}
              onChange={(event) => {
                setResponsible(event.target.value);
                clearFieldError('responsibleAccountId');
              }}
            >
              <option value="">Seleccionar responsable</option>
              {catalog.data?.people
                .filter((person) =>
                  person.roles.some(
                    (role) => role === 'director' || role === 'psychologist',
                  ),
                )
                .map((person) => (
                  <option key={person.accountId} value={person.accountId}>
                    {person.name}
                  </option>
                ))}
            </select>
          )}
        </FormField>
        <InstitutionalTeamPicker
          people={people}
          responsibleAccountId={responsible}
          selected={members}
          disabled={blocked}
          error={fieldErrors.memberAccountIds}
          onChange={(value) => {
            setMembers(value);
            clearFieldError('memberAccountIds');
          }}
        />

        {kind === 'activity' && (
          <details
            className="institutional-links"
            open={linksOpen}
            onToggle={(event) => setLinksOpen(event.currentTarget.open)}
          >
            <summary>Vincular con un proyecto o convenio (opcional)</summary>
            <FormField label="Proyecto" error={fieldErrors.projectId}>
              {(props) => (
                <select
                  {...props}
                  value={projectId}
                  disabled={blocked}
                  onChange={(event) => {
                    setProjectId(event.target.value);
                    clearFieldError('projectId');
                  }}
                >
                  <option value="">Sin proyecto</option>
                  {catalog.data?.projects.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.title}
                    </option>
                  ))}
                </select>
              )}
            </FormField>
            <FormField label="Convenio" error={fieldErrors.agreementId}>
              {(props) => (
                <select
                  {...props}
                  value={agreementId}
                  disabled={blocked}
                  onChange={(event) => {
                    setAgreementId(event.target.value);
                    clearFieldError('agreementId');
                    clearFieldError('institutionId');
                    const agreement = catalog.data?.agreements.find(
                      (item) => item.id === event.target.value,
                    );
                    if (agreement?.institutionId)
                      setInstitutionId(agreement.institutionId);
                  }}
                >
                  <option value="">Sin convenio</option>
                  {catalog.data?.agreements.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.title}
                    </option>
                  ))}
                </select>
              )}
            </FormField>
          </details>
        )}
        <footer>
          <button type="button" disabled={action.busy} onClick={onClose}>
            Cancelar
          </button>
          <button
            type="submit"
            className="primary-button"
            disabled={blocked || newInstitution}
          >
            {action.busy
              ? 'Guardando…'
              : current
                ? 'Guardar cambios'
                : 'Crear registro'}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
