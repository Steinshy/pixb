'use client';

import { useContext, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { MenuContent } from '@/components/ui/MenuContent';
import { LogOut, Settings } from 'lucide-react';
import UserContext from '@/lib/contexts/UserContext';
import { showToast } from '@/lib/utils/helpers';
import { shelfApi } from './api';
import { AccountPreferences } from './Preferences';

export function AccountMenu({
  username,
  demo = false,
}: {
  username: string;
  /** A shared demo account: only its preferences, which phones keep in this menu. */
  demo?: boolean;
}) {
  const t = useTranslations('shelf');
  const router = useRouter();
  const { data } = useContext(UserContext);
  const name = data?.attributes.username || username;
  const avatar = data?.attributes.avatar.small || '';
  const [failedAvatar, setFailedAvatar] = useState<string | null>(null);

  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          className="avatar account-trigger"
          aria-label={t('account')}
          data-demo={demo || undefined}
        >
          {avatar && failedAvatar !== avatar ? (
            // Signed avatar URLs use the existing local avatar endpoint.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={avatar} alt="" onError={() => setFailedAvatar(avatar)} />
          ) : (
            name.slice(0, 1).toUpperCase()
          )}
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <MenuContent
          className="library-sort-menu account-menu staggered-menu"
          align="end"
          sideOffset={12}
          collisionPadding={12}
        >
          <AccountPreferences />
          {!demo && (
            <DropdownMenu.Item asChild>
              <Link href="/settings" className="library-sort-option">
                <span className="menu-option-label">
                  <Settings size={15} aria-hidden="true" />
                  <span className="menu-option-text">{t('settings')}</span>
                </span>
              </Link>
            </DropdownMenu.Item>
          )}
          {!demo && (
            <DropdownMenu.Item asChild>
              <button
                className="library-sort-option"
                onClick={async () => {
                  try {
                    await shelfApi('/auth/logout', { method: 'POST' });
                  } catch {
                    showToast(t('requestFailed'), 'danger');
                    return;
                  }
                  router.replace('/login');
                  router.refresh();
                }}
              >
                <span className="menu-option-label">
                  <LogOut size={15} aria-hidden="true" />
                  <span className="menu-option-text">{t('logout')}</span>
                </span>
              </button>
            </DropdownMenu.Item>
          )}
        </MenuContent>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
