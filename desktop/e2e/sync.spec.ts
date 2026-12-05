import { expect, test, type Browser, type Page } from '@playwright/test';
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
  await expect(input).toHaveValue(to);
  await clearToasts();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Saved locally').last()).toBeVisible();
  await expect(page.getByTestId('pending-badge')).toHaveText(/waiting to sync/);
}

/** A new browser profile with automatic sync off, so each sync happens when the test says. */
async function newProfile(browser: Browser): Promise<Page> {
  const p = await browser.newPage();
  await p.addInitScript(() => {
    if (!localStorage.getItem('pressdock-kv:syncSettings')) localStorage.setItem('pressdock-kv:syncSettings', JSON.stringify({ autoSync: false, intervalMinutes: 5 }));
  });
  return p;
}

test.beforeAll(async ({ browser }) => {
  postId = (await createPost(title('from site'))).id;
  page = await newProfile(browser);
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

let backupFile = '';

test('backs up a site with an unsent change and restores it over itself', async ({}, info) => {
  await editTitle(title('new in app'), title('kept in backup'));
  await page.getByRole('button', { name: 'Sites', exact: true }).click();
  await page.getByRole('button', { name: 'Back up', exact: true }).click();
  await page.getByRole('textbox', { name: 'Backup password' }).fill('backup-pass-1');
  await page.getByRole('textbox', { name: 'Repeat the password' }).fill('backup-pass-1');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Create backup' }).click();
  backupFile = info.outputPath('site.pdbackup');
  await (await download).saveAs(backupFile);
  expect((await download).suggestedFilename()).toMatch(/^pressdock-127\.0\.0\.1-8098-.*\.pdbackup$/);

  await page.getByRole('button', { name: 'Restore backup' }).click();
  await page.locator('input[type=file][aria-label="Backup file"]').setInputFiles(backupFile);
  await page.getByRole('textbox', { name: 'Backup password' }).fill('wrong-pass');
  await page.getByRole('button', { name: 'Open backup' }).click();
  await expect(page.getByRole('alert')).toHaveText(/Wrong password/);
  await page.getByRole('textbox', { name: 'Backup password' }).fill('backup-pass-1');
  await page.getByRole('button', { name: 'Open backup' }).click();
  await expect(page.getByText(/is already on this device/)).toBeVisible();
  await page.getByRole('button', { name: 'Replace and restore' }).click(); // the confirm dialog is accepted
  await expect(page.getByText(/restored$/)).toBeVisible();

  // same device: the password moved along, so the kept change goes out with the next sync
  await sync();
  expect(await postTitle((await findPost(title('kept in backup')))!.id)).toBe(title('kept in backup'));
});

test('restores a backup on a new device after the Application Password is entered', async ({ browser }) => {
  const fresh = await newProfile(browser);
  await fresh.goto('/');
  await fresh.getByRole('button', { name: 'Restore from a backup' }).click();
  await fresh.locator('input[type=file][aria-label="Backup file"]').setInputFiles(backupFile);
  await fresh.getByRole('textbox', { name: 'Backup password' }).fill('backup-pass-1');
  await fresh.getByRole('button', { name: 'Open backup' }).click();
  await expect(fresh.getByText('After restoring, enter the Application Password')).toBeVisible();
  await fresh.getByRole('button', { name: 'Restore', exact: true }).click();
  // the site dialog opens to ask for the password
  await fresh.getByRole('group', { name: 'Application Password' }).locator('input').fill(site.password);
  await fresh.getByRole('button', { name: 'Save', exact: true }).click();
  await fresh.getByRole('button', { name: 'Open', exact: true }).click();
  await fresh.getByRole('button', { name: /^Posts/ }).first().click();
  await fresh.getByPlaceholder('Search…').fill(title('kept in backup'));
  await expect(fresh.getByTestId('grid-row').filter({ hasText: title('kept in backup') })).toHaveCount(1);
  await fresh.close();
});
