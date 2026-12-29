import { expect, it } from 'vitest';
import { defaultUsername, username } from '@/domain/profile';

it('uses the Google local part without normalizing case, periods or plus tags', () => {
  expect(defaultUsername('  Alice.Example+studio@gmail.com ', 'uid')).toBe('Alice.Example+studio');
  expect(defaultUsername('小林@example.test', 'uid')).toBe('小林');
  for (const address of [null, '', 'malformed', '@example.test', 'name@'])
    expect(defaultUsername(address, 'uid')).toBe('uid');
});

it('trims the ends, allows multilingual names and counts Unicode characters', () => {
  expect(username.parse('  🐈 小林 玲  ')).toBe('🐈 小林 玲');
  expect(username.parse('🪴'.repeat(80))).toBe('🪴'.repeat(80));
  for (const value of ['', '　  ', '\u200b', 'A\nB', 'A\u0000B', 'A'.repeat(81)])
    expect(username.safeParse(value).success).toBe(false);
});
