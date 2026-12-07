import { BadRequestException } from '@nestjs/common';
import { SignInPipe } from './sign-in.pipe.js';
import {
  ActivateAccountPipe,
  InviteDirectorPipe,
} from './account-management.pipes.js';
import {
  ChangePasswordPipe,
  InviteOperationalPipe,
  UpdateAccountPipe,
} from './account-lifecycle.pipes.js';
import { validateIdentityInput } from './identity-input-validation.js';

function rejection(work: () => unknown) {
  try {
    work();
    throw new Error('Expected rejection');
  } catch (error) {
    expect(error).toBeInstanceOf(BadRequestException);
    return (error as BadRequestException).getResponse();
  }
}
describe('Identity field error contract', () => {
  it('reports each malformed login field without echoing values', () => {
    expect(
      rejection(() =>
        new SignInPipe().transform({
          email: 'private-invalid-email',
          password: '',
        }),
      ),
    ).toEqual({
      statusCode: 400,
      code: 'validation_failed',
      message: 'Check the indicated fields.',
      fieldErrors: { email: 'invalid_email', password: 'required' },
    });
  });
  it('normalizes the login address while preserving an existing password', () => {
    expect(
      new SignInPipe().transform({
        email: ' A@EXAMPLE.TEST ',
        password: ' old ',
      }),
    ).toEqual({ email: 'a@example.test', password: ' old ' });
  });
  it('reports invitation names and email separately', () => {
    expect(
      rejection(() =>
        new InviteDirectorPipe().transform({
          givenNames: '',
          familyNames: ' ',
          email: 'invalid',
        }),
      ),
    ).toMatchObject({
      fieldErrors: {
        identityDocNumber: 'required',
        givenNames: 'required',
        familyNames: 'required',
        email: 'invalid_email',
      },
    });
  });
  it('preserves operational invitation field errors instead of wrapping them', () => {
    expect(
      rejection(() =>
        new InviteOperationalPipe().transform({
          givenNames: 'Test',
          familyNames: 'User',
          email: 'bad',
          identityDocNumber: '1234567',
          roleCodes: ['psychologist'],
        }),
      ),
    ).toMatchObject({
      code: 'validation_failed',
      fieldErrors: { email: 'invalid_email' },
    });
    expect(
      rejection(() =>
        new InviteOperationalPipe().transform({
          givenNames: 'Test',
          familyNames: 'User',
          email: 'a@example.test',
          identityDocNumber: '1234567',
          roleCodes: [],
        }),
      ),
    ).toMatchObject({ fieldErrors: { roleCodes: 'invalid_role' } });
  });
  it('reports name errors during profile editing and normalizes valid names', () => {
    const pipe = new UpdateAccountPipe();
    expect(
      rejection(() =>
        pipe.transform({
          givenNames: '',
          familyNames: 'User2',
          contactPhone: null,
        }),
      ),
    ).toMatchObject({
      fieldErrors: { givenNames: 'required', familyNames: 'invalid_name' },
    });
    expect(
      pipe.transform({
        givenNames: ' Mari\u0301a   José ',
        familyNames: ' de  la Cruz ',
        contactPhone: null,
      }),
    ).toEqual({
      givenNames: 'María José',
      familyNames: 'de la Cruz',
      contactPhone: null,
    });
  });
  it('maps activation and password change rules to their respective fields', () => {
    expect(
      rejection(() =>
        new ActivateAccountPipe().transform({
          token: 'token',
          password: 'Abcdefgh12',
        }),
      ),
    ).toMatchObject({ fieldErrors: { password: 'password_composition' } });
    expect(
      rejection(() =>
        new ChangePasswordPipe().transform({
          currentPassword: '',
          newPassword: 'Aa1!xxxxx',
        }),
      ),
    ).toMatchObject({
      fieldErrors: {
        currentPassword: 'required',
        newPassword: 'password_too_short',
      },
    });
    expect(
      new ChangePasswordPipe().transform({
        currentPassword: 'old',
        newPassword: 'Abcdefg1!x',
      }),
    ).toEqual({ currentPassword: 'old', newPassword: 'Abcdefg1!x' });
  });
  it('does not turn unexpected programmer errors into validation failures', () => {
    const failure = new Error('unexpected');
    expect(() =>
      validateIdentityInput({
        email: () => {
          throw failure;
        },
      }),
    ).toThrow(failure);
  });
});
