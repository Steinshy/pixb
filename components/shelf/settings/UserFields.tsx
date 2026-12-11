'use client';
import { useTranslations } from 'next-intl';
import { Check, ChevronDown } from 'lucide-react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { MenuContent } from '@/components/ui/MenuContent';
import { NumberInput } from '@/components/ui/NumberInput';
import { PasswordFields } from '@/components/ui/PasswordField';
import { Input } from '@/components/ui/primitives';
import { USERNAME_MAX, USERNAME_MIN } from '@/lib/utils/validationPatterns';
import type { Item, UserAttributes } from './types';

export function UserFields({
  editing,
  busy,
  role,
  onRoleChange,
  fieldErrors,
  onPasswordChange,
}: {
  editing: Item<UserAttributes> | null;
  busy: boolean;
  role: string;
  onRoleChange: (value: string) => void;
  fieldErrors: Record<string, string>;
  onPasswordChange: () => void;
}) {
  const t = useTranslations('shelf');
  const fieldProps = (name: string) => ({
    id: `settings-user-${name}`,
    'aria-invalid': !!fieldErrors[name] || undefined,
    'aria-describedby': fieldErrors[name] ? `settings-user-${name}-error` : undefined,
  });
  const fieldHint = (name: string) =>
    fieldErrors[name] ? (
      <span className="form-field-error" id={`settings-user-${name}-error`}>
        {fieldErrors[name]}
      </span>
    ) : null;
  return (
    <>
      <div className="auth-field">
        <Input
          label={t('username')}
          name="username"
          {...fieldProps('username')}
          required
          defaultValue={editing?.attributes.username}
          minLength={USERNAME_MIN}
          maxLength={USERNAME_MAX}
        />
        {fieldHint('username')}
      </div>
      <div className="auth-field">
        <Input
          label={t('email')}
          name="email"
          {...fieldProps('email')}
          type="email"
          required
          defaultValue={editing?.attributes.email}
        />
        {fieldHint('email')}
      </div>
      <PasswordFields
        idPrefix="settings-user"
        passwordLabel={t('password')}
        confirmationLabel={t('confirmPassword')}
        required={!editing}
        disabled={busy}
        errors={fieldErrors}
        onValuesChange={onPasswordChange}
      />
      <div className="auth-field">
        <NumberInput
          label={t('quota')}
          name="quota"
          {...fieldProps('quota')}
          min={1}
          step={1}
          max={2147483647}
          placeholder={t('noStorageLimit')}
          defaultValue={editing?.attributes.quotaLimit || ''}
        />
        {fieldHint('quota')}
        <small>{t('quotaHint')}</small>
      </div>
      <div className="auth-field">
        <label htmlFor="settings-user-role">{t('role')}</label>
        <input type="hidden" name="role" value={role} />
        <DropdownMenu.Root modal={false}>
          <DropdownMenu.Trigger asChild>
            <button
              type="button"
              className="settings-role-trigger pixb-field-control"
              {...fieldProps('role')}
              disabled={busy}
            >
              <span>{t(`role_${role}`)}</span>
              <ChevronDown size={16} aria-hidden="true" />
            </button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <MenuContent
              className="library-sort-menu settings-role-menu"
              onEscapeKeyDown={(event) => event.stopPropagation()}
              align="start"
              sideOffset={6}
              collisionPadding={12}
            >
              <DropdownMenu.RadioGroup
                value={role}
                aria-label={t('role')}
                onValueChange={onRoleChange}
              >
                {['user', 'admin'].map((value) => (
                  <DropdownMenu.RadioItem className="library-sort-option" key={value} value={value}>
                    <span>{t(`role_${value}`)}</span>
                    <DropdownMenu.ItemIndicator>
                      <Check size={16} aria-hidden="true" />
                    </DropdownMenu.ItemIndicator>
                  </DropdownMenu.RadioItem>
                ))}
              </DropdownMenu.RadioGroup>
            </MenuContent>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
        {fieldHint('role')}
      </div>
    </>
  );
}
