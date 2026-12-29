import type { Transcription } from '../../services/transcriptionApi';
import { describeSharing, type WorkspaceRecord } from '../workspace/workspaceApi';

/**
 * Searching what the app already loads: workspace names, and each meeting's
 * title, summary and action items. The words of a transcript are searched only
 * when the server sends them with the list.
 */

export interface SearchResult {
  kind: 'workspace' | 'meeting';
  id: string;
  title: string;
  /** The line under the title: when and where, or who shares it. */
  detail: string;
  /** The passage that matched, when it was not the title. */
  snippet: { label: string; text: string } | null;
  path: string;
}

interface Entry extends SearchResult {
  time: number;
  fields: { label: string; text: string; folded: string }[];
}

export const MAX_WORKSPACES = 3;
export const MAX_MEETINGS = 6;

/** Lower case, without accents, and exactly as long as the input so positions carry over. */
export function fold(text: string): string {
  return text.split('').map((c) => c.normalize('NFD')[0].toLowerCase()[0]).join('');
}

function wordsOf(query: string): string[] {
  return fold(query.normalize('NFC')).split(/\s+/).filter(Boolean);
}

/** Summaries arrive as light markdown; the marks are noise in a one-line preview. */
function plain(text: string | null | undefined): string {
  return (text ?? '').normalize('NFC').replace(/[*#`_]+/g, '').replace(/\s+/g, ' ').trim();
}

export function buildIndex(workspaces: WorkspaceRecord[], meetings: Transcription[]): Entry[] {
  const names = new Map(workspaces.map((w) => [w.id, w.name]));
  const field = (label: string, value: string | null | undefined) => {
    const text = plain(value);
    return { label, text, folded: fold(text) };
  };
  return [
    ...workspaces.map((w): Entry => ({
      kind: 'workspace', id: w.id, title: w.name, detail: describeSharing(w) ?? 'Workspace', snippet: null,
      path: `/workspaces/${w.id}`, time: 0, fields: [field('Name', w.name)],
    })),
    ...meetings.map((m): Entry => {
      const time = m.start_time ? new Date(m.start_time).getTime() || 0 : 0;
      const date = time ? new Date(time).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' }) : null;
      const title = plain(m.meeting_title) || 'Untitled Meeting';
      return {
        kind: 'meeting', id: m.id, title, snippet: null, time,
        detail: [date, (m.workspace_id && names.get(m.workspace_id)) || 'Not in a workspace'].filter(Boolean).join(' · '),
        path: `/transcriptions?meeting=${encodeURIComponent(m.id)}`,
        fields: [
          field('Title', title),
          field('Summary', m.summary),
          ...(Array.isArray(m.action_items) ? m.action_items : []).map((item) =>
            field('Action item', [item.owner, item.text].filter(Boolean).join(': '))),
          field('Transcript', m.transcript_text),
        ],
      };
    }),
  ];
}

function cut(text: string, at: number): string {
  const space = at <= 40 ? -1 : text.indexOf(' ', at - 40);
  const start = at <= 40 ? 0 : space === -1 || space > at ? at : space + 1;
  if (text.length <= start + 130) return `${start > 0 ? '…' : ''}${text.slice(start)}`;
  const end = Math.max(text.lastIndexOf(' ', start + 130), start + 90);
  return `${start > 0 ? '…' : ''}${text.slice(start, end)}…`;
}

/** Every word has to appear somewhere in the entry. Title matches first, then the newest. */
export function search(index: Entry[], query: string): { results: SearchResult[]; hidden: number } {
  const words = wordsOf(query);
  if (words.length === 0) return { results: [], hidden: 0 };

  const matches = index
    .filter((entry) => words.every((word) => entry.fields.some((f) => f.folded.includes(word))))
    .map((entry) => {
      const missing = words.find((word) => !entry.fields[0].folded.includes(word));
      const found = missing && entry.fields.find((f) => f.folded.includes(missing));
      return {
        entry,
        inTitle: !missing,
        snippet: found && missing ? { label: found.label, text: cut(found.text, found.folded.indexOf(missing)) } : null,
      };
    })
    .sort((a, b) => Number(b.inTitle) - Number(a.inTitle) || b.entry.time - a.entry.time);

  const pick = (kind: SearchResult['kind'], max: number) =>
    matches.filter((m) => m.entry.kind === kind).slice(0, max).map(({ entry, snippet }): SearchResult => ({
      kind: entry.kind, id: entry.id, title: entry.title, detail: entry.detail, path: entry.path, snippet,
    }));
  const results = [...pick('workspace', MAX_WORKSPACES), ...pick('meeting', MAX_MEETINGS)];
  return { results, hidden: matches.length - results.length };
}

/** The text in pieces, the searched words marked. */
export function highlight(text: string, query: string): { text: string; hit: boolean }[] {
  const folded = fold(text);
  const hits = new Array<boolean>(text.length).fill(false);
  for (const word of wordsOf(query)) {
    for (let at = folded.indexOf(word); at !== -1; at = folded.indexOf(word, at + word.length)) {
      hits.fill(true, at, at + word.length);
    }
  }
  const pieces: { text: string; hit: boolean }[] = [];
  for (let i = 0; i < text.length; i += 1) {
    const last = pieces[pieces.length - 1];
    if (last && last.hit === hits[i]) last.text += text[i];
    else pieces.push({ text: text[i], hit: hits[i] });
  }
  return pieces;
}
