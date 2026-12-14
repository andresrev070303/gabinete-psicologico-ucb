// @vitest-environment happy-dom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CasesPanel } from './CasesPanel';
import * as api from './cases.api';

vi.mock('./cases.api', () => ({
  getCaseIntakeOptions: vi.fn(),
  getCases: vi.fn(),
  searchPeople: vi.fn(),
  createCase: vi.fn(),
  getCaseWorkflow: vi.fn(),
}));

const directorIdentity = {
  accountId: 'dir-1',
  givenNames: 'Carla',
  familyNames: 'Espada',
  email: 'director@ucb.edu.bo',
  roles: ['director'],
  permissions: ['cases.intake.manage'],
};

const optionsFixture = {
  affiliationKinds: [{ code: 'student', label: 'Estudiante' }],
  sexValues: [{ code: 'female', label: 'Mujer' }],
  sourceChannels: [{ code: 'in_person', label: 'Presencial' }],
  origins: [{ id: 'origin-1', code: 'student_wellbeing', label: 'Bienestar Estudiantil' }],
  occupations: [{ id: 'occ-1', code: 'student', label: 'Estudiante' }],
  programs: [{ id: 'prog-1', name: 'Psicología', institutionId: 'inst-1' }],
  professionals: [{ id: 'prof-1', name: 'Lic. Ana Pérez' }],
};

const sampleCase = {
  id: 'case-1',
  caseNumber: 'CAS-2026-000001',
  state: 'assigned',
  stateLabel: 'Asignado',
  openedAt: '2026-12-10T14:00:00Z',
  personName: 'Lucía Mendoza',
  identityDocNumber: '7654321',
  responsibleName: 'Lic. Ana Pérez',
  createdByName: 'Carla Espada',
};

const workflowFixture = {
  id: 'case-1',
  caseNumber: 'CAS-2026-000001',
  state: 'assigned',
  stateLabel: 'Asignado',
  openedAt: '2026-12-10T14:00:00Z',
  responsibleName: 'Lic. Ana Pérez',
  createdByName: 'Carla Espada',
  person: {
    id: 'person-1',
    givenNames: 'Lucía',
    familyNames: 'Mendoza',
    identityDocNumber: '7654321',
    birthDate: '2002-04-12',
    sexRecorded: 'female',
    contactEmail: 'lucia@ucb.edu.bo',
    contactPhone: '70012345',
    affiliationKind: 'student',
    academicProgramName: 'Psicología',
    occupationLabel: 'Estudiante',
    occupationOther: null,
  },
  stateHistory: [
    {
      id: 'ev-1',
      changedAt: '2026-12-10T14:00:00Z',
      fromState: null,
      toState: 'assigned',
      toStateLabel: 'Asignado',
      reason: 'Asignación inicial',
    },
  ],
  linkedRequest: false,
};

beforeEach(() => {
  vi.mocked(api.getCaseIntakeOptions).mockResolvedValue(optionsFixture);
  vi.mocked(api.getCases).mockResolvedValue([sampleCase]);
  vi.mocked(api.searchPeople).mockResolvedValue([]);
  vi.mocked(api.getCaseWorkflow).mockResolvedValue(workflowFixture);
  vi.mocked(api.createCase).mockResolvedValue(workflowFixture);
  vi.spyOn(HTMLDialogElement.prototype, 'showModal').mockImplementation(function (
    this: HTMLDialogElement,
  ) {
    this.open = true;
  });
  vi.spyOn(HTMLDialogElement.prototype, 'close').mockImplementation(function (
    this: HTMLDialogElement,
  ) {
    this.open = false;
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

it('lists cases, filters by name/CI/number, and opens the workflow, person, and files tabs', async () => {
  render(<CasesPanel identity={directorIdentity} showCreator />);

  expect(await screen.findByText('Lucía Mendoza')).toBeDefined();
  expect(screen.getByText('Registrado por')).toBeDefined();

  const searchInput = screen.getByPlaceholderText('Nombre, CI o número de caso');
  fireEvent.change(searchInput, { target: { value: '9999999' } });
  fireEvent.submit(searchInput.closest('form')!);
  expect(await screen.findByText('No hay casos que coincidan')).toBeDefined();

  fireEvent.click(screen.getByRole('button', { name: 'Limpiar' }));
  expect(await screen.findByText('Lucía Mendoza')).toBeDefined();

  fireEvent.click(screen.getByRole('button', { name: 'Ver caso' }));
  expect(await screen.findByText('Workflow del caso')).toBeDefined();

  fireEvent.click(screen.getByRole('tab', { name: 'Ficha de la persona' }));
  expect(screen.getByText('7654321')).toBeDefined();

  fireEvent.click(screen.getByRole('tab', { name: /Archivos/u }));
  expect(screen.getByText(/todavía no recibe ni almacena documentos/u)).toBeDefined();
});

it('preserves selected responsibleAccountId when switching from link to creating an independent case', async () => {
  vi.mocked(api.searchPeople).mockResolvedValue([
    {
      id: 'person-1',
      givenNames: 'Lucía',
      familyNames: 'Mendoza',
      identityDocNumber: '7654321',
      birthDate: '2002-04-12',
      sexRecorded: 'female',
      contactEmail: null,
      contactPhone: null,
      affiliationKind: 'student',
      academicProgramId: 'prog-1',
      occupationId: 'occ-1',
      occupationOther: null,
      academicProgramName: 'Psicología',
      occupationCode: 'student',
      occupationLabel: 'Estudiante',
      openCases: [
        {
          id: 'open-case-1',
          code: 'CAS-2026-000001',
          state: 'assigned',
          stateLabel: 'Asignado',
          responsibleName: 'Lic. Ana Pérez',
        },
      ],
    },
  ]);

  render(<CasesPanel identity={directorIdentity} showCreator />);
  await screen.findByText('Lucía Mendoza');

  fireEvent.click(screen.getByRole('button', { name: '+ Registrar caso' }));
  const dialog = await screen.findByRole('dialog');

  const personSearch = within(dialog).getByLabelText(
    /Buscar una persona existente por nombre o CI/u,
  );
  fireEvent.change(personSearch, { target: { value: '7654' } });

  const resultButton = await within(dialog).findByRole('button', {
    name: /Lucía Mendoza/u,
  });
  fireEvent.click(resultButton);

  // Switch from linking to opening an independent case.
  fireEvent.click(
    within(dialog).getByLabelText(/Crear un caso independiente/u),
  );

  fireEvent.change(within(dialog).getByLabelText(/Origen de la solicitud/u), {
    target: { value: 'origin-1' },
  });
  fireEvent.change(within(dialog).getByLabelText(/Canal de recepción/u), {
    target: { value: 'in_person' },
  });
  fireEvent.change(within(dialog).getByLabelText(/Motivo de consulta/u), {
    target: { value: 'Nueva consulta independiente.' },
  });
  fireEvent.change(within(dialog).getByLabelText(/Psicólogo responsable/u), {
    target: { value: 'prof-1' },
  });

  fireEvent.click(within(dialog).getByRole('button', { name: 'Crear caso' }));

  await waitFor(() => expect(api.createCase).toHaveBeenCalledTimes(1));
  expect(vi.mocked(api.createCase).mock.calls[0]?.[0]).toMatchObject({
    existingCaseId: null,
    confirmNewCase: true,
    responsibleAccountId: 'prof-1',
  });
});
