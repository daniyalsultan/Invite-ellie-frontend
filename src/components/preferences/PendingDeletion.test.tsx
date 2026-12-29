import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { PendingDeletion } from './PendingDeletion';

const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
const show = (props: Partial<Parameters<typeof PendingDeletion>[0]> = {}) => {
  const onCancel = vi.fn();
  render(<PendingDeletion requestedAt={daysAgo(1)} canCancel isCancelling={false} onCancel={onCancel} {...props} />);
  return onCancel;
};

describe('PendingDeletion', () => {
  afterEach(cleanup);

  it('offers a way back during the seven days', () => {
    const onCancel = show();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel deletion' }));
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it('cannot be pressed twice', () => {
    show({ isCancelling: true });
    expect((screen.getByRole('button', { name: 'Cancelling...' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('offers nothing the server would refuse', () => {
    show({ requestedAt: daysAgo(7) });
    expect(screen.queryByRole('button')).toBeNull();
    cleanup();
    show({ canCancel: false });
    expect(screen.queryByRole('button')).toBeNull();
  });
});
