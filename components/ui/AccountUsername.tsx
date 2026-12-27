'use client';
import { useContext } from 'react';
import userContext from '@/lib/contexts/UserContext';

/** Tells password managers which account a password form is for, without showing a field. */
export function AccountUsername() {
  const { data } = useContext(userContext);
  return (
    <input
      type="text"
      autoComplete="username"
      value={data?.attributes.username ?? ''}
      readOnly
      hidden
    />
  );
}
