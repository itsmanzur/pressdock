import { expect, test } from 'vitest';

// In the desktop app window.confirm returns a Promise (Tauri's dialog plugin replaces it), so
// `if (!window.confirm(…)) return;` would delete without asking. Only the web platform may use it.
test('components ask through platform.confirm and await it', () => {
  const sources = import.meta.glob<string>('../**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true });
  const files = Object.entries(sources).filter(([f]) => !/\.test\.tsx?$/.test(f) && !/(^|\/)(web|types)\.ts$/.test(f));
  expect(files.length).toBeGreaterThan(20);
  for (const [file, code] of files) {
    expect(code, file).not.toMatch(/window\.confirm\(/);
    expect(code, file).not.toMatch(/(?<!await )platform\.confirm\(/);
  }
});
