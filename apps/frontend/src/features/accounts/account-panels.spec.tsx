// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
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

  it('keeps the list visible and opens a fresh invitation from the toolbar, restoring focus on dismissal', async () => {
    fetchMock.mockResolvedValueOnce(Response.json(page));
    render(<AccountsPanel identity={administrator} />);
    await screen.findByText('Test Candidate');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByLabelText('Nombres')).toBeNull();
    const trigger = screen.getByRole('button', { name: 'Nuevo usuario' });

    for (const dismiss of ['Cancelar', 'Cerrar nuevo usuario', 'Escape']) {
      trigger.focus();
      fireEvent.click(trigger);
      const dialog = screen.getByRole('dialog', { name: 'Nuevo usuario' });
      expect(within(dialog).queryByRole('alert')).toBeNull();
      const names = within(dialog).getByLabelText<HTMLInputElement>('Nombres');
      expect(names.value).toBe('');
      expect(document.activeElement).toBe(names);
      fireEvent.change(names, { target: { value: 'Ana2' } });
      fireEvent.submit(within(dialog).getByRole('form'));
      expect(within(dialog).getAllByRole('alert').length).toBeGreaterThan(0);

      if (dismiss === 'Escape')
        fireEvent(dialog, new Event('cancel', { cancelable: true }));
      else
        fireEvent.click(within(dialog).getByRole('button', { name: dismiss }));
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(document.activeElement).toBe(trigger);
    }
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('keeps a pending invitation open and reports request errors inside the modal without losing the input', async () => {
    let finishInvitation!: (response: Response) => void;
    fetchMock.mockResolvedValueOnce(Response.json(page));
    fetchMock.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          finishInvitation = resolve;
        }),
    );
    render(<AccountsPanel identity={administrator} />);
    await screen.findByText('Test Candidate');
    fireEvent.click(screen.getByRole('button', { name: 'Nuevo usuario' }));
    const dialog = screen.getByRole('dialog', { name: 'Nuevo usuario' });
    const fields = within(dialog);
    for (const [label, value] of [
      ['Nombres', 'Ana'],
      ['Apellidos', 'Pérez'],
      ['CI', '1234567'],
      ['Correo electrónico', 'ana@example.test'],
    ])
      fireEvent.change(fields.getByLabelText(label), { target: { value } });
    fireEvent.submit(fields.getByRole('form'));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(
      fields.getByRole<HTMLButtonElement>('button', { name: 'Cancelar' })
        .disabled,
    ).toBe(true);
    fireEvent(dialog, new Event('cancel', { cancelable: true }));
    expect(screen.getByRole('dialog')).toBe(dialog);

    finishInvitation(new Response(null, { status: 503 }));
    expect((await fields.findByRole('alert')).textContent).toBeTruthy();
    expect(fields.getByLabelText<HTMLInputElement>('Nombres').value).toBe(
      'Ana',
    );
    expect(
      fields.getByLabelText<HTMLInputElement>('Correo electrónico').value,
    ).toBe('ana@example.test');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    fireEvent.click(fields.getByRole('button', { name: 'Cancelar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Nuevo usuario' }));
    expect(within(screen.getByRole('dialog')).queryByRole('alert')).toBeNull();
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
    fireEvent.click(screen.getByRole('button', { name: 'Nuevo usuario' }));
    fireEvent.change(screen.getByLabelText('Nombres'), {
      target: { value: 'Test' },
    });
    fireEvent.change(screen.getByLabelText('Apellidos'), {
      target: { value: 'Candidate' },
    });
    fireEvent.change(screen.getByLabelText('Correo electrónico'), {
      target: { value: ' Candidate@EXAMPLE.TEST ' },
    });
    fireEvent.change(screen.getByLabelText('CI'), {
      target: { value: '1234567' },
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
      JSON.parse(fetchMock.mock.calls[1]![1]!.body as string),
    ).not.toHaveProperty('contactPhone');
    const email = screen.getByLabelText('Correo electrónico');
    const field = email.closest('.form-field');
    const error = screen.getByRole('alert');
    expect(field?.contains(error)).toBe(true);
    expect(
      document.getElementById(email.getAttribute('aria-describedby')!),
    ).toBe(error);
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
    fireEvent.click(screen.getByRole('button', { name: 'Nuevo usuario' }));
    fireEvent.submit(
      screen.getByRole('form', { name: 'Invitar candidato a Director' }),
    );
    for (const [label, message] of [
      ['Nombres', 'Los nombres son obligatorios.'],
      ['Apellidos', 'Los apellidos son obligatorios.'],
      ['CI', 'El CI es obligatorio.'],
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
        input
          .getAttribute('aria-describedby')
          ?.split(/\s+/u)
          .some((id) => document.getElementById(id)?.textContent === message),
      ).toBe(true);
    }
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it('validates CI before sending and places a duplicate document error below its input', async () => {
    fetchMock.mockResolvedValueOnce(Response.json(page));
    fetchMock.mockResolvedValueOnce(
      Response.json({ code: 'identity_document_conflict' }, { status: 409 }),
    );
    render(<AccountsPanel identity={administrator} />);
    await screen.findByText('Test Candidate');
    fireEvent.click(screen.getByRole('button', { name: 'Nuevo usuario' }));
    for (const [label, value] of [
      ['Nombres', 'Ana'],
      ['Apellidos', 'Pérez'],
      ['Correo electrónico', 'ana@example.test'],
      ['CI', 'abc'],
    ])
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    const form = screen.getByRole('form', {
      name: 'Invitar candidato a Director',
    });
    fireEvent.submit(form);
    expect(screen.getByRole('alert').textContent).toContain('solo números');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const document = screen.getByLabelText<HTMLInputElement>('CI');
    fireEvent.change(document, { target: { value: ' 00123456 ' } });
    const complement = screen.getByLabelText<HTMLInputElement>('Complemento');
    expect(complement.required).toBe(false);
    fireEvent.change(complement, { target: { value: '1@' } });
    fireEvent.submit(form);
    expect(screen.getByRole('alert').textContent).toContain(
      'solo letras y números',
    );
    expect(document.getAttribute('aria-invalid')).toBe('false');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fireEvent.change(complement, { target: { value: ' 1a ' } });
    fireEvent.submit(form);
    const error = await screen.findByRole('alert');
    expect(error.textContent).toBe('Ya existe una persona con este CI.');
    expect(document.closest('.form-field')?.contains(error)).toBe(true);
    expect(document.getAttribute('aria-invalid')).toBe('true');
    expect(
      JSON.parse(fetchMock.mock.calls[1]![1]!.body as string).identityDocNumber,
    ).toBe('00123456');
    expect(
      JSON.parse(fetchMock.mock.calls[1]![1]!.body as string)
        .identityDocComplement,
    ).toBe('1A');
    expect(screen.getByRole('dialog')).toBeDefined();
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
    fireEvent.click(screen.getByRole('button', { name: 'Nuevo usuario' }));
    fireEvent.change(screen.getByLabelText('Nombres'), {
      target: { value: 'Ana2' },
    });
    fireEvent.change(screen.getByLabelText('Apellidos'), {
      target: { value: ' de  la Cruz ' },
    });
    fireEvent.change(screen.getByLabelText('Correo electrónico'), {
      target: { value: 'candidate@example.test' },
    });
    fireEvent.change(screen.getByLabelText('CI'), {
      target: { value: ' 00123456 ' },
    });
    fireEvent.change(screen.getByLabelText('Complemento'), {
      target: { value: '1a' },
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
    const phone = screen.getByLabelText('Teléfono de contacto');
    fireEvent.change(phone, { target: { value: 'llamar 70000000' } });
    fireEvent.submit(form);
    expect(screen.getByRole('alert').textContent).toContain(
      'teléfono con números',
    );
    expect(
      document.getElementById(phone.getAttribute('aria-describedby')!),
    ).toBe(screen.getByRole('alert'));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fireEvent.change(phone, { target: { value: ' +591  70000000 ' } });
    fireEvent.submit(form);
    await screen.findByText(
      'Ya existe una cuenta con este correo electrónico.',
    );
    expect(
      JSON.parse(fetchMock.mock.calls[1]![1]!.body as string),
    ).toMatchObject({
      givenNames: 'María José',
      familyNames: 'de la Cruz',
      identityDocNumber: '00123456',
      identityDocComplement: '1A',
      contactPhone: '+591 70000000',
    });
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
    fireEvent.click(screen.getByRole('button', { name: 'Nuevo usuario' }));
    fireEvent.change(screen.getByLabelText('Nombres'), {
      target: { value: 'Test' },
    });
    fireEvent.change(screen.getByLabelText('Apellidos'), {
      target: { value: 'Candidate' },
    });
    fireEvent.change(screen.getByLabelText('Correo electrónico'), {
      target: { value: account.email },
    });
    fireEvent.change(screen.getByLabelText('CI'), {
      target: { value: '1234567' },
    });
    fireEvent.submit(
      screen.getByRole('form', { name: 'Invitar candidato a Director' }),
    );
    const link = await screen.findByLabelText('Enlace de activación');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(await screen.findByText('Test Candidate')).toBeDefined();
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
    expect(
      screen.queryByRole('form', { name: 'Invitar cuenta del equipo' }),
    ).toBeNull();
    expect(screen.queryByRole('button', { name: 'Nuevo usuario' })).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Designar Director' }),
    ).toBeNull();
  });
  it('searches outside the table, resets pagination and retains the applied filter during automatic refresh', async () => {
    fetchMock.mockImplementation(async (input) => {
      const url = new URL(String(input));
      return Response.json({
        ...page,
        page: Number(url.searchParams.get('page')),
        total: url.searchParams.get('search') ? 21 : 41,
      });
    });
    render(<AccountsPanel identity={administrator} />);
    await screen.findByText('Test Candidate');
    const search = screen.getByRole('form', { name: 'Buscar usuarios' });
    expect(search.closest('.accounts-panel')).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Usuarios' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Siguiente' }));
    await screen.findByText('Página 2');
    fireEvent.change(within(search).getByRole('searchbox'), {
      target: { value: ' Ana   Pérez ' },
    });
    await screen.findByText('Página 1');
    const lastUrl = () => new URL(String(fetchMock.mock.calls.at(-1)![0]));
    expect(lastUrl().searchParams.get('search')).toBe('Ana Pérez');
    fireEvent.click(screen.getByRole('button', { name: 'Siguiente' }));
    await screen.findByText('Página 2');
    expect(lastUrl().searchParams.get('search')).toBe('Ana Pérez');
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'visible',
    });
    document.dispatchEvent(new Event('visibilitychange'));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(5));
    expect(lastUrl().searchParams.get('page')).toBe('2');
    expect(lastUrl().searchParams.get('search')).toBe('Ana Pérez');
    await waitFor(() =>
      expect(
        screen.getByRole<HTMLButtonElement>('button', { name: 'Limpiar' })
          .disabled,
      ).toBe(false),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Limpiar' }));
    await screen.findByText('Página 1');
    expect(lastUrl().searchParams.has('search')).toBe(false);
    expect(within(search).getByRole<HTMLInputElement>('searchbox').value).toBe(
      '',
    );
  });

  it('keeps typing enabled during requests and ignores an older search response', async () => {
    let finishOld!: (response: Response) => void;
    let oldSignal: AbortSignal | null | undefined;
    fetchMock.mockImplementation(async (input, options) => {
      const query = new URL(String(input)).searchParams.get('search');
      if (query === 'Ana') {
        oldSignal = options?.signal;
        return new Promise<Response>((resolve) => {
          finishOld = resolve;
        });
      }
      return Response.json({
        ...page,
        items: [{ ...account, givenNames: query || 'Test' }],
      });
    });
    render(<AccountsPanel identity={administrator} />);
    await screen.findByText('Test Candidate');
    const input = screen.getByRole<HTMLInputElement>('searchbox');
    fireEvent.change(input, { target: { value: 'Ana' } });
    await waitFor(() => expect(finishOld).toBeDefined());
    expect(input.disabled).toBe(false);
    fireEvent.change(input, { target: { value: 'Beatriz' } });
    await screen.findByText('Beatriz Candidate');
    expect(oldSignal?.aborted).toBe(true);
    await act(async () => {
      finishOld(
        Response.json({ ...page, items: [{ ...account, givenNames: 'Ana' }] }),
      );
    });
    expect(screen.queryByText('Ana Candidate')).toBeNull();
    expect(screen.getByText('Beatriz Candidate')).toBeDefined();
  });

  it('automatically retries an unavailable account list when the tab becomes visible', async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 503 }));
    fetchMock.mockResolvedValueOnce(Response.json(page));
    render(<AccountsPanel identity={administrator} />);
    await screen.findByRole('alert');
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'visible',
    });
    document.dispatchEvent(new Event('visibilitychange'));
    await screen.findByText('Test Candidate');
  });
});
