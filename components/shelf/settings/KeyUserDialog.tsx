'use client';
import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { LoadingMark } from '@/components/ui/LoadingMark';
import { FormError } from '@/components/ui/FormError';
import { Button } from '@/components/ui/primitives';
import { ActionButton } from '@/components/ui/ShelfButtons';
import { validateAccountForm } from '@/lib/utils/accountValidation';
import { currentPasswordApi, shelfApi } from '../api';
import { ApiKeySecret } from '../ApiKeySecret';
import { Dialog } from '../Dialog';
import { KeyFields } from './KeyFields';
import { UserFields } from './UserFields';
import { useSettingsForm } from './useSettingsForm';
import type { Item, UserAttributes } from './types';

export type DialogTarget = { kind: 'key' } | { kind: 'user'; editing: Item<UserAttributes> | null };

// The create-key and create/edit-user dialog; it mounts fresh each time it opens.
export function KeyUserDialog({
  target,
  onClose,
  onKeyCreated,
  onUserSaved,
}: {
  target: DialogTarget;
  onClose: () => void;
  onKeyCreated: () => void;
  onUserSaved: () => void;
}) {
  const t = useTranslations('shelf'),
    tc = useTranslations('common'),
    tv = useTranslations('validation');
  const editing = target.kind === 'user' ? target.editing : null;
  const [error, setError] = useState(''),
    [secret, setSecret] = useState<string | null>(null),
    [scopes, setScopes] = useState(['read', 'write']),
    [keyExpiration, setKeyExpiration] = useState('2'),
    [userRole, setUserRole] = useState(editing?.attributes.role ?? 'user');
  const { busy, attempt, fieldErrors, setFieldErrors, submit } = useSettingsForm(setError);
  const clearFieldErrors = (names: string[]) => {
    const remaining = { ...fieldErrors };
    names.forEach((name) => delete remaining[name]);
    setFieldErrors(remaining);
    if (!Object.keys(remaining).length) setError('');
  };
  const createKey = async (values: Record<string, FormDataEntryValue>) => {
    const r = await currentPasswordApi<{ encoded_token: string }>('/api/v1/api_keys', 'POST', {
      api_key: { name: values.name, expiration: Number(values.expiration), scopes },
      current_password: values.current_password,
    });
    setSecret(r.encoded_token);
    onKeyCreated();
  };
  const saveUser = async (values: Record<string, FormDataEntryValue>) => {
    const payload: Record<string, unknown> = { ...values, quota: Number(values.quota) };
    if (editing && !values.password) {
      delete payload.password;
      delete payload.password_confirmation;
    }
    await shelfApi(editing ? `/api/v1/users/${editing.id}` : '/api/v1/users', {
      method: editing ? 'PATCH' : 'POST',
      body: JSON.stringify({ user: payload }),
    });
    onUserSaved();
  };
  const isKey = target.kind === 'key';
  return (
    <Dialog
      mobilePresentation="sheet"
      canClose={!busy}
      title={t(
        secret !== null ? 'copyKey' : isKey ? 'createKey' : editing ? 'editUser' : 'createUser',
      )}
      onClose={onClose}
    >
      {secret !== null ? (
        <ApiKeySecret secret={secret} onClose={onClose} />
      ) : (
        <form
          className="shelf-form dialog-layout-body"
          onSubmit={(e) => {
            if (isKey && scopes.length === 0) return e.preventDefault();
            void (isKey
              ? submit(e, createKey)
              : submit(e, saveUser, (values) => validateAccountForm(values, tv, !editing)));
          }}
          noValidate={!isKey}
          onChange={(event) => {
            // Only inputs in these forms emit change events.
            const input = event.target as unknown as HTMLInputElement;
            if (fieldErrors[input.name]) clearFieldErrors([input.name]);
          }}
        >
          <div className="dialog-scroll-body">
            {error && (
              <FormError message={error} key={attempt}>
                {Object.keys(fieldErrors).length > 0 && (
                  <ul>
                    {Object.entries(fieldErrors).map(([field, message]) => (
                      <li key={field}>
                        {!isKey ? (
                          <a
                            href={`#settings-user-${field}`}
                            onClick={() =>
                              document.getElementById(`settings-user-${field}`)?.focus()
                            }
                          >
                            {message}
                          </a>
                        ) : (
                          message
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </FormError>
            )}
            {isKey ? (
              <KeyFields
                busy={busy}
                expiration={keyExpiration}
                onExpirationChange={setKeyExpiration}
                scopes={scopes}
                onScopesChange={setScopes}
                passwordError={fieldErrors.current_password}
              />
            ) : (
              <UserFields
                editing={editing}
                busy={busy}
                role={userRole}
                onRoleChange={(value) => {
                  setUserRole(value);
                  clearFieldErrors(['role']);
                }}
                fieldErrors={fieldErrors}
                onPasswordChange={() =>
                  setFieldErrors((current) => {
                    const remaining = { ...current };
                    delete remaining.password;
                    delete remaining.password_confirmation;
                    return remaining;
                  })
                }
              />
            )}
          </div>
          <div className="dialog-actions">
            <Button isDisabled={busy} onPress={onClose}>
              {tc('cancel')}
            </Button>
            <ActionButton
              primary
              type="submit"
              disabled={busy || (isKey && scopes.length === 0)}
              aria-busy={busy || undefined}
            >
              {busy && <LoadingMark size={18} />}
              {tc(editing ? 'save' : 'create')}
            </ActionButton>
          </div>
        </form>
      )}
    </Dialog>
  );
}
