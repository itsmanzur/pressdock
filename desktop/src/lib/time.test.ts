import { describe, expect, it } from 'vitest';
import { timeAgo } from './time';

const now = Date.parse('2026-12-04T12:00:00Z');
const ago = (seconds: number) => new Date(now - seconds * 1000).toISOString();

describe('timeAgo', () => {
  it('picks the largest fitting unit', () => {
    expect(timeAgo(ago(20), 'en', now)).toBe('now');
    expect(timeAgo(ago(42 * 60), 'en', now)).toBe('42 minutes ago');
    expect(timeAgo(ago(3 * 3600), 'en', now)).toBe('3 hours ago');
    expect(timeAgo(ago(30 * 3600), 'en', now)).toBe('yesterday');
  });
  it('shows a date after a week', () => {
    expect(timeAgo(ago(20 * 86_400), 'en', now)).toContain('2026');
  });
  it('keeps Latin digits in Bengali', () => {
    expect(timeAgo(ago(42 * 60), 'bn', now)).toMatch(/^42 /);
  });
});
