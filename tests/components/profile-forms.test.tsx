// @vitest-environment jsdom

import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import userContext from '@/lib/contexts/UserContext';
import type { UserResponseType } from '@/types';

const translationMock = vi.hoisted(() =>
  vi.fn((key: string, values?: Record<string, string | number>) =>
    values ? `${key}:${Object.values(values).join(':')}` : key,
  ),
);
const fetchMock = vi.hoisted(() => vi.fn());
const answer = (body: unknown, status = 200) => ({
  ok: status < 400,
  status,
  json: async () => body,
});
const sentTo = (url: string) =>
  fetchMock.mock.calls
    .filter(([address]) => address === url)
    .map(([, options]) => ({ method: options.method, body: JSON.parse(options.body) }));
const helperMock = vi.hoisted(() => ({
  showToast: vi.fn(),
  generatePassword: vi.fn(() => 'Valid123!'),
}));

type BasicProps = {
  children?: React.ReactNode;
  field?: { name: string; value: string; onChange: React.ChangeEventHandler<HTMLInputElement> };
  name?: string;
  value?: string;
  placeholder?: string;
  type?: string;
  onChange?: React.ChangeEventHandler<HTMLInputElement>;
  onGenerate?: () => void;
  onPress?: () => void;
  onValueChange?: (value: boolean) => void;
  isSelected?: boolean;
  isOpen?: boolean;
  isDisabled?: boolean;
  onConfirm?: () => void;
  errorMessage?: string;
};
type MockInputProps = React.InputHTMLAttributes<HTMLInputElement> & {
  label?: React.ReactNode;
  startContent?: React.ReactNode;
  endContent?: React.ReactNode;
  isDisabled?: boolean;
  isReadOnly?: boolean;
  isInvalid?: boolean;
  onValueChange?: (value: string) => void;
};

vi.mock('next-intl', () => ({ useTranslations: () => translationMock }));
vi.mock('@/lib/utils/helpers', () => helperMock);
vi.mock('@/lib/utils/password', () => ({ generatePassword: helperMock.generatePassword }));
vi.mock('@/lib/utils/config', () => ({ getApiUrlWithPort: () => '/api/v1' }));
vi.mock('@/components/ui/EnhancedInput', () => ({
  default: ({
    field,
    name,
    value,
    placeholder,
    type = 'text',
    onChange,
    onGenerate,
    errorMessage,
  }: BasicProps) => (
    <label>
      {errorMessage && <span>{errorMessage}</span>}
      {placeholder ?? field?.name ?? name}
      <input
        name={field?.name ?? name}
        value={field?.value ?? value ?? ''}
        placeholder={placeholder}
        type={type}
        onChange={field?.onChange ?? onChange}
      />
      {onGenerate && (
        <button type="button" onClick={onGenerate}>
          generate password
        </button>
      )}
    </label>
  ),
}));
vi.mock('@/components/ui/primitives', () => ({
  Input: ({
    label,
    startContent,
    endContent,
    isDisabled,
    isReadOnly,
    isInvalid,
    onValueChange,
    ...props
  }: MockInputProps) => (
    <label>
      {label}
      {startContent}
      <input
        {...props}
        disabled={isDisabled}
        readOnly={isReadOnly}
        aria-invalid={isInvalid || props['aria-invalid']}
        onChange={(event) => {
          props.onChange?.(event);
          onValueChange?.(event.target.value);
        }}
      />
      {endContent}
    </label>
  ),
  Button: ({
    children,
    onPress,
    isDisabled,
    type = 'button',
  }: BasicProps & { type?: 'button' | 'submit' }) => (
    <button type={type} onClick={onPress} disabled={isDisabled}>
      {children}
    </button>
  ),
  Checkbox: ({ children, onValueChange }: BasicProps) => (
    <label>
      <input type="checkbox" onChange={(event) => onValueChange?.(event.target.checked)} />
      {children}
    </label>
  ),
  Divider: () => <hr />,
  Switch: ({ isSelected, onValueChange }: BasicProps) => (
    <button aria-pressed={Boolean(isSelected)} onClick={() => onValueChange?.(!isSelected)}>
      switch
    </button>
  ),
  useDisclosure: () => {
    const [isOpen, setOpen] = React.useState(false);
    return { isOpen, onOpen: () => setOpen(true), onClose: () => setOpen(false) };
  },
}));
vi.mock('@/components/modals/ConfirmationModal', () => ({
  default: ({ isOpen, onConfirm }: BasicProps) =>
    isOpen ? <button onClick={onConfirm}>confirm delete account</button> : null,
}));

const wrapperWithUser = (update = vi.fn(), logout = vi.fn()) =>
  function Wrapper({ children }: { children: React.ReactNode }) {
    return (
      <userContext.Provider
        value={{
          data: {
            id: 'u1',
            attributes: {
              username: 'sam',
              email: 'sam@example.com',
            },
          } as UserResponseType,
          update,
          logout,
          clear: vi.fn(),
          isLogged: () => true,
        }}
      >
        {children}
      </userContext.Provider>
    );
  };

const submitForm = (container: HTMLElement) => {
  const form = container.querySelector('form');
  expect(form).not.toBeNull();
  fireEvent.submit(form as HTMLFormElement);
};

describe('profile management components', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.open = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockReset().mockResolvedValue(answer({ id: 'u1', attributes: { username: 'new' } }));
  });
  const typeCurrentPassword = (value = 'Current123!') =>
    fireEvent.change(screen.getByLabelText('currentPassword'), { target: { value } });

  it('updates profile and password through the account API', async () => {
    const { default: UpdateProfile } = await import('@/components/profile/UpdateProfile');
    const { default: UpdatePassword } = await import('@/components/profile/UpdatePassword');
    const update = vi.fn();
    const wrapper = wrapperWithUser(update);

    const profileRender = render(<UpdateProfile />, { wrapper });
    fireEvent.change(screen.getByPlaceholderText('usernamePlaceholder'), {
      target: { name: 'username', value: 'sam2' },
    });
    submitForm(profileRender.container);
    await waitFor(() =>
      expect(update).toHaveBeenCalledWith({ id: 'u1', attributes: { username: 'new' } }),
    );
    expect(sentTo('/api/v1/user')).toEqual([
      { method: 'PATCH', body: { user: { username: 'sam2', email: 'sam@example.com' } } },
    ]);
    profileRender.unmount();

    const passwordRender = render(<UpdatePassword />, { wrapper });
    const account = passwordRender.container.querySelector('input[autocomplete="username"]');
    expect(account).toHaveValue('sam');
    expect(account).not.toBeVisible();
    typeCurrentPassword();
    fireEvent.click(screen.getByRole('button', { name: 'generate' }));
    submitForm(passwordRender.container);
    await waitFor(() =>
      expect(helperMock.showToast).toHaveBeenCalledWith('passwordUpdated', 'success'),
    );
    expect(sentTo('/api/v1/user/password')).toEqual([
      {
        method: 'PATCH',
        body: {
          current_password: 'Current123!',
          password: 'Valid123!',
          password_confirmation: 'Valid123!',
        },
      },
    ]);
    expect(screen.getByLabelText('currentPassword')).toHaveValue('');
    expect(screen.getByLabelText('newPassword')).toHaveValue('');
  });

  it.each(['profile', 'password'] as const)(
    'releases a failed %s submission and preserves input for a successful retry',
    async (kind) => {
      const { default: UpdateProfile } = await import('@/components/profile/UpdateProfile');
      const { default: UpdatePassword } = await import('@/components/profile/UpdatePassword');
      let rejectRequest!: (error: Error) => void;
      fetchMock.mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            rejectRequest = reject;
          }),
      );
      const update = vi.fn();
      const { container } = render(kind === 'profile' ? <UpdateProfile /> : <UpdatePassword />, {
        wrapper: wrapperWithUser(update),
      });
      if (kind === 'profile') {
        fireEvent.change(screen.getByPlaceholderText('usernamePlaceholder'), {
          target: { name: 'username', value: 'sam2' },
        });
      } else {
        typeCurrentPassword();
        fireEvent.click(screen.getByRole('button', { name: 'generate' }));
      }
      submitForm(container);
      await waitFor(() => expect(screen.getByRole('button', { name: 'saving' })).toBeDisabled());
      await act(async () => rejectRequest(new Error('Private internal database failure')));
      await waitFor(() =>
        expect(helperMock.showToast).toHaveBeenCalledWith('apiErrorRequestFailed', 'danger'),
      );
      expect(update).not.toHaveBeenCalled();
      expect(
        screen.getByRole('button', {
          name: 'save',
        }),
      ).toBeEnabled();
      expect(
        kind === 'profile'
          ? screen.getByPlaceholderText('usernamePlaceholder')
          : screen.getByLabelText('newPassword'),
      ).toHaveValue(kind === 'profile' ? 'sam2' : 'Valid123!');
      submitForm(container);
      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
      await waitFor(() =>
        expect(helperMock.showToast).toHaveBeenCalledWith(
          kind === 'profile' ? 'profileUpdated' : 'passwordUpdated',
          'success',
        ),
      );
    },
  );
  it.each(['profile', 'password'] as const)(
    'reports an API error without field details on the %s form and keeps what was typed',
    async (kind) => {
      const { default: UpdateProfile } = await import('@/components/profile/UpdateProfile');
      const { default: UpdatePassword } = await import('@/components/profile/UpdatePassword');
      fetchMock.mockResolvedValueOnce(answer({ message: 'Forbidden' }, 403));
      const update = vi.fn();
      const { container } = render(kind === 'profile' ? <UpdateProfile /> : <UpdatePassword />, {
        wrapper: wrapperWithUser(update),
      });
      if (kind === 'password') {
        typeCurrentPassword();
        fireEvent.click(screen.getByRole('button', { name: 'generate' }));
      }
      submitForm(container);
      await waitFor(() =>
        expect(helperMock.showToast).toHaveBeenCalledWith('apiErrorForbidden', 'danger'),
      );
      expect(update).not.toHaveBeenCalled();
      expect(screen.getByRole('button', { name: 'save' })).toBeEnabled();
      if (kind === 'password')
        expect(screen.getByLabelText('newPassword')).toHaveValue('Valid123!');
    },
  );

  it.each(['profile', 'password'] as const)(
    'shows server field errors on the %s form',
    async (kind) => {
      const { default: UpdateProfile } = await import('@/components/profile/UpdateProfile');
      const { default: UpdatePassword } = await import('@/components/profile/UpdatePassword');
      const field = kind === 'profile' ? 'username' : 'password';
      fetchMock.mockResolvedValueOnce(
        answer({ message: 'Validation failed', items: { [field]: ['is too long'] } }, 422),
      );
      const { container } = render(kind === 'profile' ? <UpdateProfile /> : <UpdatePassword />, {
        wrapper: wrapperWithUser(),
      });
      if (kind === 'password') {
        typeCurrentPassword();
        fireEvent.click(screen.getByRole('button', { name: 'generate' }));
      }
      submitForm(container);
      expect(
        await screen.findByText((text) => text.startsWith(`fieldValidation.${field}.tooLong`)),
      ).toBeInTheDocument();
      expect(helperMock.showToast).not.toHaveBeenCalled();
    },
  );

  it('asks for the current password only while the email is a different one', async () => {
    const { default: UpdateProfile } = await import('@/components/profile/UpdateProfile');
    const update = vi.fn();
    const { container } = render(<UpdateProfile />, { wrapper: wrapperWithUser(update) });
    const typeEmail = (value: string) =>
      fireEvent.change(screen.getByPlaceholderText('emailPlaceholder'), {
        target: { name: 'email', value },
      });
    expect(screen.queryByLabelText('currentPassword')).toBeNull();
    typeEmail(' SAM@example.com ');
    expect(screen.queryByLabelText('currentPassword')).toBeNull();

    typeEmail('new@example.com');
    submitForm(container);
    expect(await screen.findByText('fieldValidation.current_password.required')).toBeVisible();
    expect(fetchMock).not.toHaveBeenCalled();

    typeCurrentPassword();
    submitForm(container);
    await waitFor(() => expect(update).toHaveBeenCalled());
    expect(sentTo('/api/v1/user')).toEqual([
      {
        method: 'PATCH',
        body: {
          user: { username: 'sam', email: 'new@example.com' },
          current_password: 'Current123!',
        },
      },
    ]);
  });

  it.each(['profile', 'password'] as const)(
    'says a wrong current password under its field on the %s form and allows another try',
    async (kind) => {
      const { default: UpdateProfile } = await import('@/components/profile/UpdateProfile');
      const { default: UpdatePassword } = await import('@/components/profile/UpdatePassword');
      fetchMock.mockResolvedValueOnce(answer({ message: 'Invalid credentials.' }, 403));
      const update = vi.fn();
      const { container } = render(kind === 'profile' ? <UpdateProfile /> : <UpdatePassword />, {
        wrapper: wrapperWithUser(update),
      });
      if (kind === 'profile')
        fireEvent.change(screen.getByPlaceholderText('emailPlaceholder'), {
          target: { name: 'email', value: 'new@example.com' },
        });
      else fireEvent.click(screen.getByRole('button', { name: 'generate' }));
      typeCurrentPassword('Wrong123!');
      submitForm(container);
      expect(
        await screen.findByText((text) =>
          text.startsWith('fieldValidation.current_password.invalid'),
        ),
      ).toBeInTheDocument();
      expect(helperMock.showToast).not.toHaveBeenCalled();
      expect(update).not.toHaveBeenCalled();
      typeCurrentPassword();
      submitForm(container);
      await waitFor(() => expect(update).toHaveBeenCalled());
    },
  );

  it('renders no profile form without a signed-in user', async () => {
    const { default: UpdateProfile } = await import('@/components/profile/UpdateProfile');
    const { container } = render(
      <userContext.Provider value={{ data: null } as never}>
        <UpdateProfile />
      </userContext.Provider>,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
