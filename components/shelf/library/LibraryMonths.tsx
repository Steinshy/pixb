import { Fragment, useEffect, useState } from 'react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { CalendarDays, Check } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { LoadingMark } from '@/components/ui/LoadingMark';
import { MenuContent } from '@/components/ui/MenuContent';
import { monthLabel } from '@/lib/utils/months';
import type { LibraryMonth } from '@/types/library';
import { shelfApi } from '../api';
import { LibraryMenuTrigger } from './LibraryMenuTrigger';

const ALL = 'all';

/** Starts the library at a month. The list has at most twelve entries a year, never one per file. */
export function LibraryMonths({
  filters,
  value,
  onChange,
}: {
  /** The query of the files on screen, so the months match them. */
  filters: string;
  value: string | null;
  onChange: (month: string | null) => void;
}) {
  const t = useTranslations('shelf');
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const [months, setMonths] = useState<LibraryMonth[] | null>(null);
  const [failed, setFailed] = useState(false);
  // Asked again each time the menu opens: uploads and deletes change the months.
  useEffect(() => {
    if (!open) return;
    let live = true;
    setFailed(false);
    shelfApi<{ months: LibraryMonth[] }>(`/api/v1/medias/months?${filters}`)
      .then((result) => {
        if (live) setMonths(result.months);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [open, filters]);
  const label = value ? monthLabel(value, locale) : t('allDates');
  return (
    <DropdownMenu.Root modal={false} open={open} onOpenChange={setOpen}>
      <DropdownMenu.Trigger asChild>
        <LibraryMenuTrigger
          icon={CalendarDays}
          label={label}
          aria-label={t('jumpToMonthWithValue', { value: label })}
          data-chosen={value !== null}
        />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <MenuContent
          className="library-sort-menu library-months-menu staggered-menu"
          align="end"
          sideOffset={6}
          collisionPadding={12}
        >
          {failed ? (
            <p className="library-months-status" role="alert">
              {t('requestFailed')}
            </p>
          ) : !months ? (
            <p className="library-months-status" role="status" aria-label={t('loading')}>
              <LoadingMark size={20} />
            </p>
          ) : (
            <DropdownMenu.RadioGroup
              value={value ?? ALL}
              aria-label={t('jumpToMonth')}
              onValueChange={(month) => onChange(month === ALL ? null : month)}
            >
              <MonthOption value={ALL} label={t('allDates')} />
              {months.map(({ month, count }, index) => {
                const year = month.slice(0, 4);
                return (
                  <Fragment key={month}>
                    {months[index - 1]?.month.slice(0, 4) !== year && (
                      <DropdownMenu.Label className="library-months-year">
                        {year}
                      </DropdownMenu.Label>
                    )}
                    <MonthOption
                      value={month}
                      label={monthLabel(month, locale, false)}
                      name={`${monthLabel(month, locale)}, ${t('count', { count })}`}
                      count={count}
                    />
                  </Fragment>
                );
              })}
            </DropdownMenu.RadioGroup>
          )}
        </MenuContent>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

function MonthOption({
  value,
  label,
  name,
  count,
}: {
  value: string;
  label: string;
  name?: string;
  count?: number;
}) {
  return (
    <DropdownMenu.RadioItem
      className="library-sort-option"
      value={value}
      aria-label={name}
      textValue={label}
    >
      <span className="menu-option-label">
        <span className="menu-option-text">{label}</span>
      </span>
      <span className="library-months-end">
        <DropdownMenu.ItemIndicator>
          <Check size={15} aria-hidden="true" />
        </DropdownMenu.ItemIndicator>
        {count !== undefined && <span className="library-months-count">{count}</span>}
      </span>
    </DropdownMenu.RadioItem>
  );
}
