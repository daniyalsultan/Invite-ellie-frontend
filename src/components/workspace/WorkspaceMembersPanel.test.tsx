import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { WorkspaceMembersPanel } from './WorkspaceMembersPanel';

// One object, as the real context gives: a new function each render reloads forever.
const auth = { ensureFreshAccessToken: async () => 'token' };
vi.mock('../../context/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('../../context/ProfileContext', () => ({ useProfile: () => ({ profile: { id: 'me' } }) }));
vi.mock('../../utils/apiBaseUrl', () => ({ getApiBaseUrl: () => '/api' }));

const people = [
  { id: 'm1', profile_id: 'me', name: 'Me', email: 'me@example.com', role: 'owner', status: 'active', joined_at: null, created_at: '', invite_expires_at: null },
  { id: 'm2', profile_id: null, name: '', email: 'new@example.com', role: 'member', status: 'invited', joined_at: null, created_at: '', invite_expires_at: null },
];

describe('WorkspaceMembersPanel', () => {
  let sent: boolean | undefined;

  beforeEach(async () => {
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) =>
      new Response(JSON.stringify(init?.method === 'POST' ? { sent } : people), { status: 200 })));
    render(<MemoryRouter><WorkspaceMembersPanel workspaceId="w1" workspaceName="Client A" /></MemoryRouter>);
    await screen.findByText('new@example.com');
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const invite = () => {
    fireEvent.click(screen.getByRole('button', { name: 'Invite people' }));
    fireEvent.change(screen.getByLabelText('Email address'), { target: { value: 'ann@example.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send invitation' }));
  };

  it.each([true, undefined])('says the invitation was sent (server answers %s)', async (answer) => {
    sent = answer; // undefined: a server that does not report it yet
    invite();
    expect(await screen.findByText(/Invitation sent to ann@example.com/)).toBeTruthy();
  });

  it('says so when the email did not go out', async () => {
    sent = false;
    invite();
    expect(await screen.findByText(/ann@example.com was added to the list, but the email could not be sent/)).toBeTruthy();
    expect(screen.queryByText(/Invitation sent/)).toBeNull();
  });

  it('says so when resending fails', async () => {
    sent = false;
    fireEvent.click(screen.getByRole('button', { name: 'Resend' }));
    expect(await screen.findByText(/The email could not be sent/)).toBeTruthy();
    expect(screen.queryByText(/Invitation resent/)).toBeNull();
  });
});
