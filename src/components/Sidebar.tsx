import { useGlobalStore } from '@/store/useGlobalStore';

import React, { useMemo } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Users, Settings, Home, MessageCircle, BookOpen, Tv, Bot, Video } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { ProfileAvatar } from '@/components/ProfileAvatar';
import { VerifiedBadge } from './VerifiedBadge';
import { useQueryClient } from '@tanstack/react-query';

const SidebarItem = React.memo<{ icon: React.ReactNode, label: string | React.ReactNode, to: string, badge?: number, onClick?: () => void }>(({ icon, label, to, badge, onClick }) => {
  const location = useLocation();
  const isActive = location.pathname === to;
  const handlePreload = () => {
    if (typeof window !== 'undefined' && (window as any).__preloadAppRoute) {
      (window as any).__preloadAppRoute(to);
    }
  };
  return (
    <Link 
      onClick={onClick} 
      onPointerDown={handlePreload}
      onMouseEnter={handlePreload}
      to={to} 
      className={`flex items-center gap-3 p-3 rounded-lg transition-colors ${isActive ? 'bg-[#e7f3ff] dark:bg-gray-800 text-[#1877F2] dark:text-blue-400' : 'hover:bg-gray-200 dark:hover:bg-gray-800 text-gray-700 dark:text-gray-300'}`}
    >
      <div className={`relative ${isActive ? 'text-[#1877F2]' : 'text-gray-500 dark:text-gray-400'}`}>
        {icon}
        {!!badge && badge > 0 && (
          <span className="absolute -top-1 -right-1 bg-red-500 text-white text-[9px] font-bold w-4 h-4 flex items-center justify-center rounded-full border-2 border-white dark:border-black animate-in zoom-in duration-300">
            {badge > 9 ? '9+' : badge}
          </span>
        )}
      </div>
      <span className="font-medium text-sm">{label}</span>
    </Link>
  );
});

const Sidebar: React.FC = () => {
  const { currentUser } = useAuth();
  const queryClient = useQueryClient();
  
  const messages = useGlobalStore((state) => state.messages);

  const totalUnread = useMemo(() => {
    if (!currentUser) return 0;
    const validMsgs = messages.filter(msg => {
      if (msg.is_read !== false) return false;
      if (msg.receiver_id !== currentUser.id || msg.sender_id === currentUser.id) return false;
      if (msg.deleted_for_everyone || (msg.deleted_for || []).includes(currentUser.id)) return false;
      return true;
    });
    
    const uniqueSenders = new Set(validMsgs.map(msg => msg.sender_id));
    return uniqueSenders.size;
  }, [messages, currentUser]);

  return (
    <aside className="hidden lg:flex flex-col w-[360px] h-[calc(100vh-56px)] sticky top-14 p-2 overflow-y-auto scrollbar-hide">
      <SidebarItem 
        icon={<ProfileAvatar userId={currentUser?.id || ''} defaultAvatar={currentUser?.avatar_url} name={currentUser?.display_name} className="w-8 h-8 rounded-full object-cover" />} 
        label={
          <div className="flex items-center gap-1">
            {currentUser?.display_name || 'Profile'}
            {currentUser?.is_verified && <VerifiedBadge />}
          </div>
        } 
        to={`/profile/${currentUser?.username || currentUser?.id}`}
      />
      <SidebarItem icon={<Home size={24} />} label="Home" to="/" />
      <SidebarItem icon={<BookOpen size={24} className="text-blue-500" />} label="Lab" to="/lab" />
      <SidebarItem icon={<Bot size={24} className="text-indigo-500" />} label="Nexto" to="/nexto" />
      <SidebarItem icon={<Users size={24} />} label="Friends" to="/friends" />
      <SidebarItem 
        icon={<MessageCircle size={24} />} 
        label="Inbox" 
        to="/messages" 
        badge={totalUnread} 
        onClick={() => {
          try { localStorage.setItem('inbox_cleared_at', Date.now().toString()); } catch {}
          queryClient.setQueryData(['totalUnread'], 0);
        }}
      />
      <SidebarItem icon={<Tv size={24} className="text-purple-500" />} label="Cinema" to="/cinema" />
      <SidebarItem icon={<Video size={24} className="text-emerald-500" />} label="Meet" to="/meet" />
      <SidebarItem icon={<div className="relative p-1.5 rounded-xl bg-gradient-to-tr from-pink-500 via-red-500 to-yellow-500 text-white shadow-md shadow-pink-500/20"><svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M20.2 6 3 11l-.9-2.4c-.3-1.1.3-2.2 1.3-2.5l13.5-4c1.1-.3 2.2.3 2.5 1.3Z"/><path d="m6.2 5.3 3.1 3.9"/><path d="m12.4 3.4 3.1 4"/><path d="M3 11h18v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/></svg></div>} label={<span className="font-bold bg-clip-text text-transparent bg-gradient-to-r from-pink-500 to-orange-500">Reels</span>} to="/reels" />
      <SidebarItem icon={<div className="p-1 rounded-lg bg-gradient-to-tr from-[#1877F2] to-indigo-600 text-white"><svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275Z"/></svg></div>} label={<span className="font-bold text-transparent bg-clip-text bg-gradient-to-r from-blue-600 to-indigo-600 dark:from-blue-400 dark:to-indigo-300">Features</span>} to="/features" />
      <SidebarItem icon={<Settings size={24} />} label="Settings" to="/settings" />

      <div className="mt-auto p-4 text-[12px] text-gray-500 dark:text-gray-400 space-y-1">
        <p className="font-bold text-gray-700 dark:text-gray-300">Next · Nexto</p>
        <p>by Abdullah Al Mamun (ceoofnext)</p>
        <div className="flex flex-wrap gap-x-2 gap-y-0.5 pt-1 text-[11px]">
          <Link to="/features" className="hover:underline">Features</Link>
          <span>·</span>
          <Link to="/child-safety" className="hover:underline">Child Safety</Link>
          <span>·</span>
          <Link to="/about" className="hover:underline">About</Link>
          <span>·</span>
          <span>© 2026</span>
        </div>
      </div>
    </aside>
  );
};

export default React.memo(Sidebar);
