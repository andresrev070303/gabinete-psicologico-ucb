// @vitest-environment happy-dom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AccountsPanel } from './AccountsPanel';
import { AccountEditor } from './AccountEditor';
import { OwnAccessPanel } from './OwnAccessPanel';
import { IdentityAuditPanel } from './IdentityAuditPanel';
const director = {
  accountId: 'director',
  givenNames: 'Current',
  familyNames: 'Director',
  email: 'director@example.test',
  roles: ['director'],
  permissions: [
    'accounts.read',
    'accounts.invite_operational',
    'accounts.update_operational',
    'roles.assign_operational',
    'roles.revoke_operational',
    'accounts.disable_operational',
    'accounts.reinvite_operational',
    'credentials.issue_operational_reset',
  ],
};
const account = {
  accountId: 'target',
  givenNames: 'Test',
  familyNames: 'User',
  email: 'target@example.test',
  roles: ['psychologist'],
  status: 'active',
  managementKind: 'operational' as const,
  canAssignDirector: false,
  contactPhone: null,
};
describe('Operational access screens', () => {
  const fetcher = vi.fn<typeof fetch>();
  beforeEach(() => {
    fetcher.mockReset();
    vi.stubGlobal('fetch', fetcher);
    vi.stubEnv('VITE_API_URL', '/api');
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
  it('invites with only the selected role and retains the invitation after an email failure', async () => {
    fetcher.mockResolvedValueOnce(
      Response.json({ items: [], total: 0, page: 1, pageSize: 20 }),
    );
    fetcher.mockResolvedValueOnce(
      Response.json({
        account: { ...account, status: 'invited' },
        expiresAt: '2026-11-27T00:00:00Z',
        delivery: 'failed',
      }),
    );
    fetcher.mockResolvedValueOnce(
      Response.json({ items: [account], total: 1, page: 1, pageSize: 20 }),
    );
    render(<AccountsPanel identity={director} />);
    await screen.findByText('No hay cuentas disponibles para tu perfil.');
    fireEvent.click(screen.getByRole('button', { name: 'Nuevo usuario' }));
    fireEvent.change(screen.getByLabelText('CI'), {
      target: { value: '1234567' },
    });
    fireEvent.change(screen.getByLabelText('Nombres'), {
      target: { value: 'Test' },
    });
    fireEvent.change(screen.getByLabelText('Apellidos'), {
      target: { value: 'User' },
    });
    fireEvent.change(screen.getByLabelText('Correo electrónico'), {
      target: { value: account.email },
    });
    const phone = screen.getByLabelText<HTMLInputElement>(
      'Teléfono de contacto',
    );
    expect(phone.required).toBe(false);
    fireEvent.change(phone, { target: { value: ' +591  70000000 ' } });
    const form = screen.getByRole('form', {
      name: 'Invitar cuenta del equipo',
    });
    const roles = within(form);
    fireEvent.click(roles.getByRole('radio', { name: 'Auxiliar / pasante' }));
    fireEvent.click(roles.getByRole('radio', { name: 'Tesista' }));
    fireEvent.click(roles.getByRole('radio', { name: 'Psicólogo' }));
    expect(
      roles
        .getAllByRole<HTMLInputElement>('radio')
        .filter((role) => role.checked),
    ).toHaveLength(1);
    expect(
      roles.queryByRole('radio', { name: 'Sin rol operativo' }),
    ).toBeNull();
    fireEvent.submit(form);
    await screen.findByText(/no pudimos confirmar el envío del correo/u);
    expect(screen.queryByLabelText('Enlace de activación')).toBeNull();
    expect(
      JSON.parse(fetcher.mock.calls[1]![1]!.body as string).roleCodes,
    ).toEqual(['psychologist']);
    expect(
      JSON.parse(fetcher.mock.calls[1]![1]!.body as string).contactPhone,
    ).toBe('+591 70000000');
    expect(
      screen.queryByRole('button', { name: 'Designar Director' }),
    ).toBeNull();
  });
  it('opens account management from the list and restores focus after every dismissal', async () => {
    fetcher.mockResolvedValueOnce(
      Response.json({ items: [account], total: 1, page: 1, pageSize: 20 }),
    );
    render(<AccountsPanel identity={director} />);
    const trigger = await screen.findByRole('button', {
      name: 'Gestionar cuenta',
    });
    expect(trigger.getAttribute('aria-haspopup')).toBe('dialog');
    expect(screen.queryByRole('dialog')).toBeNull();
    for (const dismiss of [
      'Cerrar gestión de cuenta',
      'Cerrar edición de cuenta',
      'Escape',
    ]) {
      trigger.focus();
      fireEvent.click(trigger);
      const dialog = screen.getByRole<HTMLDialogElement>('dialog', {
        name: 'Gestionar cuenta',
      });
      expect(dialog.open).toBe(true);
      expect(document.activeElement).toBe(
        within(dialog).getByLabelText('Nombres'),
      );
      expect(within(dialog).getByText(account.email)).toBeDefined();
      expect(
        within(dialog).getByRole('form', { name: 'Editar datos de la cuenta' }),
      ).toBeDefined();
      if (dismiss === 'Escape')
        fireEvent(dialog, new Event('cancel', { cancelable: true }));
      else
        fireEvent.click(within(dialog).getByRole('button', { name: dismiss }));
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(document.activeElement).toBe(trigger);
    }
    expect(fetcher).toHaveBeenCalledOnce();
  });
  it('keeps management open while saving and prevents duplicate requests', async () => {
    let resolve!: (response: Response) => void;
    fetcher.mockReturnValueOnce(
      new Promise<Response>((done) => {
        resolve = done;
      }),
    );
    const close = vi.fn();
    render(
      <AccountEditor
        account={account}
        identity={director}
        onChanged={vi.fn().mockResolvedValue(undefined)}
        onLink={vi.fn()}
        onClose={close}
      />,
    );
    const dialog = screen.getByRole('dialog', { name: 'Gestionar cuenta' });
    const form = within(dialog).getByRole('form', {
      name: 'Editar datos de la cuenta',
    });
    fireEvent.change(within(form).getByLabelText('Nombres'), {
      target: { value: 'Changed' },
    });
    fireEvent.submit(form);
    fireEvent.submit(form);
    await waitFor(() => expect(fetcher).toHaveBeenCalledOnce());
    fireEvent(dialog, new Event('cancel', { cancelable: true }));
    expect(
      within(dialog).getByRole<HTMLButtonElement>('button', {
        name: 'Cerrar gestión de cuenta',
      }).disabled,
    ).toBe(true);
    expect(close).not.toHaveBeenCalled();
    expect(fetcher).toHaveBeenCalledOnce();
    resolve(new Response(null, { status: 204 }));
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
  });
  it('edits names and phone while retaining the immutable sign-in address', async () => {
    fetcher.mockResolvedValueOnce(new Response(null, { status: 204 }));
    const changed = vi.fn().mockResolvedValue(undefined);
    const close = vi.fn();
    render(
      <AccountEditor
        account={account}
        identity={director}
        onChanged={changed}
        onLink={vi.fn()}
        onClose={close}
      />,
    );
    const form = screen.getByRole('form', {
      name: 'Editar datos de la cuenta',
    });
    fireEvent.change(within(form).getByLabelText('Nombres'), {
      target: { value: 'Corrected' },
    });
    fireEvent.change(within(form).getByLabelText('Teléfono de contacto'), {
      target: { value: ' +591  70000000 ' },
    });
    fireEvent.submit(form);
    await waitFor(() => expect(changed).toHaveBeenCalledOnce());
    expect(JSON.parse(fetcher.mock.calls[0]![1]!.body as string)).toEqual({
      givenNames: 'Corrected',
      familyNames: 'User',
      contactPhone: '+591 70000000',
    });
    expect(close).toHaveBeenCalledOnce();
  });
  it('reports an unchanged profile without making a request or closing the modal', () => {
    const close = vi.fn();
    render(
      <AccountEditor
        account={account}
        identity={director}
        onChanged={vi.fn()}
        onLink={vi.fn()}
        onClose={close}
      />,
    );
    const form = screen.getByRole('form', {
      name: 'Editar datos de la cuenta',
    });
    expect(
      within(form).getAllByRole('button', { name: 'Guardar cambios' }),
    ).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Guardar rol' })).toBeNull();
    fireEvent.submit(form);
    expect(within(form).getByRole('status').textContent).toBe(
      'No hay cambios para guardar.',
    );
    fireEvent.change(within(form).getByLabelText('Nombres'), {
      target: { value: ' Test ' },
    });
    fireEvent.change(within(form).getByLabelText('Teléfono de contacto'), {
      target: { value: ' ' },
    });
    fireEvent.submit(form);
    expect(within(form).getByRole('status').textContent).toBe(
      'No hay cambios para guardar.',
    );
    expect(fetcher).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
    expect(screen.queryByText(/\(opcional\)/u)).toBeNull();
  });
  it.each([
    [
      'Desactivar cuenta',
      'Confirma la desactivación de la cuenta para continuar.',
      'disable_confirmation_required',
    ],
    [
      'Emitir recuperación de contraseña',
      'Confirma la emisión del enlace de recuperación para continuar.',
      'reset_confirmation_required',
    ],
  ])(
    'validates the confirmation of %s locally and displays backend field errors in that form',
    async (label, message, code) => {
      fetcher.mockResolvedValueOnce(
        Response.json(
          { code: 'validation_failed', fieldErrors: { confirmed: code } },
          { status: 400 },
        ),
      );
      render(
        <AccountEditor
          account={account}
          identity={director}
          onChanged={vi.fn()}
          onLink={vi.fn()}
          onClose={vi.fn()}
        />,
      );
      const form = screen.getByRole<HTMLFormElement>('form', { name: label });
      expect(form.noValidate).toBe(true);
      if (label === 'Desactivar cuenta')
        fireEvent.change(
          within(form).getByLabelText('Motivo de desactivación'),
          { target: { value: 'Fin de prácticas' } },
        );
      fireEvent.submit(form);
      expect(within(form).getByRole('alert').textContent).toBe(message);
      const confirmation = within(form).getByRole('checkbox');
      expect(
        document.getElementById(confirmation.getAttribute('aria-describedby')!),
      ).toBe(within(form).getByRole('alert'));
      expect(fetcher).not.toHaveBeenCalled();
      fireEvent.click(confirmation);
      fireEvent.submit(form);
      expect((await within(form).findByRole('alert')).textContent).toBe(
        message,
      );
      expect(screen.getAllByRole('alert')).toHaveLength(1);
      expect(
        JSON.parse(fetcher.mock.calls[0]![1]!.body as string).confirmed,
      ).toBe(true);
    },
  );
  it('distinguishes a missing disable reason from a reason that is too short', () => {
    render(
      <AccountEditor
        account={account}
        identity={director}
        onChanged={vi.fn()}
        onLink={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    const form = screen.getByRole('form', { name: 'Desactivar cuenta' });
    fireEvent.click(within(form).getByRole('checkbox'));
    fireEvent.submit(form);
    expect(within(form).getByRole('alert').textContent).toBe(
      'El motivo de desactivación es obligatorio.',
    );
    fireEvent.change(within(form).getByLabelText('Motivo de desactivación'), {
      target: { value: 'abc' },
    });
    fireEvent.submit(form);
    expect(within(form).getByRole('alert').textContent).toContain(
      'al menos 5 caracteres',
    );
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('validates empty and malformed names while editing a profile', async () => {
    render(
      <AccountEditor
        account={account}
        identity={director}
        onChanged={vi.fn()}
        onLink={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    const form = screen.getByRole('form', {
      name: 'Editar datos de la cuenta',
    });
    const names = within(form).getByLabelText('Nombres');
    fireEvent.change(names, { target: { value: '' } });
    fireEvent.submit(form);
    expect(screen.getByRole('alert').textContent).toBe(
      'Los nombres son obligatorios.',
    );
    expect(
      document.getElementById(names.getAttribute('aria-describedby')!),
    ).toBe(screen.getByRole('alert'));
    fireEvent.change(names, { target: { value: 'Ana2' } });
    fireEvent.submit(form);
    expect(screen.getByRole('alert').textContent).toContain('solo letras');
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('shows local and backend phone errors below the input and allows correction', async () => {
    fetcher.mockResolvedValueOnce(
      Response.json(
        {
          code: 'validation_failed',
          fieldErrors: { contactPhone: 'invalid_contact_phone' },
        },
        { status: 400 },
      ),
    );
    fetcher.mockResolvedValueOnce(new Response(null, { status: 204 }));
    const close = vi.fn();
    render(
      <AccountEditor
        account={{ ...account, contactPhone: '70111111' }}
        identity={director}
        onChanged={vi.fn().mockResolvedValue(undefined)}
        onLink={vi.fn()}
        onClose={close}
      />,
    );
    const form = screen.getByRole('form', {
      name: 'Editar datos de la cuenta',
    });
    const phone = within(form).getByLabelText('Teléfono de contacto');
    fireEvent.change(phone, { target: { value: '700ABC' } });
    fireEvent.submit(form);
    expect(fetcher).not.toHaveBeenCalled();
    expect(
      document.getElementById(phone.getAttribute('aria-describedby')!),
    ).toBe(screen.getByRole('alert'));
    expect(screen.getByRole('alert').textContent).toContain(
      'teléfono con números',
    );
    fireEvent.change(phone, { target: { value: '+591 70000000' } });
    fireEvent.submit(form);
    await screen.findByRole('alert');
    await waitFor(() =>
      expect(
        within(form).getByRole<HTMLButtonElement>('button', {
          name: 'Guardar cambios',
        }).disabled,
      ).toBe(false),
    );
    expect(close).not.toHaveBeenCalled();
    fireEvent.change(phone, { target: { value: ' ' } });
    fireEvent.submit(form);
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
    expect(
      JSON.parse(fetcher.mock.calls[1]![1]!.body as string).contactPhone,
    ).toBeNull();
  });
  it('requires an explicit disable action and submits its reason', async () => {
    fetcher.mockResolvedValueOnce(new Response(null, { status: 204 }));
    render(
      <AccountEditor
        account={account}
        identity={director}
        onChanged={vi.fn().mockResolvedValue(undefined)}
        onLink={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(fetcher).not.toHaveBeenCalled();
    const form = screen.getByRole('form', { name: 'Desactivar cuenta' });
    fireEvent.change(within(form).getByLabelText('Motivo de desactivación'), {
      target: { value: 'Practice completed' },
    });
    fireEvent.click(within(form).getByRole('checkbox'));
    fireEvent.submit(form);
    await waitFor(() => expect(fetcher).toHaveBeenCalledOnce());
    expect(JSON.parse(fetcher.mock.calls[0]![1]!.body as string)).toEqual({
      reason: 'Practice completed',
      confirmed: true,
    });
  });
  it('loads own access only on request and never asks for a target account ID', async () => {
    const ended = vi.fn();
    render(<OwnAccessPanel onSessionEnded={ended} />);
    expect(fetcher).not.toHaveBeenCalled();
    fetcher.mockResolvedValueOnce(
      Response.json([
        {
          id: 'current',
          createdAt: '2026-11-26',
          expiresAt: '2026-11-27',
          lastSeenAt: null,
          current: true,
        },
      ]),
    );
    fetcher.mockResolvedValueOnce(Response.json({ contactPhone: null }));
    fireEvent.click(
      screen.getByRole('button', { name: 'Gestionar mi acceso' }),
    );
    await screen.findByRole('button', { name: 'Revocar sesión actual' });
    fetcher.mockResolvedValueOnce(new Response(null, { status: 204 }));
    fireEvent.click(
      screen.getByRole('button', { name: 'Revocar sesión actual' }),
    );
    await waitFor(() => expect(ended).toHaveBeenCalledOnce());
    expect(String(fetcher.mock.calls[2]![0])).toContain(
      '/auth/sessions/current/revocations',
    );
  });
  it('validates the own contact phone inline and sends an empty value as null', async () => {
    fetcher.mockResolvedValueOnce(Response.json([]));
    fetcher.mockResolvedValueOnce(
      Response.json({ contactPhone: '+591 70000000' }),
    );
    render(<OwnAccessPanel onSessionEnded={vi.fn()} />);
    fireEvent.click(
      screen.getByRole('button', { name: 'Gestionar mi acceso' }),
    );
    const phone = await screen.findByRole<HTMLInputElement>('textbox', {
      name: 'Mi teléfono de contacto',
    });
    await waitFor(() => expect(phone.disabled).toBe(false));
    const form = screen.getByRole('form', { name: 'Mi teléfono de contacto' });
    fireEvent.change(phone, { target: { value: '700ABC' } });
    fireEvent.submit(form);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(
      document.getElementById(phone.getAttribute('aria-describedby')!),
    ).toBe(screen.getByRole('alert'));
    fetcher.mockResolvedValueOnce(new Response(null, { status: 204 }));
    fireEvent.change(phone, { target: { value: ' ' } });
    fireEvent.submit(form);
    await screen.findByText('Teléfono de contacto actualizado.');
    expect(JSON.parse(fetcher.mock.calls[2]![1]!.body as string)).toEqual({
      contactPhone: null,
    });
  });
  it('rejects a mismatched own password before submitting and clears access after a successful change', async () => {
    const ended = vi.fn();
    render(<OwnAccessPanel onSessionEnded={ended} />);
    fetcher.mockResolvedValueOnce(Response.json([]));
    fetcher.mockResolvedValueOnce(Response.json({ contactPhone: null }));
    fireEvent.click(
      screen.getByRole('button', { name: 'Gestionar mi acceso' }),
    );
    await waitFor(() =>
      expect(
        (screen.getByLabelText('Contraseña actual') as HTMLInputElement)
          .disabled,
      ).toBe(false),
    );
    fireEvent.change(screen.getByLabelText('Contraseña actual'), {
      target: { value: 'old password' },
    });
    fireEvent.change(screen.getByLabelText('Nueva contraseña'), {
      target: { value: 'A new private passphrase.1' },
    });
    fireEvent.change(screen.getByLabelText('Repetir contraseña nueva'), {
      target: { value: 'different' },
    });
    fireEvent.submit(
      screen.getByRole('form', { name: 'Cambiar mi contraseña' }),
    );
    expect(screen.getByRole('alert').textContent).toContain('deben coincidir');
    expect(fetcher).toHaveBeenCalledTimes(2);
    fetcher.mockResolvedValueOnce(new Response(null, { status: 204 }));
    fireEvent.change(screen.getByLabelText('Repetir contraseña nueva'), {
      target: { value: 'A new private passphrase.1' },
    });
    fireEvent.submit(
      screen.getByRole('form', { name: 'Cambiar mi contraseña' }),
    );
    await waitFor(() => expect(ended).toHaveBeenCalledOnce());
  });
  it('lets the director revoke the last role explicitly without deleting the account', async () => {
    fetcher.mockResolvedValueOnce(new Response(null, { status: 204 }));
    render(
      <AccountEditor
        account={account}
        identity={director}
        onChanged={vi.fn().mockResolvedValue(undefined)}
        onLink={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    const form = screen.getByRole('form', {
      name: 'Editar datos de la cuenta',
    });
    fireEvent.click(
      within(form).getByRole('radio', { name: 'Sin rol operativo' }),
    );
    fireEvent.submit(form);
    await waitFor(() => expect(fetcher).toHaveBeenCalledOnce());
    expect(JSON.parse(fetcher.mock.calls[0]![1]!.body as string)).toEqual({
      roleCodes: [],
      givenNames: account.givenNames,
      familyNames: account.familyNames,
      contactPhone: null,
    });
  });
  it('replaces the previous role instead of adding a second role', async () => {
    fetcher.mockResolvedValueOnce(new Response(null, { status: 204 }));
    render(
      <AccountEditor
        account={account}
        identity={director}
        onChanged={vi.fn().mockResolvedValue(undefined)}
        onLink={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    const form = screen.getByRole('form', {
      name: 'Editar datos de la cuenta',
    });
    const roles = within(form);
    expect(
      roles.getByRole<HTMLInputElement>('radio', { name: 'Psicólogo' }).checked,
    ).toBe(true);
    fireEvent.click(roles.getByRole('radio', { name: 'Auxiliar / pasante' }));
    fireEvent.change(roles.getByLabelText('Nombres'), {
      target: { value: 'Changed' },
    });
    expect(
      roles.getByRole<HTMLInputElement>('radio', { name: 'Psicólogo' }).checked,
    ).toBe(false);
    fireEvent.submit(form);
    await waitFor(() => expect(fetcher).toHaveBeenCalledOnce());
    expect(JSON.parse(fetcher.mock.calls[0]![1]!.body as string)).toEqual({
      roleCodes: ['assistant'],
      givenNames: 'Changed',
      familyNames: account.familyNames,
      contactPhone: null,
    });
  });
  it('requires an explicit choice before replacing legacy multiple roles', async () => {
    fetcher.mockResolvedValueOnce(new Response(null, { status: 204 }));
    render(
      <AccountEditor
        account={{ ...account, roles: ['psychologist', 'assistant'] }}
        identity={director}
        onChanged={vi.fn().mockResolvedValue(undefined)}
        onLink={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    const form = screen.getByRole<HTMLFormElement>('form', {
      name: 'Editar datos de la cuenta',
    });
    const roles = within(form);
    expect(
      roles
        .getAllByRole<HTMLInputElement>('radio')
        .some((role) => role.checked),
    ).toBe(false);
    expect(form.checkValidity()).toBe(false);
    fireEvent.submit(form);
    expect(within(form).getByRole('alert').textContent).toContain(
      'Selecciona un rol',
    );
    expect(fetcher).not.toHaveBeenCalled();
    fireEvent.click(roles.getByRole('radio', { name: 'Tesista' }));
    expect(form.checkValidity()).toBe(true);
    fireEvent.submit(form);
    await waitFor(() => expect(fetcher).toHaveBeenCalledOnce());
    expect(JSON.parse(fetcher.mock.calls[0]![1]!.body as string)).toEqual({
      roleCodes: ['degree_student'],
      givenNames: account.givenNames,
      familyNames: account.familyNames,
      contactPhone: null,
    });
  });
  it('reinvites a disabled account with newly selected roles and a fresh private link', async () => {
    const invitation = {
      account: { ...account, status: 'invited', roles: ['assistant'] },
      activationToken: 'A'.repeat(43),
      expiresAt: '2026-11-27T00:00:00Z',
      delivery: 'manual',
    };
    fetcher.mockResolvedValueOnce(Response.json(invitation));
    const link = vi.fn();
    render(
      <AccountEditor
        account={{ ...account, status: 'disabled', roles: [] }}
        identity={director}
        onChanged={vi.fn().mockResolvedValue(undefined)}
        onLink={link}
        onClose={vi.fn()}
      />,
    );
    const form = screen.getByRole('form', { name: 'Volver a invitar' });
    fireEvent.click(
      within(form).getByRole('radio', { name: 'Auxiliar / pasante' }),
    );
    expect(
      within(form).getByRole<HTMLInputElement>('radio', { name: 'Psicólogo' })
        .checked,
    ).toBe(false);
    expect(
      within(form).queryByRole('radio', { name: 'Sin rol operativo' }),
    ).toBeNull();
    fireEvent.submit(form);
    await waitFor(() => expect(link).toHaveBeenCalledOnce());
    expect(JSON.parse(fetcher.mock.calls[0]![1]!.body as string)).toEqual({
      roleCodes: ['assistant'],
    });
  });
  it('issues a recovery message without returning the recipient secret to the director', async () => {
    const response = {
      account,
      expiresAt: '2026-11-27T00:00:00Z',
      delivery: 'sent',
    };
    fetcher.mockResolvedValueOnce(Response.json(response));
    const link = vi.fn();
    render(
      <AccountEditor
        account={account}
        identity={director}
        onChanged={vi.fn().mockResolvedValue(undefined)}
        onLink={link}
        onClose={vi.fn()}
      />,
    );
    const form = screen.getByRole('form', {
      name: 'Emitir recuperación de contraseña',
    });
    fireEvent.click(within(form).getByRole('checkbox'));
    fireEvent.submit(form);
    await waitFor(() => expect(link).toHaveBeenCalledOnce());
    expect(link.mock.calls[0]![0]).not.toHaveProperty('activationToken');
  });
  it('keeps an editor open on a rejected operation and displays a safe error', async () => {
    fetcher.mockResolvedValueOnce(
      Response.json(
        { code: 'reauthentication_required', message: 'private server detail' },
        { status: 403 },
      ),
    );
    const close = vi.fn();
    render(
      <AccountEditor
        account={account}
        identity={director}
        onChanged={vi.fn()}
        onLink={vi.fn()}
        onClose={close}
      />,
    );
    fireEvent.change(
      screen.getByRole('dialog').querySelector('input[name="givenNames"]')!,
      { target: { value: 'Changed' } },
    );
    fireEvent.submit(
      screen.getByRole('form', { name: 'Editar datos de la cuenta' }),
    );
    await screen.findByRole('alert');
    expect(screen.getByRole('alert').textContent).toContain(
      'Cierra sesión e ingresa nuevamente',
    );
    expect(close).not.toHaveBeenCalled();
  });
  it('automatically reloads a failed audit query and paginates within the same server scope', async () => {
    fetcher.mockResolvedValueOnce(new Response(null, { status: 503 }));
    render(<IdentityAuditPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'Mostrar auditoría' }));
    await screen.findByRole('alert');
    fetcher.mockResolvedValueOnce(
      Response.json({ items: [], total: 21, page: 1, pageSize: 20 }),
    );
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'visible',
    });
    document.dispatchEvent(new Event('visibilitychange'));
    await screen.findByText('Página 1');
    fetcher.mockResolvedValueOnce(
      Response.json({ items: [], total: 21, page: 2, pageSize: 20 }),
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Página siguiente de auditoría' }),
    );
    await screen.findByText('Página 2');
    expect(String(fetcher.mock.calls[2]![0])).toContain(
      'identity-audit?page=2',
    );
  });
  it('renders scoped audit fields as text without retrieving credential values', async () => {
    render(<IdentityAuditPanel />);
    expect(fetcher).not.toHaveBeenCalled();
    fetcher.mockResolvedValueOnce(
      Response.json({
        items: [
          {
            id: 'event',
            occurredAt: '2026-11-26',
            action: 'account_disabled',
            targetAccountId: 'target',
            actorAccountId: 'actor',
            sessionId: 'session',
            requestId: 'request',
            changedFields: [],
            reason: 'Practice completed',
          },
        ],
        total: 1,
        page: 1,
        pageSize: 20,
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Mostrar auditoría' }));
    await screen.findByText('Desactivación de cuenta');
    expect(screen.getByText('Practice completed')).toBeTruthy();
  });
});
