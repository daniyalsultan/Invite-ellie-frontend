import { ReactNode } from 'react';
import { DashboardHeader } from './DashboardHeader';
import { Sidebar } from './Sidebar';
import { useProfile } from '../../context/ProfileContext';
import reactLogo from '../../assets/user.png';

export interface DashboardLayoutProps {
  children: ReactNode;
  activeTab?: string;
  userName?: string;
  userEmail?: string;
  userAvatar?: string;
}

export function DashboardLayout({
  children,
  activeTab,
  userName,
  userEmail,
  userAvatar,
}: DashboardLayoutProps): JSX.Element {
  const { profile } = useProfile();

  const derivedName =
    userName ??
    ([profile?.first_name, profile?.last_name].filter(Boolean).join(' ').trim() || undefined);
  const derivedEmail = userEmail ?? profile?.email ?? undefined;
  const derivedAvatar = userAvatar ?? profile?.avatar_url ?? reactLogo;

  return (
    <div className="flex flex-col h-screen bg-gray-50">
      <DashboardHeader userName={derivedName} userEmail={derivedEmail} userAvatar={derivedAvatar} />

      <div className="flex flex-1 overflow-hidden">
        <Sidebar activeTab={activeTab} />
        <main className="flex-1 overflow-y-auto bg-white">
          {children}
        </main>
      </div>
    </div>
  );
}

