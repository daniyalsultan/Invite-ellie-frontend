type PendingDeletionProps = {
  requestedAt: string;
  /** False once the deletion can no longer be stopped (an immediate request). */
  canCancel: boolean;
  isCancelling: boolean;
  onCancel: () => void;
};

const GRACE_PERIOD_MS = 7 * 24 * 60 * 60 * 1000;

/** Replaces the Delete Account button while a deletion is waiting to run. */
export function PendingDeletion({ requestedAt, canCancel, isCancelling, onCancel }: PendingDeletionProps): JSX.Element {
  const deadline = new Date(new Date(requestedAt).getTime() + GRACE_PERIOD_MS);
  const open = canCancel && deadline.getTime() > Date.now();

  return (
    <div role="status" className="rounded-lg border border-amber-300 bg-amber-50 p-4">
      <div className="flex items-start gap-3">
        <svg className="mt-0.5 h-5 w-5 flex-shrink-0 text-amber-700" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24" aria-hidden="true">
          <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3" />
          <path d="M12 9v4M12 17h.01" />
        </svg>
        <div className="font-nunito text-sm text-ellieBlack">
          <p className="font-bold">{open ? 'Your account is set to be deleted' : 'Your account is being deleted'}</p>
          <p className="mt-1">
            {open
              ? `You can change your mind until ${deadline.toLocaleString(undefined, { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' })}.`
              : 'This can no longer be cancelled.'}
          </p>
        </div>
      </div>
      {open && (
        <button
          type="button"
          onClick={onCancel}
          disabled={isCancelling}
          className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg bg-ellieBlue px-4 py-2.5 font-nunito text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-70"
        >
          {isCancelling && <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" aria-hidden="true" />}
          {isCancelling ? 'Cancelling...' : 'Cancel deletion'}
        </button>
      )}
    </div>
  );
}
