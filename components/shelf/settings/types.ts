import type { InstanceSettings } from '@/lib/server/instance';

export type Section = 'account' | 'security' | 'sessions' | 'api' | 'import' | 'instance' | 'users';
export const ACCOUNT_SECTIONS: readonly Section[] = [
  'account',
  'security',
  'sessions',
  'api',
  'import',
];
export const ADMIN_SECTIONS: readonly Section[] = [...ACCOUNT_SECTIONS, 'instance', 'users'];
/** A demo takes no files, so there is nothing to import. */
export const DEMO_SECTIONS: readonly Section[] = ADMIN_SECTIONS.filter((item) => item !== 'import');
export type Item<T> = { id: string; attributes: T };
export type KeyAttributes = {
  name: string;
  scopes: string[];
  expiresAt: string;
  neverExpires?: boolean;
};
export type SessionAttributes = {
  userAgent: string;
  ipAddress: string;
  isCurrent: boolean;
  createdAt: string;
  readableLastActivityAt: string;
  lastActivityAt?: string;
};
export type UserAttributes = { username: string; email: string; role: string; quotaLimit: number };
export type InstanceResponse = { settings: InstanceSettings };
export type Mail = {
  host: string;
  port: number;
  user: string;
  from: string;
  secure: boolean;
  pass?: string;
};
export type InstanceData = { settings: InstanceSettings; mail: Mail };
type Values = Record<string, FormDataEntryValue>;
export type SubmitForm = (
  e: React.FormEvent<HTMLFormElement>,
  task: (values: Values) => Promise<void>,
  validate?: (values: Values) => Record<string, string>,
) => Promise<void>;
export type RemoveItem = (url: string, warning: string, name: string) => void;
