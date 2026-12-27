// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import type { SecuritySettingsState } from '@/components/profile/useSecuritySettings';
import userContext from '@/lib/contexts/UserContext';
import type { UserContextType } from '@/types';
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/components/ui/primitives', () => ({
  Modal: ({
    children,
    isOpen,
    onOpenChange,
    mobilePresentation,
  }: {
    children: React.ReactNode;
    isOpen: boolean;
    onOpenChange?: (open: boolean) => void;
    mobilePresentation?: string;
  }) =>
    isOpen ? (
      <section role="dialog" data-mobile-presentation={mobilePresentation}>
        <button onClick={() => onOpenChange?.(false)}>dismiss</button>
        {children}
      </section>
    ) : null,
  ModalContent: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  ModalBody: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  ModalHeader: ({ children }: { children: React.ReactNode }) => <h2>{children}</h2>,
  ModalFooter: ({ children }: { children: React.ReactNode }) => <footer>{children}</footer>,
  Button: ({
    children,
    onPress,
    isDisabled,
    isLoading,
    color: _color,
    startContent: _startContent,
    isIconOnly: _isIconOnly,
    ...props
  }: Omit<React.ComponentProps<'button'>, 'color'> & {
    onPress?: () => void;
    isDisabled?: boolean;
    isLoading?: boolean;
    color?: string;
    startContent?: React.ReactNode;
    isIconOnly?: boolean;
  }) => (
    <button type="button" {...props} disabled={isDisabled || isLoading} onClick={onPress}>
      {children}
    </button>
  ),
  Checkbox: ({
    children,
    isSelected,
    onValueChange,
  }: {
    children: React.ReactNode;
    isSelected: boolean;
    onValueChange: (value: boolean) => void;
  }) => (
    <label>
      <input
        type="checkbox"
        checked={isSelected}
        onChange={(e) => onValueChange(e.target.checked)}
      />
      {children}
    </label>
  ),
}));
vi.mock('@/components/ui/EnhancedInput', () => ({
  default: ({
    placeholder,
    value,
    onChange,
    errorMessage,
  }: {
    placeholder: string;
    value: string;
    onChange: React.ChangeEventHandler<HTMLInputElement>;
    errorMessage?: string;
  }) => (
    <label>
      {placeholder}
      <input placeholder={placeholder} value={value} onChange={onChange} />
      {errorMessage}
    </label>
  ),
}));
vi.mock('@/components/ui/PasswordField', () => ({
  PasswordField: ({
    label,
    value,
    onChange,
  }: {
    label: string;
    value: string;
    onChange: React.ChangeEventHandler<HTMLInputElement>;
  }) => (
    <label>
      {label}
      <input type="password" value={value} onChange={onChange} />
    </label>
  ),
}));
import { SecuritySettingsModals } from '@/components/profile/SecuritySettingsModals';
function stateFixture() {
  const disclosure = () => ({
    isOpen: true,
    onOpenChange: vi.fn(),
    onOpen: vi.fn(),
    onClose: vi.fn(),
  });
  return {
    setupModal: disclosure(),
    recoveryModal: disclosure(),
    regenModal: disclosure(),
    disableModal: disclosure(),
    passkeyModal: disclosure(),
    totpUri: 'otpauth://totp/PixB?secret=ABC',
    totpSecret: 'ABC',
    totpCode: '123456',
    disableCode: '654321',
    recoveryCodes: ['first-code', 'second-code'],
    codesSaved: false,
    codesCopied: false,
    secretCopied: false,
    regenTotpCode: '123456',
    passkeyName: 'Laptop',
    passkeyPassword: 'Current123!',
    passkeyPasswordError: '',
    totpError: 'bad setup',
    disableError: 'bad disable',
    regenError: 'bad regen',
    totpSubmitting: false,
    regenSubmitting: false,
    disableSubmitting: false,
    passkeySubmitting: false,
    setTotpCode: vi.fn(),
    setTotpError: vi.fn(),
    setRegenTotpCode: vi.fn(),
    setRegenError: vi.fn(),
    setDisableCode: vi.fn(),
    setDisableError: vi.fn(),
    setPasskeyName: vi.fn(),
    setPasskeyPassword: vi.fn(),
    setPasskeyPasswordError: vi.fn(),
    setCodesSaved: vi.fn(),
    copySecret: vi.fn(),
    copyRecoveryCodes: vi.fn(),
    downloadRecoveryCodes: vi.fn(),
    handleVerifyTotp: vi.fn(),
    handleRegenerateCodes: vi.fn(),
    handleDisableTotp: vi.fn(),
    handleAddPasskey: vi.fn(),
  };
}
function modal(title: string) {
  return within(screen.getByRole('heading', { name: title }).closest('section')!);
}
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
it('renders and updates the authenticator QR locally without a remote image', () => {
  const state = stateFixture();
  const { rerender, container } = render(
    <SecuritySettingsModals state={state as unknown as SecuritySettingsState} />,
  );
  const qr = screen.getByRole('img', { name: 'totpQrCodeAlt' });
  const original = qr.innerHTML;
  rerender(
    <SecuritySettingsModals
      state={
        {
          ...state,
          totpUri: 'otpauth://totp/PixB?secret=DIFFERENT',
        } as unknown as SecuritySettingsState
      }
    />,
  );
  expect(qr.innerHTML).not.toBe(original);
  expect(qr.tagName.toLowerCase()).toBe('svg');
  expect(container.querySelector('img, image, [style*="url("]')).toBeNull();
});
it('shows setup and recovery data, forwards edits and actions, and clears displayed errors on editing', () => {
  const state = stateFixture();
  render(<SecuritySettingsModals state={state as unknown as SecuritySettingsState} />);
  expect(screen.getAllByRole('dialog')).toHaveLength(5);
  for (const dialog of screen.getAllByRole('dialog')) {
    expect(dialog).toHaveAttribute('data-mobile-presentation', 'sheet');
  }
  const setup = modal('setupTotp'),
    recovery = modal('recoveryCodes'),
    regen = modal('regenerateCodes'),
    disable = modal('disableTotp'),
    passkey = modal('addPasskeyTitle');
  const qr = setup.getByRole('img', { name: 'totpQrCodeAlt' });
  expect(qr.tagName.toLowerCase()).toBe('svg');
  expect(qr.querySelector('path')).not.toBeNull();
  expect(qr.querySelector('image')).toBeNull();
  expect(qr).not.toHaveAttribute('src');
  expect(qr).not.toHaveAttribute('style');
  expect(setup.getByText('ABC')).toBeInTheDocument();
  fireEvent.click(setup.getByRole('button', { name: 'copy' }));
  expect(state.copySecret).toHaveBeenCalled();
  fireEvent.change(setup.getByRole('textbox'), { target: { value: '777777' } });
  expect(state.setTotpCode).toHaveBeenCalledWith('777777');
  expect(state.setTotpError).toHaveBeenCalledWith('');
  fireEvent.click(setup.getByText('verifyAndEnable'));
  expect(state.handleVerifyTotp).toHaveBeenCalled();
  fireEvent.click(setup.getByText('cancel'));
  expect(state.setupModal.onClose).toHaveBeenCalled();
  expect(recovery.getByText('first-code')).toBeInTheDocument();
  fireEvent.click(recovery.getByText('copyCodes'));
  fireEvent.click(recovery.getByText('downloadCodes'));
  fireEvent.click(recovery.getByRole('checkbox'));
  expect(state.copyRecoveryCodes).toHaveBeenCalled();
  expect(state.downloadRecoveryCodes).toHaveBeenCalled();
  expect(state.setCodesSaved).toHaveBeenCalledWith(true);
  // The password alone must not renew them.
  expect(regen.queryByLabelText(/password/i)).toBeNull();
  fireEvent.change(regen.getByRole('textbox'), { target: { value: '111111' } });
  expect(state.setRegenTotpCode).toHaveBeenCalledWith('111111');
  expect(state.setRegenError).toHaveBeenCalledWith('');
  fireEvent.click(regen.getByRole('button', { name: 'create' }));
  expect(state.handleRegenerateCodes).toHaveBeenCalled();
  fireEvent.click(regen.getByText('cancel'));
  expect(state.regenModal.onClose).toHaveBeenCalled();
  fireEvent.change(disable.getByRole('textbox'), { target: { value: '222222' } });
  expect(state.setDisableCode).toHaveBeenCalledWith('222222');
  expect(state.setDisableError).toHaveBeenCalledWith('');
  fireEvent.click(disable.getByText('disable'));
  expect(state.handleDisableTotp).toHaveBeenCalled();
  fireEvent.click(disable.getByText('cancel'));
  expect(state.disableModal.onClose).toHaveBeenCalled();
  fireEvent.change(passkey.getByRole('textbox'), { target: { value: 'Phone' } });
  expect(state.setPasskeyName).toHaveBeenCalledWith('Phone');
  fireEvent.change(passkey.getByLabelText('currentPassword'), { target: { value: 'Other123!' } });
  expect(state.setPasskeyPassword).toHaveBeenCalledWith('Other123!');
  fireEvent.click(passkey.getByText('add'));
  expect(state.handleAddPasskey).toHaveBeenCalled();
  fireEvent.click(passkey.getByText('cancel'));
  expect(state.passkeyModal.onClose).toHaveBeenCalled();
});
it('keeps each password in a form that names the account and submits it', () => {
  const state = stateFixture();
  render(
    <userContext.Provider
      value={{ data: { id: 'u1', attributes: { username: 'sam' } } } as unknown as UserContextType}
    >
      <SecuritySettingsModals state={state as unknown as SecuritySettingsState} />
    </userContext.Provider>,
  );
  const { form } = modal('addPasskeyTitle').getByLabelText<HTMLInputElement>('currentPassword');
  const username = form?.querySelector('input[autocomplete="username"]');
  expect(username).toHaveValue('sam');
  expect(username).not.toBeVisible();
  expect(fireEvent.submit(form!)).toBe(false);
  expect(state.handleAddPasskey).toHaveBeenCalledTimes(1);
});
it.each([
  ['regenerateCodes', 'create', 'regenTotpCode', 'handleRegenerateCodes'],
  ['disableTotp', 'disable', 'disableCode', 'handleDisableTotp'],
] as const)('sends the code of %s with Enter', async (title, submit, code, action) => {
  const state = stateFixture();
  const show = (value: string) => (
    <SecuritySettingsModals
      state={{ ...state, [code]: value } as unknown as SecuritySettingsState}
    />
  );
  const { rerender } = render(show('12345'));
  const field = modal(title).getByRole<HTMLInputElement>('textbox');
  const button = modal(title).getByRole<HTMLButtonElement>('button', { name: submit });
  // The browser ignores Enter while the button of the same form is off.
  expect(button.form).toBe(field.form);
  expect(button).toBeDisabled();
  rerender(show('123456'));
  expect(button).toBeEnabled();
  await userEvent.type(field, '{Enter}');
  expect(state[action]).toHaveBeenCalledTimes(1);
});
it('validates incomplete fields and does not clear absent errors', () => {
  const state = {
    ...stateFixture(),
    totpCode: '123',
    disableCode: '',
    regenTotpCode: '123',
    passkeyName: '  ',
    totpError: '',
    disableError: '',
    regenError: '',
    secretCopied: true,
    codesCopied: true,
  };
  render(<SecuritySettingsModals state={state as unknown as SecuritySettingsState} />);
  expect(modal('setupTotp').getByText('verifyAndEnable')).toBeDisabled();
  expect(modal('disableTotp').getByText('disable')).toBeDisabled();
  expect(modal('regenerateCodes').getByRole('button', { name: 'create' })).toBeDisabled();
  expect(modal('addPasskeyTitle').getByText('add')).toBeDisabled();
  expect(modal('recoveryCodes').getByText('copied')).toBeInTheDocument();
  for (const title of ['setupTotp', 'disableTotp', 'regenerateCodes'])
    fireEvent.change(modal(title).getByRole('textbox'), { target: { value: 'changed' } });
  expect(state.setTotpError).not.toHaveBeenCalled();
  expect(state.setDisableError).not.toHaveBeenCalled();
  expect(state.setRegenError).not.toHaveBeenCalled();
});
it('keeps recovery codes visible until saving is acknowledged and Done is pressed', () => {
  const state = stateFixture();
  function RecoveryFlow() {
    const [isOpen, setIsOpen] = React.useState(true);
    const [codesSaved, setCodesSaved] = React.useState(false);
    return (
      <SecuritySettingsModals
        state={
          {
            ...state,
            codesSaved,
            setCodesSaved,
            recoveryModal: {
              ...state.recoveryModal,
              isOpen,
              onClose: () => setIsOpen(false),
              onOpenChange: (open = false) => setIsOpen(open),
            },
          } as unknown as SecuritySettingsState
        }
      />
    );
  }
  render(<RecoveryFlow />);
  const recovery = modal('recoveryCodes');
  const done = recovery.getByRole('button', { name: 'done' });
  const acknowledgement = recovery.getByRole('checkbox', { name: 'codesSavedConfirm' });
  expect(done).toBeDisabled();
  fireEvent.click(recovery.getByText('dismiss'));
  fireEvent.click(done);
  expect(recovery.getByText('first-code')).toBeVisible();
  fireEvent.click(acknowledgement);
  expect(done).toBeEnabled();
  fireEvent.click(acknowledgement);
  expect(done).toBeDisabled();
  fireEvent.click(acknowledgement);
  fireEvent.click(done);
  expect(screen.queryByRole('heading', { name: 'recoveryCodes' })).not.toBeInTheDocument();
});

it('forwards dismissal for the other security dialogs', () => {
  const state = stateFixture();
  render(<SecuritySettingsModals state={state as unknown as SecuritySettingsState} />);
  for (const title of ['setupTotp', 'regenerateCodes', 'disableTotp', 'addPasskeyTitle'])
    fireEvent.click(modal(title).getByText('dismiss'));
  expect(state.setupModal.onOpenChange).toHaveBeenCalledWith(false);
  expect(state.regenModal.onOpenChange).toHaveBeenCalledWith(false);
  expect(state.disableModal.onOpenChange).toHaveBeenCalledWith(false);
  expect(state.passkeyModal.onOpenChange).toHaveBeenCalledWith(false);
});
it('forgets a wrong password for a passkey as soon as it is typed again', () => {
  const state = { ...stateFixture(), passkeyPasswordError: 'Wrong password' };
  render(
    <userContext.Provider value={{ user: null } as unknown as UserContextType}>
      <SecuritySettingsModals state={state as unknown as SecuritySettingsState} />
    </userContext.Provider>,
  );
  const passkey = within(
    screen.getByRole('heading', { name: 'addPasskeyTitle' }).closest('section')!,
  );
  fireEvent.change(passkey.getByLabelText('currentPassword'), { target: { value: 'Other123!' } });
  expect(state.setPasskeyPasswordError).toHaveBeenCalledWith('');
});
