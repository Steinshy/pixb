'use client';
import { useTranslations } from 'next-intl';
import { Check, ChevronDown } from 'lucide-react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { MenuContent } from '@/components/ui/MenuContent';
import { Checkbox, Input } from '@/components/ui/primitives';

const EXPIRATIONS = ['day1', 'day7', 'day30', 'day365', 'never'];
const SCOPES = ['read', 'write', 'delete'];

export function KeyFields({
  busy,
  expiration,
  onExpirationChange,
  scopes,
  onScopesChange,
}: {
  busy: boolean;
  expiration: string;
  onExpirationChange: (value: string) => void;
  scopes: string[];
  onScopesChange: (scopes: string[]) => void;
}) {
  const t = useTranslations('shelf');
  return (
    <>
      <Input label={t('keyName')} name="name" required maxLength={20} />
      <div className="auth-field">
        <label htmlFor="settings-key-expiration">{t('expiration')}</label>
        <input type="hidden" name="expiration" value={expiration} />
        <DropdownMenu.Root modal={false}>
          <DropdownMenu.Trigger asChild>
            <button
              id="settings-key-expiration"
              type="button"
              className="settings-role-trigger pixb-field-control"
              disabled={busy}
            >
              <span>{t(EXPIRATIONS[Number(expiration)])}</span>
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
                value={expiration}
                aria-label={t('expiration')}
                onValueChange={onExpirationChange}
              >
                {EXPIRATIONS.map((key, i) => (
                  <DropdownMenu.RadioItem
                    className="library-sort-option"
                    key={key}
                    value={String(i)}
                  >
                    <span>{t(key)}</span>
                    <DropdownMenu.ItemIndicator>
                      <Check size={16} aria-hidden="true" />
                    </DropdownMenu.ItemIndicator>
                  </DropdownMenu.RadioItem>
                ))}
              </DropdownMenu.RadioGroup>
            </MenuContent>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      </div>
      <fieldset
        className="key-permissions"
        aria-describedby={scopes.length === 0 ? 'key-scopes-help' : undefined}
      >
        <legend>{t('scopes')}</legend>
        {SCOPES.map((scope) => (
          <Checkbox
            className="key-permission"
            key={scope}
            isSelected={scopes.includes(scope)}
            onValueChange={(checked) =>
              onScopesChange(checked ? [...scopes, scope] : scopes.filter((s) => s !== scope))
            }
          >
            {t(`scope_${scope}`)}
          </Checkbox>
        ))}
      </fieldset>
      {scopes.length === 0 && (
        <p id="key-scopes-help" className="settings-hint" role="status">
          {t('keyPermissionsRequired')}
        </p>
      )}
    </>
  );
}
