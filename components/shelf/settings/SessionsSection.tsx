'use client';
import { useFormatter, useTranslations } from 'next-intl';
import { ChevronDown, Monitor } from 'lucide-react';
import { sessionDevice } from '@/lib/utils/sessionDevice';
import { LoadingMark } from '@/components/ui/LoadingMark';
import { MotionDetails } from '@/components/ui/MotionDetails';
import { ActionButton } from '@/components/ui/ShelfButtons';
import type { Item, RemoveItem, SessionAttributes } from './types';

export function SessionsSection({
  sessions,
  busy,
  removing,
  onRemove,
}: {
  sessions: Item<SessionAttributes>[];
  busy: boolean;
  removing: string | null;
  onRemove: RemoveItem;
}) {
  const t = useTranslations('shelf');
  const format = useFormatter();
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  function deviceLabel(attributes: SessionAttributes) {
    const device = sessionDevice(attributes.userAgent);
    return t('sessionDevice', {
      browser: device.browser || t('unknownBrowser'),
      system: device.system || t('unknownDevice'),
    });
  }
  const moment = (date: string) =>
    format.dateTime(new Date(date), { dateStyle: 'medium', timeStyle: 'short', timeZone });
  function deviceFacts(attributes: SessionAttributes) {
    const { browser, version, system } = sessionDevice(attributes.userAgent);
    // A device we can't name shows what it said about itself.
    const known = browser && system;
    return [
      ['sessionBrowser', known ? `${browser} ${version}`.trim() : attributes.userAgent],
      ['sessionSystem', known ? system : ''],
      ['sessionSignedIn', moment(attributes.createdAt)],
      [
        'sessionLastActive',
        attributes.lastActivityAt
          ? moment(attributes.lastActivityAt)
          : attributes.readableLastActivityAt,
      ],
    ].filter(([, value]) => value);
  }
  return (
    <div className="settings-list">
      <p className="settings-hint">{t('sessionsHint')}</p>
      {!sessions.length && <p>{t('emptySessions')}</p>}
      {sessions.map((session) => (
        <div className="settings-row settings-session-card" key={session.id}>
          <Monitor className="settings-device-icon" size={21} aria-hidden="true" />
          <div className="settings-row-copy">
            <strong>{deviceLabel(session.attributes)}</strong>
            <small>{session.attributes.ipAddress}</small>
          </div>
          {session.attributes.isCurrent ? (
            <span className="settings-badge">{t('sessionCurrent')}</span>
          ) : (
            <ActionButton
              disabled={busy}
              aria-busy={removing === `/api/v1/sessions/${session.id}` || undefined}
              onClick={() =>
                void onRemove(
                  `/api/v1/sessions/${session.id}`,
                  'sessionWarning',
                  deviceLabel(session.attributes),
                )
              }
            >
              {removing === `/api/v1/sessions/${session.id}` && <LoadingMark size={18} />}
              {t('revokeSession')}
            </ActionButton>
          )}
          <MotionDetails className="settings-device-details">
            <summary>
              {t('deviceDetails')}
              <ChevronDown size={16} aria-hidden="true" />
            </summary>
            <dl className="settings-device-facts">
              {deviceFacts(session.attributes).map(([label, value]) => (
                <div key={label}>
                  <dt>{t(label)}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          </MotionDetails>
        </div>
      ))}
    </div>
  );
}
