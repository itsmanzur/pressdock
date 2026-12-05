import { expect, test, type Page } from '@playwright/test';
import { createPost, findPost, postTitle, setPostTitle, site } from './site';

// One browser profile for the whole story: connect once, then sync, edit, resolve a conflict and undo.
test.describe.configure({ mode: 'serial' });

const run = Date.now().toString(36);
let page: Page;
let postId: number;
const title = (s: string) => `E2E ${run} ${s}`;

/** Close all toasts, so the next one we wait for is new. */
async function clearToasts() {
  const close = page.getByRole('log').getByRole('button', { name: 'Close' });
  while ((await close.count()) > 0) await close.first().click();
}

async function sync() {
  await clearToasts();
  await page.getByRole('banner').getByRole('button', { name: 'Sync', exact: true }).click();
  await expect(page.getByText(/^Sync done/)).toBeVisible();
}

async function openPosts() {
  await page.getByRole('button', { name: /^Posts/ }).first().click();
}

/** Open a record of the Posts grid by its title and return the title input of the form. */
async function openRecord(text: string) {
  await openPosts();
  await page.getByPlaceholder('Search…').fill(text);
  await page.getByTestId('grid-row').filter({ hasText: text }).getByRole('button', { name: 'Open record' }).click();
  return page.getByRole('group', { name: 'Title' }).getByRole('textbox');
}

async function editTitle(from: string, to: string) {
  const input = await openRecord(from);
  await input.fill(to);
  await clearToasts();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Saved locally').last()).toBeVisible();
}

test.beforeAll(async ({ browser }) => {
  postId = (await createPost(title('from site'))).id;
  page = await browser.newPage();
  page.on('dialog', (d) => void d.accept());
});

test.afterAll(async () => {
  await page.close();
});

test('connects to the site', async () => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Connect a site' }).click();
  await page.getByRole('textbox', { name: 'Site address' }).fill(site.url);
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('textbox', { name: 'Username' }).fill(site.username);
  await page.getByRole('textbox', { name: 'Application Password' }).fill(site.password);
  await page.getByRole('button', { name: 'Connect', exact: true }).click();
  await expect(page.getByText(/^Connected to/)).toBeVisible();
});

test('pulls a post made on the site', async () => {
  await sync();
  await openPosts();
  await page.getByPlaceholder('Search…').fill(title('from site'));
  await expect(page.getByTestId('grid-row').filter({ hasText: title('from site') })).toHaveCount(1);
});

test('sends an edit made in the app', async () => {
  await editTitle(title('from site'), title('edited in app'));
  await sync();
  expect(await postTitle(postId)).toBe(title('edited in app'));
});

test('keeps what is typed in an open form when a sync finishes', async () => {
  const input = await openRecord(title('edited in app'));
  await input.fill(title('typed during sync'));
  await sync();
  await expect(input).toHaveValue(title('typed during sync'));
  await clearToasts();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Saved locally').last()).toBeVisible();
  await sync();
  expect(await postTitle(postId)).toBe(title('typed during sync'));
});

test('sends a record created in the app', async () => {
  await openPosts();
  await page.getByRole('button', { name: 'New', exact: true }).click();
  await page.getByRole('group', { name: 'Title' }).getByRole('textbox').fill(title('new in app'));
  await clearToasts();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Saved locally').last()).toBeVisible();
  await sync();
  await expect.poll(async () => (await findPost(title('new in app')))?.id).toBeGreaterThan(0);
});

test('asks which version to keep when both sides changed', async () => {
  await editTitle(title('typed during sync'), title('app side'));
  await setPostTitle(postId, title('site side'));
  await sync();
  await page.getByRole('button', { name: /Conflicts: 1/ }).click();
  await page.getByRole('button', { name: new RegExp(title('app side')) }).click();
  await clearToasts();
  await page.getByRole('button', { name: 'Keep all from this device' }).click();
  await expect(page.getByText(/Conflict resolved/).last()).toBeVisible();
  await sync();
  expect(await postTitle(postId)).toBe(title('app side'));
});

test('undoes the last sync on the site', async () => {
  await page.getByRole('button', { name: 'Sync history' }).click();
  await clearToasts();
  await page.getByRole('button', { name: 'Undo' }).first().click();
  await expect(page.getByText(/^Undo restored/).last()).toBeVisible();
  expect(await postTitle(postId)).toBe(title('site side'));
});

test('finds a record with Ctrl+K and opens it', async () => {
  await page.keyboard.press('Control+k');
  const box = page.getByRole('combobox', { name: 'Search and commands' });
  await box.fill(title('new in app'));
  await expect(page.getByRole('option', { name: new RegExp(title('new in app')) })).toBeVisible();
  await box.press('Enter');
  await expect(page.getByRole('group', { name: 'Title' }).getByRole('textbox')).toHaveValue(title('new in app'));
});

test('runs a command from the palette', async () => {
  await page.getByRole('banner').getByRole('button', { name: 'Search and commands' }).click();
  await page.getByRole('combobox', { name: 'Search and commands' }).fill('open settings');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
});
