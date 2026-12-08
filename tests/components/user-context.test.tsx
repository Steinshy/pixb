// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { useContext } from 'react';
import { expect, it } from 'vitest';

import UserContext from '@/lib/contexts/UserContext';

it('treats components rendered outside the user provider as signed out with inert actions', () => {
  const { result } = renderHook(() => useContext(UserContext));
  expect(result.current.data).toBeNull();
  expect(result.current.isLogged()).toBe(false);
  expect(() => {
    result.current.update({} as never);
    result.current.clear();
    result.current.logout();
  }).not.toThrow();
});
