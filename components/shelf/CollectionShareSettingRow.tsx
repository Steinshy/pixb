import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

export function CollectionShareSettingRow({
  icon: Icon,
  label,
  description,
  control,
  children,
}: {
  icon: LucideIcon;
  label: string;
  description: string;
  control: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="collection-share-setting-row">
      <span className="collection-share-setting-icon" aria-hidden="true">
        <Icon size={18} strokeWidth={1.75} />
      </span>
      <div className="collection-share-setting-copy">
        <strong>{label}</strong>
        <p>{description}</p>
      </div>
      <div className="collection-share-setting-control">{control}</div>
      {children && <div className="collection-share-setting-details">{children}</div>}
    </div>
  );
}
