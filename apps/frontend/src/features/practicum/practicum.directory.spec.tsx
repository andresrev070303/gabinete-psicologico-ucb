// @vitest-environment happy-dom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PracticumManagementPanel } from './PracticumManagementPanel';
import * as api from './practicum.api';

vi.mock('./practicum.api');
const director = {
  accountId: 'director',
  givenNames: 'Ana',
  familyNames: 'Pérez',
  email: 'ana@example.test',
  roles: ['director'],
  permissions: ['practicum.manage'],
};
const person = {
  studentAccountId: 'student',
  placementId: null,
  studentName: 'Beatriz López',
  studentEmail: 'beatriz@example.test',
  status: 'active' as const,
  totalSeconds: 0,
  entryCount: 0,
  hasRunningTimer: false,
};
beforeEach(() => vi.resetAllMocks());
afterEach(cleanup);

it('searches the full practitioner directory while typing and preserves the query across pages and refreshes', async () => {
  vi.mocked(api.listPractitioners).mockResolvedValue({
    items: [person],
    nextCursor: 'next',
  });
  render(<PracticumManagementPanel identity={director} />);
  await screen.findByText(person.studentName);
  expect(
    screen
      .getByRole('form', { name: 'Buscar practicantes' })
      .closest('.surface-panel'),
  ).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Más practicantes' }));
  await waitFor(() =>
    expect(api.listPractitioners).toHaveBeenLastCalledWith(
      'next',
      expect.any(AbortSignal),
      '',
    ),
  );
  fireEvent.change(screen.getByRole('searchbox'), {
    target: { value: ' Beatriz ' },
  });
  await waitFor(() =>
    expect(api.listPractitioners).toHaveBeenLastCalledWith(
      null,
      expect.any(AbortSignal),
      'Beatriz',
    ),
  );
  await waitFor(() =>
    expect(
      screen.getByRole<HTMLButtonElement>('button', {
        name: 'Más practicantes',
      }).disabled,
    ).toBe(false),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Más practicantes' }));
  await waitFor(() =>
    expect(api.listPractitioners).toHaveBeenLastCalledWith(
      'next',
      expect.any(AbortSignal),
      'Beatriz',
    ),
  );
  await waitFor(() =>
    expect(
      screen.getByRole<HTMLButtonElement>('button', {
        name: 'Actualizar practicantes',
      }).disabled,
    ).toBe(false),
  );
  fireEvent.click(
    screen.getByRole('button', { name: 'Actualizar practicantes' }),
  );
  await waitFor(() => expect(api.listPractitioners).toHaveBeenCalledTimes(5));
  expect(api.listPractitioners).toHaveBeenLastCalledWith(
    'next',
    expect.any(AbortSignal),
    'Beatriz',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Limpiar' }));
  await waitFor(() =>
    expect(api.listPractitioners).toHaveBeenLastCalledWith(
      null,
      expect.any(AbortSignal),
      '',
    ),
  );
});

it('uses the scoped placements endpoint for supervisors with the same live search', async () => {
  vi.mocked(api.listPlacements).mockResolvedValue({
    items: [{ ...person, id: 'placement', version: 1 }],
    nextCursor: null,
  });
  render(
    <PracticumManagementPanel
      identity={{
        ...director,
        roles: ['psychologist'],
        permissions: ['practicum.read_supervised'],
      }}
    />,
  );
  await screen.findByText(person.studentName);
  fireEvent.change(screen.getByRole('searchbox'), {
    target: { value: 'beatriz@example.test' },
  });
  await waitFor(() =>
    expect(api.listPlacements).toHaveBeenLastCalledWith(
      null,
      expect.any(AbortSignal),
      'beatriz@example.test',
    ),
  );
  expect(api.listPractitioners).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: 'Crear actividad' })).toBeNull();
});
