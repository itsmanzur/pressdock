import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** The test site written by e2e/site/setup.sh. */
export const site: { url: string; username: string; password: string } = JSON.parse(
  readFileSync(fileURLToPath(new URL('./.site.json', import.meta.url)), 'utf8'),
);

/** WordPress REST call as the test administrator, outside the app. */
export async function wp<T = any>(method: string, route: string, body?: unknown): Promise<T> {
  const [path, query] = route.split('?');
  const res = await fetch(`${site.url}/index.php?rest_route=${encodeURIComponent(path)}${query ? '&' + query : ''}`, {
    method,
    headers: {
      Authorization: 'Basic ' + Buffer.from(`${site.username}:${site.password}`).toString('base64'),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${route}: ${res.status} ${text.slice(0, 300)}`);
  return JSON.parse(text) as T;
}

export const createPost = (title: string) => wp<{ id: number }>('POST', '/wp/v2/posts', { title, status: 'draft' });
export const postTitle = async (id: number) => (await wp<{ title: { raw: string } }>('GET', `/wp/v2/posts/${id}?context=edit`)).title.raw;
export const setPostTitle = (id: number, title: string) => wp('POST', `/wp/v2/posts/${id}`, { title });
export const findPost = async (title: string) =>
  (await wp<{ id: number; title: { raw: string } }[]>('GET', `/wp/v2/posts?context=edit&status=any&search=${encodeURIComponent(title)}`)).find(
    (p) => p.title.raw === title,
  );
