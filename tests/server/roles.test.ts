import { describe, expect, it } from 'vitest';

import { isAdmin, parseRoleValue, roleToString } from '@/lib/server/roles';

describe('roles', () => {
  it.each([
    [undefined, null],
    [null, null],
    [1, 1],
    [1.5, null],
    [' admin ', 1],
    ['user', 0],
    ['2', 2],
    ['owner', null],
    [true, null],
  ])('parses %j as role %j', (input, expected) => {
    expect(parseRoleValue(input)).toBe(expected);
  });

  it('names and recognises roles', () => {
    expect(roleToString(1)).toBe('admin');
    expect(roleToString(0)).toBe('user');
    expect(isAdmin(1)).toBe(true);
    expect(isAdmin(0)).toBe(false);
  });
});
