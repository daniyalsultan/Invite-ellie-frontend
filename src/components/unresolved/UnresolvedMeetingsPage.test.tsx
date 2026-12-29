import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { getTranscriptions } from '../../services/transcriptionApi';
import { targetFor } from '../notifications/notificationTarget';
import { UnresolvedMeetingsPage } from './UnresolvedMeetingsPage';

const auth = { ensureFreshAccessToken: async () => 'token' };
vi.mock('../../context/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('../../context/ProfileContext', () => ({ useProfile: () => ({ profile: { id: 'me' } }) }));
vi.mock('../../services/transcriptionApi', () => ({ getTranscriptions: vi.fn() }));
vi.mock('../workspace/workspaceApi', () => ({ listWorkspaces: async () => ({ results: [] }) }));
vi.mock('../sidebar', () => ({ DashboardLayout: ({ children }: { children: unknown }) => children }));

const meeting = (id: string, workspace_id: string | null = null) => ({ id, event_id: `e-${id}`, meeting_title: `Meeting ${id}`, workspace_id });
const notification = (id: string) => targetFor({ id: 'n', meeting_id: id, read: false }) as string;

function Bell(): JSX.Element {
  const at = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <p data-testid="where">{at.pathname + at.search}</p>
      {['b', 'late'].map((id) => <button key={id} type="button" onClick={() => navigate(notification(id))}>open {id}</button>)}
    </>
  );
}
const start = (path: string) => render(<MemoryRouter initialEntries={[path]}><Bell /><UnresolvedMeetingsPage /></MemoryRouter>);
const where = () => screen.getByTestId('where').textContent;
const opened = (title: string) => screen.findByRole('heading', { level: 2, name: title });

describe('opening a meeting from a notification', () => {
  beforeEach(() => {
    vi.mocked(getTranscriptions).mockResolvedValue([meeting('a'), meeting('b'), meeting('filed', 'w1')] as never);
  });
  afterEach(cleanup);

  it('opens that meeting, not the first one, and tidies the address', async () => {
    start(notification('b'));
    expect(await opened('Meeting b')).toBeTruthy();
    await waitFor(() => expect(where()).toBe('/unresolved-meetings'));
    expect(getTranscriptions).toHaveBeenCalledTimes(1);
  });

  it('still starts on the first meeting without a notification', async () => {
    start('/unresolved-meetings');
    expect(await opened('Meeting a')).toBeTruthy();
  });

  it('works while the page is already open, for a meeting that came in since', async () => {
    start('/unresolved-meetings');
    await opened('Meeting a');
    vi.mocked(getTranscriptions).mockResolvedValue([meeting('late'), meeting('a'), meeting('b')] as never);
    fireEvent.click(screen.getByText('open late'));
    expect(await opened('Meeting late')).toBeTruthy();
    fireEvent.click(screen.getByText('open b'));
    expect(await opened('Meeting b')).toBeTruthy();
  });

  it('goes to All Meetings when someone has filed it since', async () => {
    start(notification('filed'));
    await waitFor(() => expect(where()).toBe('/transcriptions?meeting=filed'));
  });

  it('says so when the meeting is gone, instead of opening another one', async () => {
    start(notification('deleted'));
    expect(await screen.findByText(/no longer in your list/)).toBeTruthy();
    expect(screen.queryByRole('heading', { level: 2, name: /^Meeting / })).toBeNull();
  });
});
