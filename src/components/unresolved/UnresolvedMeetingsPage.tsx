import { useState, useEffect, useMemo, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { DashboardLayout } from '../sidebar';
import { useProfile } from '../../context/ProfileContext';
import { useAuth } from '../../context/AuthContext';
import { getTranscriptions, type Transcription } from '../../services/transcriptionApi';
import { displayDeadline, displayOwner, isAbsentScalar } from '../../utils/meetingDisplay';
import { listWorkspaces } from '../workspace/workspaceApi';
import searchIcon from '../../assets/Vector.png';

function getRecallaiBaseUrl(): string | null {
  const raw = import.meta.env.VITE_RECALLAI_BASE_URL;
  if (typeof raw !== 'string' || !raw.trim()) {
    return null;
  }
  return raw.trim().replace(/\/$/, '');
}

function buildRecallaiUrl(path: string): string | null {
  const baseUrl = getRecallaiBaseUrl();
  if (!baseUrl) {
    return null;
  }
  return `${baseUrl}${path}`;
}

function formatDate(dateString?: string | null): string {
  if (!dateString) return 'N/A';
  try {
    const date = new Date(dateString);
    return date.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
  } catch {
    return 'N/A';
  }
}

function formatTime(dateString?: string | null): string {
  if (!dateString) return 'N/A';
  try {
    const date = new Date(dateString);
    return date.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return 'N/A';
  }
}

interface WorkspaceInfo {
  id: string;
  name: string;
}

export function UnresolvedMeetingsPage(): JSX.Element {
  const { profile } = useProfile();
  const { ensureFreshAccessToken } = useAuth();
  
  const [unresolvedMeetings, setUnresolvedMeetings] = useState<Transcription[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedMeeting, setSelectedMeeting] = useState<Transcription | null>(null);
  const [transcriptContent, setTranscriptContent] = useState<any>(null);
  const [loadingTranscript, setLoadingTranscript] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [transcriptionSearchQuery, setTranscriptionSearchQuery] = useState('');
  
  // Workspace assignment state
  const [workspaces, setWorkspaces] = useState<WorkspaceInfo[]>([]);
  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState<string | null>(null);
  const [isAssigning, setIsAssigning] = useState(false);
  const [assignmentError, setAssignmentError] = useState<string | null>(null);
  const [assignmentSuccess, setAssignmentSuccess] = useState<string | null>(null);

  // /unresolved-meetings?meeting=<id>, where a notification leads
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedId = searchParams.get('meeting');
  const [notice, setNotice] = useState<string | null>(null);
  const hasLoaded = useRef(false);
  const detailsRef = useRef<HTMLDivElement>(null);

  // Fetch unresolved meetings (workspace_id is null). Again when a notification
  // asks for one: it often arrives after this list was loaded.
  useEffect(() => {
    if (!profile?.id || (hasLoaded.current && !requestedId)) {
      setLoading(false);
      return undefined;
    }

    let isCurrent = true;
    const fetchUnresolvedMeetings = async () => {
      try {
        setLoading(true);
        setError(null);
        const allTranscriptions = await getTranscriptions(profile.id || '');
        if (!isCurrent) return;

        const isAssigned = (t: any) => Boolean(t.workspace_id || t.workspaceId);
        const unresolved = allTranscriptions.filter((t) => !isAssigned(t));
        setUnresolvedMeetings(unresolved);

        if (!requestedId) {
          // Auto-select first meeting if available
          setSelectedMeeting((current) => current ?? unresolved[0] ?? null);
          return;
        }

        const requested = allTranscriptions.find((t) => t.id === requestedId);
        if (requested && isAssigned(requested)) {
          // Somebody filed it since, so it is no longer on this page.
          navigate(`/transcriptions?meeting=${encodeURIComponent(requestedId)}`, { replace: true });
          return;
        }
        setSearchQuery('');
        setSelectedMeeting(requested ?? null);
        setNotice(requested ? null : 'That meeting is no longer in your list. It may have been deleted.');
        if (requested) detailsRef.current?.scrollIntoView?.({ block: 'nearest' });
        // The id leaves the address, so the same notification works twice.
        setSearchParams({}, { replace: true });
      } catch (err) {
        if (!isCurrent) return;
        console.error('Error fetching unassigned meetings:', err);
        setError(err instanceof Error ? err.message : 'Failed to load unassigned meetings');
      } finally {
        if (isCurrent) {
          hasLoaded.current = true;
          setLoading(false);
        }
      }
    };

    void fetchUnresolvedMeetings();
    return () => {
      isCurrent = false;
    };
  }, [profile?.id, requestedId]);

  // Fetch all workspaces when component mounts
  useEffect(() => {
    const fetchWorkspaces = async () => {
      if (!profile?.id) return;

      try {
        const token = await ensureFreshAccessToken();
        if (!token) return;

        const workspacesResponse = await listWorkspaces(token, {
          page: 1,
          pageSize: 100,
          ordering: '-created_at',
        });
        setWorkspaces(workspacesResponse.results.map(w => ({ id: w.id, name: w.name })));

        if (workspacesResponse.results.length > 0) {
          setSelectedWorkspaceId(workspacesResponse.results[0].id);
        }
      } catch (err) {
        console.error('Error fetching workspaces:', err);
      }
    };

    void fetchWorkspaces();
  }, [profile?.id, ensureFreshAccessToken]);

  // Load transcript content when meeting is selected
  useEffect(() => {
    if (!selectedMeeting || !profile?.id) {
      setTranscriptContent(null);
      return;
    }

    setNotice(null);
    // A slow answer for the previous meeting must not land under this one.
    let isCurrent = true;
    const fetchTranscript = async () => {
      try {
        setLoadingTranscript(true);
        const token = await ensureFreshAccessToken();
        if (!token) {
          throw new Error('Unable to authenticate');
        }

        const recallaiUrl = buildRecallaiUrl(`/api/transcriptions/${selectedMeeting.id}?userId=${profile.id}`);
        if (!recallaiUrl) {
          throw new Error('Recall server URL is not configured');
        }

        const response = await fetch(recallaiUrl, {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/json',
            'ngrok-skip-browser-warning': 'true',
          },
        });

        if (!response.ok) {
          throw new Error('Failed to fetch transcript');
        }

        const data = await response.json();
        if (isCurrent) setTranscriptContent(data);
      } catch (err) {
        console.error('Error fetching transcript:', err);
        if (isCurrent) setTranscriptContent(null);
      } finally {
        if (isCurrent) setLoadingTranscript(false);
      }
    };

    void fetchTranscript();
    return () => {
      isCurrent = false;
    };
  }, [selectedMeeting, profile?.id, ensureFreshAccessToken]);

  // Filter meetings based on search
  const filteredMeetings = useMemo(() => {
    if (!searchQuery.trim()) return unresolvedMeetings;
    const query = searchQuery.toLowerCase();
    return unresolvedMeetings.filter(
      (m) =>
        m.meeting_title?.toLowerCase().includes(query) ||
        m.meeting_url?.toLowerCase().includes(query) ||
        m.bot_id?.toLowerCase().includes(query)
    );
  }, [unresolvedMeetings, searchQuery]);

  // Filter transcript segments based on search
  const filteredTranscriptSegments = useMemo(() => {
    if (!transcriptContent || !transcriptionSearchQuery.trim()) {
      return transcriptContent?.transcript_data?.utterances || [];
    }
    const query = transcriptionSearchQuery.toLowerCase();
    const utterances = transcriptContent.transcript_data?.utterances || [];
    return utterances.filter(
      (u: any) =>
        u.speaker?.toLowerCase().includes(query) ||
        u.text?.toLowerCase().includes(query)
    );
  }, [transcriptContent, transcriptionSearchQuery]);

  // Name of the workspace a meeting actually belongs to. Deliberately does NOT
  // guess from the email domain: every meeting on this page is unassigned by
  // definition, so guessing printed a workspace name (e.g. "Personal") right
  // next to the "Unassigned" badge and read as a contradiction.
  const getWorkspaceName = (meeting: Transcription): string => {
    const workspaceId = (meeting as any).workspace_id || (meeting as any).workspaceId;
    if (workspaceId && workspaces.length > 0) {
      const workspace = workspaces.find(w => w.id === workspaceId);
      if (workspace) {
        return workspace.name;
      }
    }

    return '—';
  };

  // Handle workspace assignment
  const handleAssignWorkspace = async () => {
    if (!selectedMeeting || !selectedWorkspaceId) {
      setAssignmentError('Please select a workspace');
      return;
    }

    try {
      setIsAssigning(true);
      setAssignmentError(null);
      setAssignmentSuccess(null);

      const token = await ensureFreshAccessToken();
      if (!token) {
        throw new Error('Unable to authenticate');
      }

      const recallaiUrl = buildRecallaiUrl(`/api/transcriptions/${selectedMeeting.id}/assign-workspace`);
      if (!recallaiUrl) {
        throw new Error('Recall server URL is not configured');
      }

      const response = await fetch(recallaiUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'ngrok-skip-browser-warning': 'true',
        },
        body: JSON.stringify({
          workspace_id: selectedWorkspaceId,
        }),
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({ error: 'Failed to assign workspace' }));
        throw new Error(errorData.error || 'Failed to assign workspace');
      }

      setAssignmentSuccess('Workspace assigned successfully!');

      setUnresolvedMeetings(prev => prev.filter(m => m.id !== selectedMeeting.id));

      setTimeout(() => {
        setSelectedMeeting(null);
        setAssignmentSuccess(null);
      }, 2000);
    } catch (err) {
      console.error('Error assigning workspace:', err);
      setAssignmentError(err instanceof Error ? err.message : 'Failed to assign workspace');
    } finally {
      setIsAssigning(false);
    }
  };

  return (
    <DashboardLayout activeTab="/unresolved-meetings">
      <div className="w-full min-h-full bg-white">
        <div className="px-4 py-4 md:px-6 md:py-6 lg:px-8 lg:py-8">
          {/* Breadcrumb */}
          <nav className="mb-2 md:mb-3 lg:mb-4" aria-label="Breadcrumb">
            <ol className="flex items-center gap-1 md:gap-2 font-nunito text-[10px] md:text-xs lg:text-sm font-semibold text-ellieGray uppercase tracking-wider">
              <li>
                <a href="/dashboard" className="hover:text-ellieBlack transition-colors">
                  DASHBOARD
                </a>
              </li>
              <li className="text-ellieGray">›</li>
              <li className="text-ellieBlue">UNASSIGNED MEETINGS</li>
            </ol>
          </nav>

          {/* Page Title */}
          <div className="mb-4 md:mb-6 lg:mb-8">
            <h1 className="font-nunito text-xl md:text-2xl lg:text-3xl xl:text-4xl font-extrabold text-[#1F2A44] mb-2">
              Unassigned Meetings
            </h1>
            <p className="font-nunito text-sm text-ellieGray">
              Meetings that haven't been assigned to a workspace yet. Assign them to keep things organized.
            </p>
          </div>

          {error && (
            <div className="mb-4 p-4 bg-red-50 border border-red-200 rounded-lg text-red-700">
              {error}
            </div>
          )}

          {notice && (
            <div role="status" className="mb-4 rounded-lg border border-gray-200 bg-gray-50 p-4 font-nunito text-sm text-ellieBlack">
              {notice}
            </div>
          )}

          {/* Two Panel Layout */}
          <div className="flex flex-col lg:flex-row gap-6 lg:gap-8">
            {/* Left Panel: Unassigned Meetings List */}
            <div className="flex-1 w-full lg:max-w-[65%] xl:max-w-[60%]">
              <div className="bg-white rounded-[12px] md:rounded-[18px] shadow-[0px_18px_30px_rgba(15,23,42,0.05)] p-4 md:p-6 lg:p-8">
                {/* Subtitle and Search Bar */}
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 sm:gap-4 mb-4 md:mb-6">
                  <h2 className="font-nunito text-lg md:text-xl lg:text-2xl font-bold text-[#25324B]">
                    Unassigned Meetings ({filteredMeetings.length})
                  </h2>
                  {/* Search Bar */}
                  <div className="relative flex-shrink-0 w-full sm:w-auto">
                    <input
                      type="text"
                      placeholder="Search by meeting title/link"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="w-full sm:min-w-[200px] md:min-w-[250px] pl-9 md:pl-10 pr-3 md:pr-4 py-2 md:py-2.5 lg:py-3 rounded-lg border border-[#7964A0] bg-white text-ellieBlack placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-ellieBlue focus:border-transparent font-nunito text-xs md:text-sm lg:text-base"
                    />
                    <img
                      src={searchIcon}
                      alt="Search"
                      className="absolute left-2.5 md:left-3 top-1/2 transform -translate-y-1/2 w-3.5 h-3.5 md:w-4 md:h-4 lg:w-5 lg:h-5 object-contain"
                    />
                  </div>
                </div>

                {/* Mobile: Meetings Cards */}
                <div className="lg:hidden grid grid-cols-1 sm:grid-cols-2 gap-4 md:gap-6">
                  {loading ? (
                    <div className="col-span-2 text-center py-8 text-gray-500">Loading unassigned meetings...</div>
                  ) : filteredMeetings.length === 0 ? (
                    <div className="col-span-2 text-center py-8 text-gray-500">
                      {searchQuery ? 'No meetings match your search' : 'No unassigned meetings. All meetings are organized!'}
                    </div>
                  ) : (
                    filteredMeetings.map((meeting) => (
                      <div
                        key={meeting.id}
                        onClick={() => setSelectedMeeting(meeting)}
                        className={`
                          bg-white rounded-lg p-4 md:p-6 cursor-pointer transition-all hover:shadow-md border-2
                          ${selectedMeeting?.id === meeting.id ? 'border-ellieBlue shadow-md' : 'border-transparent'}
                        `}
                      >
                        <div className="mb-3 md:mb-4">
                          <div className="flex items-center gap-2 mb-1">
                            <label className="font-nunito text-[10px] md:text-xs text-ellieGray uppercase tracking-wider block">
                              Meeting Title
                            </label>
                            <span className="px-2 py-0.5 rounded text-[10px] font-nunito font-semibold bg-orange-100 text-orange-800">
                              Unassigned
                            </span>
                          </div>
                          <p className="font-nunito text-sm md:text-base font-medium text-[#25324B] line-clamp-2">
                            {meeting.meeting_title || 'Untitled Meeting'}
                          </p>
                          <p className="font-nunito text-xs text-ellieGray mt-1">
                            Workspace: {getWorkspaceName(meeting)}
                          </p>
                        </div>

                        <div className="pb-3 md:pb-4 border-b border-[#DEE1E6]">
                          <div className="flex items-center justify-between">
                            <div>
                              <label className="font-nunito text-[10px] md:text-xs text-ellieGray uppercase tracking-wider mb-1 block">
                                Date/Time
                              </label>
                              <div className="flex flex-col gap-1">
                                <span className="font-nunito text-xs md:text-sm font-medium text-[#25324B]">
                                  {formatDate(meeting.start_time)}
                                </span>
                                <span className="font-nunito text-xs md:text-sm font-medium text-ellieGray">
                                  {formatTime(meeting.start_time)}
                                </span>
                              </div>
                            </div>
                            <div className="flex flex-col items-end">
                              <label className="font-nunito text-[10px] md:text-xs text-ellieGray uppercase tracking-wider mb-1 block">
                                Platform
                              </label>
                              <span className="font-nunito text-xs md:text-sm font-medium text-ellieGray capitalize">
                                {meeting.platform?.replace('_', ' ') || 'Unknown'}
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                {/* Desktop: Meetings Table */}
                <div className="hidden lg:block overflow-x-auto">
                  <table className="w-full">
                    <thead>
                      <tr className="border-b border-[#DEE1E6]">
                        <th className="text-left py-3 px-4 font-nunito text-base font-semibold text-[#25324B] min-w-[250px]">
                          Meeting Title
                        </th>
                        <th className="text-left py-3 px-4 font-nunito text-base font-semibold text-[#25324B] whitespace-nowrap">
                          Workspace
                        </th>
                        <th className="text-left py-3 px-4 font-nunito text-base font-semibold text-[#25324B] whitespace-nowrap">
                          Date/Time
                        </th>
                        <th className="text-left py-3 px-4 font-nunito text-base font-semibold text-[#25324B] whitespace-nowrap">
                          Platform
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {loading ? (
                        <tr>
                          <td colSpan={4} className="py-8 text-center text-gray-500">
                            Loading unassigned meetings...
                          </td>
                        </tr>
                      ) : filteredMeetings.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="py-8 text-center text-gray-500">
                            {searchQuery ? 'No meetings match your search' : 'No unassigned meetings. All meetings are organized!'}
                          </td>
                        </tr>
                      ) : (
                        filteredMeetings.map((meeting) => (
                          <tr
                            key={meeting.id}
                            onClick={() => setSelectedMeeting(meeting)}
                            className={`
                              border-b border-[#DEE1E6] cursor-pointer transition-colors
                              ${selectedMeeting?.id === meeting.id ? 'bg-[rgba(50,122,173,0.1)]' : 'hover:bg-gray-50'}
                            `}
                          >
                            <td className="py-4 px-4">
                              <div className="flex flex-col gap-1">
                                <div className="flex items-center gap-2">
                                  <span className="font-nunito text-base font-semibold text-[#25324B]">
                                    {meeting.meeting_title || 'Untitled Meeting'}
                                  </span>
                                  <span className="px-2 py-0.5 rounded text-xs font-nunito font-semibold bg-orange-100 text-orange-800">
                                    Unassigned
                                  </span>
                                </div>
                              </div>
                            </td>
                            <td className="py-4 px-4">
                              <span className="font-nunito text-sm text-[#25324B]">
                                {getWorkspaceName(meeting)}
                              </span>
                            </td>
                            <td className="py-4 px-4">
                              <div className="flex flex-col gap-1">
                                <span className="font-nunito text-sm font-medium text-[#25324B]">
                                  {formatDate(meeting.start_time)}
                                </span>
                                <span className="font-nunito text-xs text-ellieGray">
                                  {formatTime(meeting.start_time)}
                                </span>
                              </div>
                            </td>
                            <td className="py-4 px-4">
                              <span className="font-nunito text-sm text-ellieGray capitalize">
                                {meeting.platform?.replace('_', ' ') || 'Unknown'}
                              </span>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            {/* Right Panel: Meeting Details & Workspace Assignment */}
            <div ref={detailsRef} className="flex-1 w-full lg:max-w-[35%] xl:max-w-[40%]">
              {selectedMeeting ? (
                <div className="space-y-6">
                  {/* Meeting Details */}
                  <div className="bg-white rounded-[12px] md:rounded-[18px] shadow-[0px_18px_30px_rgba(15,23,42,0.05)] p-4 md:p-6 lg:p-8">
                    <h2 className="font-nunito text-lg md:text-xl font-bold text-[#25324B] mb-4">
                      {selectedMeeting.meeting_title || 'Untitled Meeting'}
                    </h2>
                    
                    {/* Workspace Info */}
                    <div className="mb-4 p-3 rounded-lg bg-blue-50 border border-blue-200">
                      <label className="font-nunito text-xs text-ellieGray uppercase tracking-wider mb-1 block">
                        Workspace
                      </label>
                      <p className="font-nunito text-sm font-semibold text-[#25324B]">
                        {getWorkspaceName(selectedMeeting)}
                      </p>
                    </div>

                    {/* Meeting Info */}
                    <div className="grid grid-cols-2 gap-4 rounded-xl border border-gray-100 bg-gray-50 p-4 font-nunito text-sm text-[#25324B] mb-4">
                      <div>
                        <p className="text-xs uppercase text-[#6B7A96]">Date</p>
                        <p>{formatDate(selectedMeeting.start_time)}</p>
                      </div>
                      <div>
                        <p className="text-xs uppercase text-[#6B7A96]">Time</p>
                        <p>{formatTime(selectedMeeting.start_time)}</p>
                      </div>
                      <div>
                        <p className="text-xs uppercase text-[#6B7A96]">Platform</p>
                        <p className="capitalize">{selectedMeeting.platform?.replace('_', ' ') || '—'}</p>
                      </div>
                      <div>
                        <p className="text-xs uppercase text-[#6B7A96]">Status</p>
                        <p>{selectedMeeting.status || '—'}</p>
                      </div>
                    </div>

                    {/* Summary */}
                    {selectedMeeting.summary && (
                      <div className="rounded-xl border border-gray-100 bg-white p-4 mb-4">
                        <h3 className="font-nunito text-sm font-semibold text-[#25324B] mb-2">Summary</h3>
                        <p className="font-nunito text-sm text-[#4B5674]">
                          {selectedMeeting.summary}
                        </p>
                      </div>
                    )}

                    {/* Action Items */}
                    {selectedMeeting.action_items && selectedMeeting.action_items.length > 0 && (
                      <div className="rounded-xl border border-gray-100 bg-white p-4 mb-4">
                        <h3 className="font-nunito text-sm font-semibold text-[#25324B] mb-2">
                          Action Items
                        </h3>
                        <ul className="space-y-3">
                          {selectedMeeting.action_items.map((item: any, index: number) => {
                            const text = typeof item === 'string' ? String(item).trim() : item.text || item.item || '';
                            const owner = typeof item === 'object' && item !== null ? item.owner ?? item.speaker : undefined;
                            const deadline = typeof item === 'object' && item !== null ? item.deadline ?? item.due : undefined;
                            const blockers = typeof item === 'object' && item !== null ? item.blockers : undefined;
                            const hasMeta =
                              typeof item === 'object' && item !== null &&
                              ('owner' in item || 'speaker' in item || 'deadline' in item || 'due' in item || 'blockers' in item);
                            const ownerMissing = hasMeta && isAbsentScalar(owner);
                            const deadlineMissing = hasMeta && isAbsentScalar(deadline);
                            const badges = [] as string[];
                            if (ownerMissing) badges.push('❌ Assign owner');
                            if (deadlineMissing) badges.push('⚠️ Define deadline');
                            if (hasMeta && !isAbsentScalar(blockers)) badges.push(`⚠️ Blocked by ${String(blockers).trim()}`);
                            return (
                              <li key={index} className="rounded-2xl border border-[#E5E7EB] bg-[#FBFBFB] p-4">
                                <p className="font-nunito text-sm text-[#25324B] leading-relaxed">{text}</p>
                                {hasMeta && (
                                  <div className="mt-2 space-y-1 text-xs text-[#4B5674]">
                                    <p><span className="text-[#6B7A96]">Owner:</span> {displayOwner(owner)}</p>
                                    <p><span className="text-[#6B7A96]">Deadline:</span> {displayDeadline(deadline)}</p>
                                  </div>
                                )}
                                {badges.length > 0 && (
                                  <div className="mt-2 flex flex-wrap gap-2 text-xs font-semibold">
                                    {badges.map((badge) => (
                                      <span key={badge} className="inline-flex items-center rounded-full bg-[#FEF3C7] px-2.5 py-1 text-[#92400E]">
                                        {badge}
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    )}
                  </div>

                  {/* Workspace Assignment */}
                  <div className="bg-white rounded-[12px] md:rounded-[18px] shadow-[0px_18px_30px_rgba(15,23,42,0.05)] p-4 md:p-6 lg:p-8">
                    <h2 className="font-nunito text-lg md:text-xl font-bold text-[#25324B] mb-4">
                      Assign to Workspace
                    </h2>

                    {assignmentSuccess && (
                      <div className="mb-4 p-3 rounded-lg bg-green-50 border border-green-200 text-green-700">
                        {assignmentSuccess}
                      </div>
                    )}

                    {assignmentError && (
                      <div className="mb-4 p-3 rounded-lg bg-red-50 border border-red-200 text-red-700">
                        {assignmentError}
                      </div>
                    )}

                    <div className="space-y-4">
                      <div>
                        <label className="flex flex-col gap-2 font-nunito text-sm font-semibold text-[#25324B]">
                          Select Workspace
                          <select
                            value={selectedWorkspaceId || ''}
                            onChange={(e) => setSelectedWorkspaceId(e.target.value || null)}
                            className="rounded-[10px] border border-[#A3AED0] px-4 py-3 font-normal text-[#25324B] focus:border-[#7C5CFF] focus:outline-none focus:ring-2 focus:ring-[#7C5CFF]/30"
                            disabled={isAssigning}
                          >
                            <option value="">Select a workspace</option>
                            {workspaces.map((ws) => (
                              <option key={ws.id} value={ws.id}>
                                {ws.name}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>

                      <button
                        type="button"
                        onClick={handleAssignWorkspace}
                        disabled={isAssigning || !selectedWorkspaceId}
                        className="w-full rounded-[10px] bg-[#327AAD] px-5 py-3 font-nunito text-base font-extrabold text-white transition hover:bg-[#286996] disabled:opacity-60 disabled:cursor-not-allowed"
                      >
                        {isAssigning ? 'Assigning...' : 'Assign to Workspace'}
                      </button>
                    </div>
                  </div>

                  {/* Transcription */}
                  <div className="bg-white rounded-[12px] md:rounded-[18px] shadow-[0px_18px_30px_rgba(15,23,42,0.05)] p-4 md:p-6 lg:p-8">
                    <div className="mb-4 flex items-center justify-between">
                      <h2 className="font-nunito text-lg md:text-xl font-bold text-[#25324B]">
                        Meeting Transcription
                      </h2>
                    </div>

                    <div className="relative mb-4">
                      <input
                        type="text"
                        value={transcriptionSearchQuery}
                        onChange={(e) => setTranscriptionSearchQuery(e.target.value)}
                        placeholder="Search transcript"
                        className="w-full rounded-lg border border-[#CBD3E3] bg-white px-9 py-2.5 font-nunito text-sm text-[#25324B] placeholder-[#94A3C1] focus:border-ellieBlue focus:outline-none focus:ring-2 focus:ring-ellieBlue/20"
                      />
                      <img
                        src={searchIcon}
                        alt="Search transcription"
                        className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 object-contain"
                      />
                    </div>

                    {loadingTranscript ? (
                      <div className="text-center py-8 text-gray-500">Loading transcript...</div>
                    ) : filteredTranscriptSegments.length === 0 ? (
                      <div className="text-center py-8 text-gray-500">
                        {transcriptionSearchQuery ? 'No transcript segments match your search' : 'No transcript available'}
                      </div>
                    ) : (
                      <div className="max-h-[420px] space-y-3 overflow-y-auto pr-1">
                        {filteredTranscriptSegments.map((segment: any, index: number) => (
                          <div key={segment.id || index} className="flex gap-4">
                            <div className="flex-shrink-0">
                              <div className="w-10 h-10 rounded-full bg-[#327AAD]/10 flex items-center justify-center">
                                <span className="font-nunito text-sm font-semibold text-[#327AAD]">
                                  {segment.speaker?.charAt(0) || '?'}
                                </span>
                              </div>
                            </div>
                            <div className="flex-1">
                              <div className="font-nunito text-sm font-semibold text-[#25324B] mb-1">
                                {segment.speaker || 'Unknown Speaker'}
                              </div>
                              <div className="font-nunito text-sm text-[#4B5674]">
                                {segment.text}
                              </div>
                              {segment.start && (
                                <div className="font-nunito text-xs text-[#6B7A96] mt-1">
                                  {new Date(segment.start * 1000).toLocaleTimeString()}
                                </div>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="bg-white rounded-[12px] md:rounded-[18px] shadow-[0px_18px_30px_rgba(15,23,42,0.05)] p-4 md:p-6 lg:p-8">
                  <p className="text-center py-8 font-nunito text-sm text-[#6B7A96]">
                    Select a meeting to view details and assign to a workspace
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}

