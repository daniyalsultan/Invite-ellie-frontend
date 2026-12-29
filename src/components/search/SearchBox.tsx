import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import meetingIcon from '../../assets/transcription.png';
import workspaceIcon from '../../assets/workspace.png';
import { useAuth } from '../../context/AuthContext';
import { useProfile } from '../../context/ProfileContext';
import { getTranscriptions, type Transcription } from '../../services/transcriptionApi';
import { listWorkspaces, type WorkspaceRecord } from '../workspace/workspaceApi';
import { buildIndex, highlight, search } from './searchIndex';

type Loaded = { workspaces: WorkspaceRecord[]; meetings: Transcription[]; failed: boolean };

async function allWorkspaces(token: string): Promise<WorkspaceRecord[]> {
  const found: WorkspaceRecord[] = [];
  for (let page = 1; ; page += 1) {
    const response = await listWorkspaces(token, { page, pageSize: 100, ordering: 'name' });
    found.push(...response.results);
    if (!response.next) return found;
  }
}

function Marked({ text, query }: { text: string; query: string }): JSX.Element {
  return (
    <>
      {highlight(text, query).map((piece, i) =>
        piece.hit ? <mark key={i} className="rounded-sm bg-ie-tBlue font-bold text-inherit">{piece.text}</mark> : piece.text)}
    </>
  );
}

/** Finds workspaces and meetings from any page. */
export function SearchBox({ className = '' }: { className?: string }): JSX.Element {
  const { ensureFreshAccessToken } = useAuth();
  const { profile } = useProfile();
  const navigate = useNavigate();
  const listId = useId();
  const boxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const [query, setQuery] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  // Loaded when someone turns to the box, not on every page view.
  const load = async (): Promise<void> => {
    if (isLoading || !profile?.id || (loaded && !loaded.failed)) return;
    setIsLoading(true);
    const [workspaces, meetings] = await Promise.allSettled([
      ensureFreshAccessToken().then((token) => {
        if (!token) throw new Error('Your session has expired. Sign in again.');
        return allWorkspaces(token);
      }),
      getTranscriptions(profile.id),
    ]);
    setLoaded({
      workspaces: workspaces.status === 'fulfilled' ? workspaces.value : [],
      meetings: meetings.status === 'fulfilled' ? meetings.value : [],
      failed: workspaces.status === 'rejected' || meetings.status === 'rejected',
    });
    setIsLoading(false);
  };

  const index = useMemo(() => (loaded ? buildIndex(loaded.workspaces, loaded.meetings) : []), [loaded]);
  const { results, hidden } = useMemo(() => search(index, query), [index, query]);
  const showPanel = isOpen && query.trim() !== '';

  useEffect(() => setActive(0), [query, loaded]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const closeOutside = (event: MouseEvent) => {
      if (!boxRef.current?.contains(event.target as Node)) setIsOpen(false);
    };
    document.addEventListener('mousedown', closeOutside);
    return () => document.removeEventListener('mousedown', closeOutside);
  }, [isOpen]);

  useEffect(() => {
    if (showPanel) document.getElementById(`${listId}-${active}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [active, listId, showPanel]);

  const open = (path: string): void => {
    setIsOpen(false);
    setQuery('');
    inputRef.current?.blur();
    navigate(path);
  };

  const onKeyDown = (event: React.KeyboardEvent): void => {
    if (event.key === 'Escape') {
      if (showPanel) setIsOpen(false);
      else setQuery('');
    } else if (showPanel && results.length > 0 && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault();
      setActive((active + (event.key === 'ArrowDown' ? 1 : results.length - 1)) % results.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (showPanel && results[active]) open(results[active].path);
    }
  };

  return (
    <div ref={boxRef} className={`relative ${className}`}>
      <svg className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ellieGray" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" />
      </svg>
      <input
        ref={inputRef}
        type="text"
        role="combobox"
        aria-label="Search meetings and workspaces"
        aria-expanded={showPanel}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={showPanel && results[active] ? `${listId}-${active}` : undefined}
        autoComplete="off"
        placeholder="Search meetings and workspaces"
        value={query}
        onFocus={() => { setIsOpen(true); void load(); }}
        onChange={(event) => { setQuery(event.target.value); setIsOpen(true); }}
        onKeyDown={onKeyDown}
        className="w-full rounded-lg border border-gray-300 bg-white py-2.5 pl-10 pr-10 font-nunito text-sm text-ellieBlack placeholder-gray-500 focus:border-transparent focus:outline-none focus:ring-2 focus:ring-ellieBlue"
      />
      {query && (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => { setQuery(''); inputRef.current?.focus(); }}
          className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1.5 text-ellieGray hover:text-ellieBlack"
        >
          <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12" /></svg>
        </button>
      )}

      {showPanel && (
        <div className="absolute left-0 right-0 z-50 mt-2 max-h-[70vh] overflow-y-auto rounded-[10px] border border-[#E3E7F2] bg-white py-2 font-nunito shadow-[0_25px_55px_rgba(31,47,70,0.14)]">
          <div id={listId} role="listbox" aria-label="Search results">
            {(['workspace', 'meeting'] as const).map((kind) => {
              if (!results.some((r) => r.kind === kind)) return null;
              const heading = kind === 'workspace' ? 'Workspaces' : 'Meetings';
              return (
                <div key={kind} role="group" aria-label={heading}>
                  <p className="px-4 pb-1 pt-2 text-xs font-bold text-ellieGray" aria-hidden="true">{heading}</p>
                  {results.map((result, i) => result.kind === kind && (
                    <div
                      key={result.id}
                      id={`${listId}-${i}`}
                      role="option"
                      aria-selected={i === active}
                      onMouseMove={() => { if (i !== active) setActive(i); }}
                      onClick={() => open(result.path)}
                      className={`flex cursor-pointer items-start gap-3 px-4 py-2 ${i === active ? 'bg-ellieSurface' : ''}`}
                    >
                      <img src={kind === 'workspace' ? workspaceIcon : meetingIcon} alt="" className="mt-0.5 h-5 w-5 flex-shrink-0 object-contain" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-bold text-ellieBlack"><Marked text={result.title} query={query} /></p>
                        <p className="truncate text-xs text-ellieGray">{result.detail}</p>
                        {result.snippet && (
                          <p className="mt-0.5 line-clamp-2 text-xs text-ellieBlack">
                            <span className="text-ellieGray">{result.snippet.label}: </span>
                            <Marked text={result.snippet.text} query={query} />
                          </p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              );
            })}
          </div>

          <div role="status">
            {isLoading && (
              <p className="flex items-center gap-2 px-4 py-3 text-sm text-ellieGray">
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-ellieBlue border-t-transparent" aria-hidden="true" />
                Searching...
              </p>
            )}
            {!isLoading && loaded && !loaded.failed && results.length === 0 && (
              <div className="px-4 py-3">
                <p className="text-sm font-bold text-ellieBlack">Nothing found for &quot;{query.trim()}&quot;</p>
                <p className="mt-0.5 text-xs text-ellieGray">Search looks at names, titles, summaries and action items.</p>
              </div>
            )}
            {!isLoading && hidden > 0 && (
              <p className="px-4 py-2 text-xs text-ellieGray">{hidden} more. Type another word to narrow it down.</p>
            )}
          </div>
          {!isLoading && loaded?.failed && (
            <div className="flex items-center justify-between gap-3 px-4 py-3">
              <p className="text-sm text-red-600">Some results could not be loaded.</p>
              <button type="button" onClick={() => void load()} className="flex-shrink-0 rounded border border-gray-300 px-3 py-1 text-xs font-semibold text-ellieBlack hover:bg-gray-50">Try again</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
