import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { getTranscriptions } from '../../services/transcriptionApi';
import { listWorkspaces } from '../workspace/workspaceApi';
import { SearchBox } from './SearchBox';

vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ ensureFreshAccessToken: async () => 'token' }) }));
vi.mock('../../context/ProfileContext', () => ({ useProfile: () => ({ profile: { id: 'me' } }) }));
vi.mock('../../services/transcriptionApi', () => ({ getTranscriptions: vi.fn() }));
vi.mock('../workspace/workspaceApi', () => ({ listWorkspaces: vi.fn(), describeSharing: () => null }));

const Where = () => { const at = useLocation(); return <p data-testid="where">{at.pathname + at.search}</p>; };
const box = () => screen.getByRole('combobox');
const type = (value: string) => { fireEvent.focus(box()); fireEvent.change(box(), { target: { value } }); };

describe('SearchBox', () => {
  beforeEach(() => {
    vi.mocked(getTranscriptions).mockResolvedValue([{ id: 'm1', meeting_title: 'Lumora kickoff' }] as never);
    // The server sends ten at a time whatever it is asked for, so page two matters.
    vi.mocked(listWorkspaces).mockImplementation(async (_token, params) =>
      (params?.page === 1
        ? { next: 'page 2', results: [{ id: 'w1', name: 'Brightline' }] }
        : { next: null, results: [{ id: 'w2', name: 'Lumora Health' }] }) as never);
    render(<MemoryRouter><SearchBox /><Where /></MemoryRouter>);
  });
  afterEach(cleanup);

  it('loads nothing until someone uses it', () => {
    expect(getTranscriptions).not.toHaveBeenCalled();
  });

  it('opens a result with the keyboard', async () => {
    type('lumora');
    expect(await screen.findAllByRole('option')).toHaveLength(2);
    fireEvent.keyDown(box(), { key: 'ArrowDown' });
    expect(screen.getAllByRole('option')[1].getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(screen.getByTestId('where').textContent).toBe('/transcriptions?meeting=m1');
    expect(screen.queryByRole('option')).toBeNull();
  });

  it('opens a workspace with a click', async () => {
    type('health');
    fireEvent.click(await screen.findByRole('option'));
    expect(screen.getByTestId('where').textContent).toBe('/workspaces/w2');
  });

  it('says when nothing matches, and closes on Escape', async () => {
    type('zebra');
    expect(await screen.findByText(/Nothing found for "zebra"/)).toBeTruthy();
    fireEvent.keyDown(box(), { key: 'Escape' });
    expect(screen.queryByText(/Nothing found/)).toBeNull();
  });

  it('shows what it has when a part fails, and tries again', async () => {
    cleanup();
    vi.mocked(getTranscriptions).mockRejectedValueOnce(new Error('down'));
    render(<MemoryRouter><SearchBox /></MemoryRouter>);
    type('lumora');
    expect(await screen.findByText('Some results could not be loaded.')).toBeTruthy();
    expect(screen.getAllByRole('option')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Meetings')).toBeTruthy();
    expect(screen.queryByText('Some results could not be loaded.')).toBeNull();
  });
});
