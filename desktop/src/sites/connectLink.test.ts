import { expect, it } from 'vitest';
import { parseConnectLink } from './connectLink';

it('reads a copied connect link', () => {
  expect(parseConnectLink('https://app.example/#connect?url=https%3A%2F%2Fsite.test%2Fblog&user=a%20b ')).toEqual({ url: 'https://site.test/blog', username: 'a b' });
});
it('ignores other text and bad addresses', () => {
  expect(parseConnectLink('https://site.test')).toBeNull();
  expect(parseConnectLink('#connect?url=javascript:alert(1)&user=x')).toBeNull();
});
