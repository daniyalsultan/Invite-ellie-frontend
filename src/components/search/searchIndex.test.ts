import { describe, expect, it } from 'vitest';
import type { Transcription } from '../../services/transcriptionApi';
import type { WorkspaceRecord } from '../workspace/workspaceApi';
import { MAX_MEETINGS, buildIndex, highlight, search } from './searchIndex';

const workspace = (id: string, name: string) => ({ id, name, member_count: 1, my_role: 'owner' }) as WorkspaceRecord;
const meeting = (id: string, title: string, rest: Partial<Transcription> = {}) =>
  ({ id, meeting_title: title, start_time: '2026-12-01T10:00:00Z', summary: null, action_items: null, transcript_text: null, workspace_id: null, ...rest }) as Transcription;

const index = buildIndex([workspace('w1', 'Lumora Health'), workspace('w2', 'Café Zoé')], [
  meeting('old', 'Lumora kickoff', { start_time: '2026-10-01T10:00:00Z', workspace_id: 'w1' }),
  meeting('new', 'Weekly sync', { start_time: '2026-12-10T10:00:00Z', summary: '## Notes\n**Lumora** wants the FAQ before the portal opens.' }),
  meeting('task', 'Planning', { action_items: [{ text: 'Send the budget', owner: 'Priya' }] }),
  meeting('spoken', 'Call', { transcript_text: 'we talked about giraffes' }),
]);
const ids = (query: string) => search(index, query).results.map((r) => r.id);

describe('search', () => {
  it('puts workspaces first, then title matches, then other matches', () => {
    expect(ids('lumora')).toEqual(['w1', 'old', 'new']);
  });

  it('shows the passage when the title is not what matched', () => {
    const [, title, summary] = search(index, 'lumora').results;
    expect(title.snippet).toBeNull();
    expect(title.detail).toContain('Lumora Health');
    expect(summary.snippet).toEqual({ label: 'Summary', text: 'Notes Lumora wants the FAQ before the portal opens.' });
  });

  it('needs every word, wherever each one is', () => {
    expect(ids('weekly portal')).toEqual(['new']);
    expect(ids('weekly budget')).toEqual([]);
  });

  it('finds people in action items, spoken words, and names without their accents', () => {
    expect(ids('priya')).toEqual(['task']);
    expect(ids('giraffes')).toEqual(['spoken']);
    expect(ids('cafe zoe')).toEqual(['w2']);
  });

  it('finds nothing for an empty search, and treats symbols as text', () => {
    expect(ids('   ')).toEqual([]);
    expect(ids('(.*')).toEqual([]);
  });

  it('says how many more there are', () => {
    const many = buildIndex([], Array.from({ length: MAX_MEETINGS + 4 }, (_, i) => meeting(String(i), 'Standup')));
    expect(search(many, 'standup')).toMatchObject({ hidden: 4, results: { length: MAX_MEETINGS } });
  });

  it('keeps the match inside the preview of a long text, with or without spaces', () => {
    for (const filler of ['word '.repeat(200), 'x'.repeat(900)]) {
      const long = buildIndex([], [meeting('a', 'Call', { summary: `${filler}needle ${filler}` })]);
      const text = search(long, 'needle').results[0].snippet?.text ?? '';
      expect(text).toContain('needle');
      expect(text.length).toBeLessThan(180);
    }
  });
});

describe('highlight', () => {
  it('marks every searched word and loses no text', () => {
    const pieces = highlight('Café Zoé, café', 'cafe zoe');
    expect(pieces.filter((p) => p.hit).map((p) => p.text)).toEqual(['Café', 'Zoé', 'café']);
    expect(pieces.map((p) => p.text).join('')).toBe('Café Zoé, café');
  });
});
