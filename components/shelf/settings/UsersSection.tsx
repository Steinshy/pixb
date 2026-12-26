'use client';
import { useTranslations } from 'next-intl';
import { Pencil, Plus, Trash2, Users } from 'lucide-react';
import { LoadingMark } from '@/components/ui/LoadingMark';
import { ActionButton, IconButton } from '@/components/ui/ShelfButtons';
import type { Item, RemoveItem, UserAttributes } from './types';

export function UsersSection({
  users,
  currentUserId,
  busy,
  removing,
  onCreate,
  onEdit,
  onRemove,
}: {
  users: Item<UserAttributes>[];
  currentUserId?: string;
  busy: boolean;
  removing: string | null;
  onCreate: () => void;
  onEdit: (item: Item<UserAttributes>) => void;
  onRemove: RemoveItem;
}) {
  const t = useTranslations('shelf');
  return (
    <>
      <div className="settings-section-heading">
        <p className="settings-hint">{t('usersHint')}</p>
        <ActionButton onClick={onCreate}>
          <Plus size={15} />
          {t('createUser')}
        </ActionButton>
      </div>
      <div className="settings-list">
        {users.map((item) => (
          <div className="settings-row" key={item.id}>
            <span className="settings-user-icon">
              <Users size={19} aria-hidden="true" />
            </span>
            <div className="settings-row-copy">
              <strong>{item.attributes.username}</strong>
              <small>{item.attributes.email}</small>
              <small>
                {t('role_' + item.attributes.role)} ·{' '}
                {item.attributes.quotaLimit === 0
                  ? t('noStorageLimit')
                  : t('userQuota', { amount: item.attributes.quotaLimit })}
              </small>
            </div>
            <div className="settings-row-actions">
              <IconButton aria-label={t('editUser')} onClick={() => onEdit(item)}>
                <Pencil size={15} />
              </IconButton>
              {item.id !== currentUserId && (
                <IconButton
                  className="danger-button"
                  aria-label={t('deleteUser')}
                  aria-busy={removing === `/api/v1/users/${item.id}/delete` || undefined}
                  disabled={busy}
                  onClick={() =>
                    void onRemove(
                      `/api/v1/users/${item.id}/delete`,
                      'deleteUserWarning',
                      item.attributes.username,
                    )
                  }
                >
                  {removing === `/api/v1/users/${item.id}/delete` ? (
                    <LoadingMark size={18} />
                  ) : (
                    <Trash2 size={15} />
                  )}
                </IconButton>
              )}
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
