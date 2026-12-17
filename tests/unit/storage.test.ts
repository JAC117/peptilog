import { describe, expect, it } from 'vitest';
import { userFilenameSlug } from '../../src/utils/storage';

describe('userFilenameSlug', () => {
  it.each([
    [undefined, ''],
    ['', ''],
    ['Jo Smith!', '-jo-smith'],
    ['  --Alex--  ', '-alex'],
    ['ü', ''],
  ])('%j -> %j', (input, expected) => {
    expect(userFilenameSlug(input)).toBe(expected);
  });

  it('always yields a name accepted by the add-on download endpoint', () => {
    const name = `pepilog${userFilenameSlug('Zoë & Co. (test)')}-logs-2026-12-16.csv`;
    expect(name).toMatch(/^[a-zA-Z0-9._-]{1,120}\.(json|csv|ics)$/);
  });
});
