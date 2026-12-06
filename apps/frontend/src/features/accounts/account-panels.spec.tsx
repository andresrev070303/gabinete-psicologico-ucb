// @vitest-environment happy-dom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ActivationPanel } from './ActivationPanel';
import { AccountsPanel } from './AccountsPanel';
import {
  PASSWORD_COMPOSITION_ERROR,
  PASSWORD_MINIMUM_ERROR,
} from '../../lib/identity-validation';

const account = {
  accountId: 'candidate',
  givenNames: 'Test',
  familyNames: 'Candidate',
  email: 'candidate@example.test',
  status: 'active',
  roles: [],
  canAssignDirector: true,
};
const page = { items: [account], page: 1, pageSize: 20, total: 1 };
const administrator = {
  accountId: 'admin',
  givenNames: 'Test',
  familyNames: 'Admin',
  email: 'admin@example.test',
  roles: ['administrator'],
  permissions: [
    'accounts.read',
    'accounts.invite_director_candidate',
    'director.assign',
  ],
};
describe('Account management panels', () => {
  const fetchMock = vi.fn<typeof fetch>();
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    vi.stubEnv('VITE_API_URL', '/api');
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
  function fillPasswords(confirmation = 'A long testing passphrase.1') {
    fireEvent.change(screen.getByLabelText('Nueva contraseña'), {
      target: { value: 'A long testing passphrase.1' },
    });
    fireEvent.change(screen.getByLabelText('Repetir contraseña'), {
      target: { value: confirmation },
    });
    fireEvent.submit(
      screen.getByRole('form', { name: 'Activación de cuenta' }),
    );
  }
  it('activates an account without signing it in automatically', async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    const complete = vi.fn();
    render(<ActivationPanel token="private-token" onComplete={complete} />);
    fillPasswords();
    expect((await screen.findByRole('status')).textContent).toContain(
      'Tu contraseña quedó establecida',
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fireEvent.click(
      screen.getByRole('button', { name: 'Ir al inicio de sesión' }),
    );
    expect(complete).toHaveBeenCalledOnce();
  });

  it('requires every password character type and shows minimum-length guidance below the field', () => {
    render(<ActivationPanel token="private-token" onComplete={vi.fn()} />);
    const form = screen.getByRole<HTMLFormElement>('form', {
      name: 'Activación de cuenta',
    });
    expect(form.noValidate).toBe(true);
    expect(form.textContent).not.toContain('128');
    fireEvent.change(screen.getByLabelText('Nueva contraseña'), {
      target: { value: 'abcdefgh12' },
    });
    fireEvent.change(screen.getByLabelText('Repetir contraseña'), {
      target: { value: 'abcdefgh12' },
    });
    fireEvent.submit(form);
    expect(screen.getByRole('alert').textContent).toBe(
      PASSWORD_COMPOSITION_ERROR,
    );
    expect(
      screen
        .getByLabelText('Nueva contraseña')
        .getAttribute('aria-describedby'),
    ).toBe('activation-password-error');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('submits a minimum-length password unchanged and maps server errors back to it', async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json(
        {
          code: 'validation_failed',
          fieldErrors: { password: 'password_composition' },
          message: 'private detail',
        },
        { status: 400 },
      ),
    );
    render(<ActivationPanel token="private-token" onComplete={vi.fn()} />);
    const password = 'Abcdefg1!x';
    for (const name of ['Nueva contraseña', 'Repetir contraseña'])
      fireEvent.change(screen.getByLabelText(name), {
        target: { value: password },
      });
    fireEvent.submit(
      screen.getByRole('form', { name: 'Activación de cuenta' }),
    );
    expect((await screen.findByRole('alert')).textContent).toBe(
      PASSWORD_COMPOSITION_ERROR,
    );
    expect(JSON.parse(fetchMock.mock.calls[0]![1]!.body as string)).toEqual({
      token: 'private-token',
      password,
    });
  });

  it('normalizes invitation email and associates a duplicate with its field', async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json({ items: [], page: 1, pageSize: 20, total: 0 }),
    );
    fetchMock.mockResolvedValueOnce(
      Response.json({ code: 'email_conflict' }, { status: 409 }),
    );
    render(<AccountsPanel identity={administrator} />);
    await screen.findByText('No hay cuentas disponibles para tu perfil.');
    fireEvent.change(screen.getByLabelText('Nombres'), {
      target: { value: 'Test' },
    });
    fireEvent.change(screen.getByLabelText('Apellidos'), {
      target: { value: 'Candidate' },
    });
    fireEvent.change(screen.getByLabelText('Correo electrónico'), {
      target: { value: ' Candidate@EXAMPLE.TEST ' },
    });
    fireEvent.submit(
      screen.getByRole('form', { name: 'Invitar candidato a Director' }),
    );
    expect((await screen.findByRole('alert')).textContent).toContain(
      'Ya existe una cuenta',
    );
    expect(JSON.parse(fetchMock.mock.calls[1]![1]!.body as string).email).toBe(
      'candidate@example.test',
    );
    expect(
      screen
        .getByLabelText('Correo electrónico')
        .getAttribute('aria-describedby'),
    ).toBe('invite-email-error');
    const email = screen.getByLabelText('Correo electrónico');
    const field = email.closest('.form-field');
    const error = screen.getByRole('alert');
    expect(field?.contains(error)).toBe(true);
    expect(
      email.compareDocumentPosition(error) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).not.toBe(0);
    expect(field?.contains(screen.getByLabelText('Apellidos'))).toBe(false);
  });
  it('identifies empty required invitation fields and marks their labels', async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json({ items: [], page: 1, pageSize: 20, total: 0 }),
    );
    render(<AccountsPanel identity={administrator} />);
    await screen.findByText('No hay cuentas disponibles para tu perfil.');
    fireEvent.submit(
      screen.getByRole('form', { name: 'Invitar candidato a Director' }),
    );
    for (const [label, message] of [
      ['Nombres', 'Los nombres son obligatorios.'],
      ['Apellidos', 'Los apellidos son obligatorios.'],
      ['Correo electrónico', 'El correo electrónico es obligatorio.'],
    ]) {
      const input = screen.getByLabelText<HTMLInputElement>(label);
      expect(input.required).toBe(true);
      expect(
        input.labels?.[0]
          ?.querySelector('.required-mark')
          ?.getAttribute('aria-hidden'),
      ).toBe('true');
      expect(
        document.getElementById(input.getAttribute('aria-describedby')!)
          ?.textContent,
      ).toBe(message);
    }
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it('rejects digits in names and submits normalized names without changing case', async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json({ items: [], page: 1, pageSize: 20, total: 0 }),
    );
    fetchMock.mockResolvedValueOnce(
      Response.json({ code: 'email_conflict' }, { status: 409 }),
    );
    render(<AccountsPanel identity={administrator} />);
    await screen.findByText('No hay cuentas disponibles para tu perfil.');
    fireEvent.change(screen.getByLabelText('Nombres'), {
      target: { value: 'Ana2' },
    });
    fireEvent.change(screen.getByLabelText('Apellidos'), {
      target: { value: ' de  la Cruz ' },
    });
    fireEvent.change(screen.getByLabelText('Correo electrónico'), {
      target: { value: 'candidate@example.test' },
    });
    const form = screen.getByRole('form', {
      name: 'Invitar candidato a Director',
    });
    fireEvent.submit(form);
    expect(screen.getByRole('alert').textContent).toContain('solo letras');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fireEvent.change(screen.getByLabelText('Nombres'), {
      target: { value: ' Mari\u0301a   José ' },
    });
    fireEvent.submit(form);
    await screen.findByText(
      'Ya existe una cuenta con este correo electrónico.',
    );
    expect(
      JSON.parse(fetchMock.mock.calls[1]![1]!.body as string),
    ).toMatchObject({ givenNames: 'María José', familyNames: 'de la Cruz' });
  });

  it('shows the minimum length error first and the composition error once length is sufficient', () => {
    render(<ActivationPanel token="private-token" onComplete={vi.fn()} />);
    const form = screen.getByRole('form', { name: 'Activación de cuenta' });
    for (const [password, message] of [
      ['short', PASSWORD_MINIMUM_ERROR],
      ['abcdefghij', PASSWORD_COMPOSITION_ERROR],
    ]) {
      for (const name of ['Nueva contraseña', 'Repetir contraseña'])
        fireEvent.change(screen.getByLabelText(name), {
          target: { value: password },
        });
      fireEvent.submit(form);
      expect(screen.getByRole('alert').textContent).toBe(message);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('rejects mismatched passwords locally and reports an unusable link', async () => {
    render(<ActivationPanel token="private-token" onComplete={() => {}} />);
    fillPasswords('different');
    expect(screen.getByRole('alert').textContent).toBe(
      'Las contraseñas deben coincidir.',
    );
    expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockResolvedValueOnce(
      Response.json({ code: 'invalid_activation' }, { status: 400 }),
    );
    fillPasswords();
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toContain(
        'ya fue utilizado',
      ),
    );
    expect(
      (screen.getByLabelText('Nueva contraseña') as HTMLInputElement).value,
    ).toBe('');
  });
  it('creates a private invitation and lets the administrator dismiss its secret', async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json({ items: [], page: 1, pageSize: 20, total: 0 }),
    );
    fetchMock.mockResolvedValueOnce(
      Response.json({
        account: { ...account, status: 'invited' },
        activationToken: 'A'.repeat(43),
        expiresAt: '2026-11-27T10:00:00Z',
      }),
    );
    fetchMock.mockResolvedValueOnce(Response.json(page));
    render(<AccountsPanel identity={administrator} />);
    await screen.findByText('No hay cuentas disponibles para tu perfil.');
    fireEvent.change(screen.getByLabelText('Nombres'), {
      target: { value: 'Test' },
    });
    fireEvent.change(screen.getByLabelText('Apellidos'), {
      target: { value: 'Candidate' },
    });
    fireEvent.change(screen.getByLabelText('Correo electrónico'), {
      target: { value: account.email },
    });
    fireEvent.submit(
      screen.getByRole('form', { name: 'Invitar candidato a Director' }),
    );
    const link = await screen.findByLabelText('Enlace de activación');
    expect((link as HTMLInputElement).value).toContain('/#activate=');
    fireEvent.click(screen.getByRole('button', { name: 'Ocultar enlace' }));
    expect(screen.queryByLabelText('Enlace de activación')).toBeNull();
  });
  it('requires confirmation before replacing the director and refreshes the list', async () => {
    fetchMock.mockResolvedValueOnce(Response.json(page));
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    fetchMock.mockResolvedValueOnce(
      Response.json({
        ...page,
        items: [{ ...account, roles: ['director'], canAssignDirector: false }],
      }),
    );
    render(<AccountsPanel identity={administrator} />);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Designar Director' }),
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Confirmar designación del Director',
      }),
    );
    await screen.findByText('Director');
    expect(
      screen.queryByRole('button', { name: 'Designar Director' }),
    ).toBeNull();
  });
  it('does not expose administrative controls to the director', async () => {
    fetchMock.mockResolvedValueOnce(Response.json(page));
    render(
      <AccountsPanel
        identity={{
          ...administrator,
          roles: ['director'],
          permissions: ['accounts.read'],
        }}
      />,
    );
    await screen.findByText('Test Candidate');
    expect(screen.queryByRole('form')).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Designar Director' }),
    ).toBeNull();
  });
  it('reports an unavailable account list and allows retrying', async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 503 }));
    fetchMock.mockResolvedValueOnce(Response.json(page));
    render(<AccountsPanel identity={administrator} />);
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: 'Actualizar cuentas' }));
    await screen.findByText('Test Candidate');
  });
});
