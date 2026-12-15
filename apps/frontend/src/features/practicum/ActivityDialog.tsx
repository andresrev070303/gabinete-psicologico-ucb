import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import {
  createPlacement,
  createTask,
  editEntry,
  getCatalog,
  listTasks,
  startTimer,
} from './practicum.api';
import {
  usePracticumMutation,
  usePracticumResource,
} from './usePracticumResource';
import { ActivityCombobox } from './ActivityCombobox';
import { useActionFeedback } from '../../components/ActionFeedback';
import { LoadingIndicator } from '../../components/LoadingIndicator';
import type { Placement, PracticeTask, TimeEntry } from './practicum.types';
import { FormField } from '../../components/FormField';
import { useFieldErrors } from '../../lib/useFieldErrors';
import {
  FormValidationError,
  getTextError,
  hasErrors,
  normalizeText,
} from '../../lib/form-validation';
import { practiceTextRules } from './practicum.validation';

const normalized = (value: string) =>
  normalizeText(value).toLocaleLowerCase('es');

async function loadActivities(placementId: string, signal: AbortSignal) {
  const tasks: PracticeTask[] = [];
  const seen = new Set<string>();
  let cursor: string | null = null;
  do {
    const page = await listTasks(placementId, cursor, signal);
    tasks.push(...page.items.filter((task) => task.status === 'active'));
    cursor = page.nextCursor;
    if (cursor && seen.has(cursor))
      throw new Error('No pudimos cargar las actividades. Intenta nuevamente.');
    if (cursor) seen.add(cursor);
  } while (cursor);
  return tasks;
}

export function ActivityDialog({
  mode,
  placement,
  initialTask,
  entry,
  timerRunning = false,
  onSaved,
  onClose,
}: {
  mode: 'own' | 'assign' | 'edit';
  entry?: TimeEntry;
  placement?: Placement;
  initialTask?: PracticeTask;
  timerRunning?: boolean;
  onSaved: () => Promise<void>;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const headingId = useId();
  const [recipientId, setRecipientId] = useState(
    placement?.studentAccountId ?? '',
  );
  const [project, setProject] = useState(
    entry?.projectLabel ?? initialTask?.projectLabel ?? '',
  );
  const [activity, setActivity] = useState(
    entry?.taskTitle ?? initialTask?.title ?? '',
  );
  const [description, setDescription] = useState(
    entry?.description ?? initialTask?.description ?? '',
  );
  const [ids] = useState(() => ({
    task: crypto.randomUUID(),
    entry: crypto.randomUUID(),
  }));
  const action = usePracticumMutation();
  const feedback = useActionFeedback();
  const { fieldErrors, setFieldErrors, clearFieldError } =
    useFieldErrors<string>();
  const lockedRecipient = mode === 'assign' && !!placement;
  const loadRecipients = useCallback(
    (signal: AbortSignal) => getCatalog(signal),
    [],
  );
  const recipients = usePracticumResource(
    loadRecipients,
    mode === 'assign' && !placement,
  );
  const load = useCallback(
    async (signal: AbortSignal) => {
      const target =
        placement?.studentAccountId === recipientId
          ? placement
          : mode === 'assign'
            ? await createPlacement(
                { studentAccountId: recipientId },
                signal,
              ).then((created) => {
                if (!signal.aborted) feedback.success('Espacio de práctica preparado.');
                return created;
              }).catch((failure: unknown) => {
                if (!signal.aborted && failure instanceof FormValidationError)
                  setFieldErrors(failure.fields);
                throw failure;
              })
            : null;
      if (!target)
        throw new Error(
          'No pudimos preparar tus actividades. Actualiza la página.',
        );
      return {
        placement: target,
        tasks: await loadActivities(target.id, signal),
      };
    },
    [placement, recipientId, mode, setFieldErrors, feedback],
  );
  const options = usePracticumResource(load, !!recipientId);
  const ready =
    options.data?.placement.studentAccountId === recipientId
      ? options.data
      : null;
  const tasks = ready?.tasks ?? [];
  const matches = (task: PracticeTask) =>
    normalized(task.projectLabel) === normalized(project) &&
    normalized(task.title) === normalized(activity);
  const selected =
    tasks.find((task) => task.assignedByDirector && matches(task)) ??
    tasks.find(matches);
  const projects = [...new Set(tasks.map((task) => task.projectLabel))].sort(
    (a, b) => a.localeCompare(b, 'es'),
  );
  const activities = tasks.filter(
    (task) => normalized(task.projectLabel) === normalized(project),
  );
  const activityNames = [...new Set(activities.map((task) => task.title))].sort(
    (a, b) => a.localeCompare(b, 'es'),
  );
  const blocked = action.busy || options.busy || !ready;

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => {
      if (element?.open) element.close();
    };
  }, []);

  function chooseActivity(value: string) {
    clearFieldError('title');
    clearFieldError('description');
    setActivity(value);
    const match = tasks.find(
      (task) =>
        normalized(task.projectLabel) === normalized(project) &&
        normalized(task.title) === normalized(value),
    );
    if (match) setDescription(match.description ?? '');
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      action.busy ||
      options.busy ||
      recipients.busy ||
      (mode === 'own' && timerRunning)
    )
      return;
    const errors = recipientId
      ? {
          title: getTextError(activity, practiceTextRules.title),
          projectLabel: getTextError(project, practiceTextRules.projectLabel),
          description: getTextError(description, practiceTextRules.description),
        }
      : { studentAccountId: 'Selecciona un practicante.' };
    setFieldErrors(errors);
    action.clearError();
    if (hasErrors(errors) || !ready) return;
    const confirmation = mode === 'edit'
      ? { title: 'Guardar cambios de actividad', message: `Se actualizará “${normalizeText(activity)}” en el registro.`, confirmLabel: 'Guardar cambios' }
      : mode === 'assign'
        ? { title: 'Asignar actividad', message: `Se asignará “${normalizeText(activity)}” al espacio de práctica seleccionado.`, confirmLabel: 'Asignar actividad' }
        : { title: 'Crear actividad e iniciar cronómetro', message: `Se guardará “${normalizeText(activity)}” y comenzará el registro de tiempo.`, confirmLabel: 'Crear e iniciar' };
    const confirmed = await feedback.confirm(confirmation);
    if (!confirmed) return;
    await action.run(
      async (signal) => {
        if (mode === 'edit' && entry) {
          await editEntry(
            entry.id,
            {
              title: normalizeText(activity),
              projectLabel: normalizeText(project),
              description: normalizeText(description, true) || null,
              version: entry.version,
            },
            signal,
          );
        } else if (mode === 'own' && selected) {
          await startTimer(
            ready.placement.id,
            {
              id: ids.entry,
              taskId: selected.id,
              description: normalizeText(description, true) || null,
            },
            signal,
          );
        } else {
          await createTask(
            ready.placement.id,
            {
              id: ids.task,
              title: normalizeText(activity),
              projectLabel: normalizeText(project),
              activityKind: 'other',
              description: normalizeText(description, true) || null,
              startTimer: mode === 'own',
              entryId: mode === 'own' ? ids.entry : null,
            },
            signal,
          );
        }
      },
      async () => {
        await onSaved();
        feedback.success(mode === 'edit' ? 'Actividad actualizada correctamente.' : mode === 'assign' ? 'Actividad asignada correctamente.' : 'Actividad creada y cronómetro iniciado.');
      },
      (failure) => {
        if (!(failure instanceof FormValidationError)) return false;
        setFieldErrors(failure.fields);
        return true;
      },
    );
  }
  return (
    <dialog
      ref={dialog}
      className="practice-dialog"
      aria-labelledby={headingId}
      onCancel={(event) => {
        event.preventDefault();
        if (!action.busy) onClose();
      }}
    >
      <header className="practice-dialog-header">
        <h2 id={headingId}>
          {mode === 'edit'
            ? 'Editar registro'
            : mode === 'assign'
              ? 'Asignar actividad'
              : 'Crear actividad'}
        </h2>
        <button
          type="button"
          aria-label="Cerrar actividad"
          disabled={action.busy}
          onClick={onClose}
        >
          ×
        </button>
      </header>
      <form
        noValidate
        className="practice-dialog-form"
        aria-label="Datos de la actividad"
        onSubmit={(event) => {
          void submit(event);
        }}
      >
        {action.error && <p role="alert">{action.error}</p>}
        {mode === 'assign' && (
          <FormField
            label="Practicante"
            required
            error={fieldErrors.studentAccountId}
          >
            {(props) => (
              <select
                {...props}
                required
                value={recipientId}
                disabled={lockedRecipient || action.busy || recipients.busy}
                onChange={(event) => {
                  if (lockedRecipient) return;
                  const nextRecipientId = event.target.value;
                  const acceptRecipient = () => {
                    setRecipientId(nextRecipientId);
                    setProject('');
                    setActivity('');
                    setDescription('');
                    setFieldErrors({});
                  };
                  if (nextRecipientId && nextRecipientId !== placement?.studentAccountId) {
                    const recipient = recipients.data?.students.find((student) => student.id === nextRecipientId);
                    void feedback.confirm({
                      title: 'Preparar espacio de práctica',
                      message: `Se habilitará un espacio de práctica para ${recipient?.name ?? 'la persona seleccionada'} antes de asignar la actividad.`,
                      confirmLabel: 'Continuar',
                    }).then((confirmed) => { if (confirmed) acceptRecipient(); });
                    return;
                  }
                  acceptRecipient();
                }}
              >
                {lockedRecipient ? (
                  <option value={placement.studentAccountId}>
                    {placement.studentName} · {placement.studentEmail}
                  </option>
                ) : (
                  <>
                    <option value="">Seleccionar practicante</option>
                    {recipients.data?.students.map((student) => (
                      <option key={student.id} value={student.id}>
                        {student.name} · {student.email}
                      </option>
                    ))}
                  </>
                )}
              </select>
            )}
          </FormField>
        )}
        {recipients.error && (
          <p role="alert">
            {recipients.error}
            <button
              type="button"
              onClick={() => {
                void recipients.refresh();
              }}
            >
              Reintentar practicantes
            </button>
          </p>
        )}
        {options.busy && <LoadingIndicator label="Cargando proyectos y actividades" />}
        {options.error && !fieldErrors.studentAccountId && (
          <p role="alert">
            {options.error}
            <button
              type="button"
              onClick={() => {
                void options.refresh();
              }}
            >
              Reintentar actividades
            </button>
          </p>
        )}
        <ActivityCombobox
          label="Proyecto"
          error={fieldErrors.projectLabel}
          value={project}
          options={projects.map((value) => ({ value }))}
          disabled={blocked}
          placeholder="Selecciona o escribe un proyecto"
          onChange={(value) => {
            setProject(value);
            setActivity('');
            setDescription('');
            clearFieldError('projectLabel');
            clearFieldError('title');
            clearFieldError('description');
          }}
        />
        <ActivityCombobox
          label="Actividad"
          error={fieldErrors.title}
          value={activity}
          minLength={3}
          options={activityNames.map((value) => ({
            value,
            detail: activities.some(
              (task) => task.title === value && task.assignedByDirector,
            )
              ? 'Asignada por el Director'
              : undefined,
          }))}
          disabled={blocked}
          placeholder="Selecciona o escribe una actividad"
          onChange={chooseActivity}
        />
        {mode === 'own' && selected?.assignedByDirector && (
          <p className="practice-assigned-label">
            Actividad asignada por el Director
          </p>
        )}
        <FormField label="Descripción" error={fieldErrors.description}>
          {(props) => (
            <textarea
              {...props}
              name="description"
              value={description}
              maxLength={2000}
              rows={4}
              disabled={blocked}
              onChange={(event) => {
                setDescription(event.target.value);
                clearFieldError('description');
              }}
            />
          )}
        </FormField>
        <p className="practice-help">
          Puedes elegir una opción existente o escribir una nueva. Describe el
          trabajo sin incluir información clínica identificable.
        </p>
        {mode === 'own' && timerRunning && (
          <p role="status">
            Detén el cronómetro actual antes de iniciar otra actividad.
          </p>
        )}
        <footer className="practice-dialog-footer">
          <button type="button" disabled={action.busy} onClick={onClose}>
            Cancelar
          </button>
          <button
            type="submit"
            className="primary-button"
            disabled={
              action.busy ||
              options.busy ||
              recipients.busy ||
              (mode === 'own' && timerRunning) ||
              (mode !== 'edit' &&
                !!ready &&
                ready.placement.status !== 'active')
            }
          >
            {action.busy
              ? 'Guardando…'
              : mode === 'edit'
                ? 'Guardar cambios'
                : mode === 'assign'
                  ? 'Asignar actividad'
                  : 'Guardar e iniciar'}
          </button>
        </footer>
        {mode !== 'edit' && ready?.placement.status === 'completed' && (
          <p role="status">
            Esta práctica está finalizada. Conserva sus horas; el Director puede
            reabrirla para registrar trabajo nuevo.
          </p>
        )}
      </form>
    </dialog>
  );
}
