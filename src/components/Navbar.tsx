
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { Home, Users, MessageCircle, Bell, User, LogOut, Menu, BookOpen, Tv, LogIn } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { doc, getDoc, updateDoc, deleteDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { VerifiedBadge } from './VerifiedBadge';
import { ProfileAvatar } from './ProfileAvatar';
import { useGlobalStore } from '@/store/useGlobalStore';

const Navbar: React.FC = () => {
  const { currentUser, logout } = useAuth();
  const openAuthModal = useGlobalStore((state) => state.openAuthModal);
  const [showDropdown, setShowDropdown] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();

  const storeNotifications = useGlobalStore((state) => state.notifications);
  const storeMessages = useGlobalStore((state) => state.messages);
  const [profilesCache, setProfilesCache] = useState<Record<string, any>>({});

  const notifications = useMemo(() => {
    if (!currentUser?.id) return [];
    
    const validMsgs = storeMessages.filter(msg => {
      if (msg.is_read !== false) return false;
      if (msg.deleted_for_everyone || (msg.deleted_for || []).includes(currentUser.id)) return false;
      return true;
    });

    const msgSenders = new Set();
    const msgNotifs: any[] = [];
    
    validMsgs.forEach(msg => {
      if (!msgSenders.has(msg.sender_id)) {
        msgSenders.add(msg.sender_id);
        msgNotifs.push({
          id: `msg-${msg.id}`,
          type: 'message',
          sender_id: msg.sender_id,
          created_at: msg.created_at,
          is_read: false,
          real_msg_id: msg.id
        });
      }
    });

    const combined = [...storeNotifications, ...msgNotifs]
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      .slice(0, 15);

    return combined.map(n => {
      const sender = profilesCache[n.sender_id] || null;
      const displayName = n.sender_name || sender?.display_name || 'Someone';
      const username = n.sender_username || sender?.username || '';
      const usernameTag = username ? ` (@${username})` : '';
      const avatar = n.sender_avatar || sender?.avatar_url;

      let text = `${displayName}${usernameTag} interacted with you.`;
      let link = `/profile/${currentUser.username}`;
      
      if (n.type === 'friend_request') {
        text = `${displayName}${usernameTag} sent you a friend request.`;
        link = '/friends';
      } else if (n.type === 'friend_accept') {
        text = `${displayName}${usernameTag} accepted your friend request.`;
        link = '/friends';
      } else if (n.type === 'message') {
        text = `${displayName}${usernameTag}: ${n.content || 'Sent a message'}`;
        link = `/messages?user=${n.sender_id}`;
      } else if (n.type === 'like') {
        text = `${displayName}${usernameTag} liked your post.`;
        if (n.post_id) link = `/post/${n.post_id}`;
      } else if (n.type === 'comment') {
        text = `${displayName}${usernameTag} commented on your post: ${n.content ? `"${n.content.slice(0, 30)}"` : ''}`;
        if (n.post_id) link = `/post/${n.post_id}`;
      }

      return {
        id: n.id,
        sender_id: n.sender_id,
        display_name: displayName,
        username: username,
        type: n.type,
        text,
        avatar,
        link,
        state: n.type === 'message' ? { userId: n.sender_id } : undefined,
        created_at: n.created_at,
        is_seen: !!n.is_read,
        real_msg_id: n.real_msg_id
      };
    });
  }, [currentUser, storeNotifications, storeMessages, profilesCache]);

  // Fetch unknown profiles
  const profilesCacheRef = useRef(profilesCache);
  const fetchingRefs = useRef(new Set<string>());
  
  useEffect(() => {
    profilesCacheRef.current = profilesCache;
  }, [profilesCache]);

  useEffect(() => {
    if (!currentUser) return;
    const fetchMissingProfiles = async () => {
      const combined = [...storeNotifications, ...storeMessages.filter(m => m.is_read === false)];
      const senderIds = [...new Set(combined.map(n => n.sender_id).filter(Boolean))];
      
      const missingIds = senderIds.filter(id => !profilesCacheRef.current[id as string] && !fetchingRefs.current.has(id as string));
      if (missingIds.length === 0) return;

      missingIds.forEach(id => fetchingRefs.current.add(id as string));

      const newProfiles: any[] = [];
      const { collection, query, where, getDocs } = await import('firebase/firestore');
      
      // Process in chunks of 30 for 'in' queries
      for (let i = 0; i < missingIds.length; i += 30) {
        const chunk = missingIds.slice(i, i + 30);
        try {
          // In Firestore, id is __name__ but we can also use 'id' if we store it. Better to just fetch one by one if not __name__ or use documentId()
          // We will use the helper if possible, or just standard query
          const { documentId } = await import('firebase/firestore');
          const q = query(collection(db, 'profiles'), where(documentId(), 'in', chunk));
          const snap = await getDocs(q);
          snap.docs.forEach(d => {
            newProfiles.push({ id: d.id, ...d.data() });
          });
        } catch (err) {
          console.warn("Chunk fetch error:", err);
          // If documentId() fails in older SDKs, fallback to one-by-one:
          for (const id of chunk) {
             try {
                const { doc, getDoc } = await import('firebase/firestore');
                const dSnap = await getDoc(doc(db, 'profiles', id as string));
                if (dSnap.exists()) {
                   newProfiles.push({ id: dSnap.id, ...dSnap.data() });
                }
             } catch(e) {}
          }
        }
      }
      
      if (newProfiles.length > 0) {
        setProfilesCache(prev => {
          const next = { ...prev };
          newProfiles.forEach((p: any) => { next[p.id] = p; });
          return next;
        });
      }
    };
    fetchMissingProfiles();
  }, [storeNotifications, storeMessages, currentUser]);

  const markNotificationAsRead = useGlobalStore((state) => state.markNotificationAsRead);
  const markAllNotificationsAsRead = useGlobalStore((state) => state.markAllNotificationsAsRead);
  const markChatAsRead = useGlobalStore((state) => state.markChatAsRead);

  const handleNotificationsClick = async () => {
    const opening = !showNotifications;
    setShowNotifications(opening);
    setShowDropdown(false);
  };
 
  const handleNotificationClick = async (e: React.MouseEvent, notif: any) => {
    setShowNotifications(false);
    
    if (notif.type === 'message') {
      e.preventDefault();
      await markChatAsRead(notif.sender_id);
      navigate(`/messages?user=${notif.sender_id}`, { state: { userId: notif.sender_id } });
    } else if (notif.id && !notif.id.toString().startsWith('msg-')) {
      await markNotificationAsRead(notif.id);
    }
  };

  return (
    <nav className="fixed top-0 left-0 right-0 h-14 bg-white/90 dark:bg-black/90 backdrop-blur-md border-b border-gray-100 dark:border-gray-800 z-[100] transition-colors safe-top">
      <div className="max-w-[1920px] mx-auto h-full px-4 flex items-center justify-between">
      <div className="flex items-center gap-2">
        <Link to="/" className="flex items-center">
          <img src="https://i.postimg.cc/wxwt5tsk/retouch-2026030721254774.png" alt="Next" className="h-8 w-auto" />
        </Link>
      </div>

      <div className="flex items-center justify-end gap-1 relative">
        <Link 
          to="/cinema"
          className="p-2 rounded-full hover:bg-black/5 dark:hover:bg-white/5 transition-colors text-black dark:text-white"
          title="Watch Party"
        >
          <Tv size={24} />
        </Link>
        <Link 
          to="/lab"
          className="p-2 rounded-full hover:bg-black/5 dark:hover:bg-white/5 transition-colors text-black dark:text-white"
          title="Lab (E-Books)"
        >
          <BookOpen size={24} />
        </Link>
        {!currentUser ? (
          <button
            type="button"
            onClick={() => navigate('/login')}
            className="flex items-center gap-2 bg-[#1877F2] hover:bg-[#166fe5] text-white text-xs sm:text-sm font-bold px-4 py-1.5 rounded-full shadow-md shadow-blue-500/20 transition-all active:scale-[0.98]"
          >
            <LogIn size={16} />
            <span>Log In</span>
          </button>
        ) : (
          <>
            <button 
              onClick={handleNotificationsClick}
              className={`p-2 rounded-full hover:bg-black/5 dark:hover:bg-white/5 transition-colors relative ${showNotifications ? 'text-[#1877F2] bg-blue-50 dark:bg-blue-900/30' : 'text-black dark:text-white'}`}
            >
              <Bell size={24} fill={showNotifications ? "currentColor" : "none"} />
              {notifications.filter(n => !n.is_seen).length > 0 && (
                <span className="absolute top-1.5 right-1.5 bg-red-500 text-white text-[10px] rounded-full w-4 h-4 flex items-center justify-center font-bold border-2 border-white dark:border-black">
                  {notifications.filter(n => !n.is_seen).length}
                </span>
              )}
            </button>

            <button 
              onClick={() => { setShowDropdown(!showDropdown); setShowNotifications(false); }}
              className={`p-2 rounded-full hover:bg-black/5 dark:hover:bg-white/5 transition-colors ${showDropdown ? 'text-[#1877F2] bg-blue-50 dark:bg-blue-900/30' : 'text-black dark:text-white'}`}
            >
              <Menu size={24} />
            </button>
          </>
        )}

        {/* Notifications Dropdown */}
        {showNotifications && (
          <div className="absolute top-14 right-0 w-80 bg-white/90 dark:bg-black/90 backdrop-blur-xl rounded-2xl shadow-2xl border border-white/20 dark:border-gray-800 p-2 animate-in fade-in zoom-in-95 duration-150 z-[60]">
            <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100 dark:border-gray-800 mb-2">
              <h3 className="font-black text-xl text-gray-900 dark:text-white">Notifications</h3>
              {notifications.some(n => !n.is_seen) && (
                <button
                  onClick={async () => {
                    if (currentUser?.id) {
                      await markAllNotificationsAsRead(currentUser.id);
                    }
                  }}
                  className="text-xs text-[#1877F2] hover:underline font-bold transition-colors cursor-pointer"
                >
                  Mark all as read
                </button>
              )}
            </div>
            <div className="max-h-[400px] overflow-y-auto scrollbar-hide">
              {notifications.length === 0 ? (
                <div className="p-8 text-center text-gray-500 flex flex-col items-center gap-3">
                  <Bell size={40} className="opacity-20" />
                  <p className="font-bold">No new notifications</p>
                </div>
              ) : (
                notifications.map(notif => (
                  <Link 
                    key={notif.id} 
                    to={notif.link}
                    state={notif.state}
                    onClick={(e) => handleNotificationClick(e, notif)}
                    className="flex items-start gap-3 p-3 hover:bg-gray-100/50 dark:hover:bg-gray-800/50 rounded-xl transition-colors"
                  >
                    <ProfileAvatar userId={notif.sender_id || ''} defaultAvatar={notif.avatar || undefined} name={notif.display_name || notif.username || 'User'} className="w-12 h-12 rounded-full object-cover border dark:border-gray-700 shadow-sm" />
                    <div className="flex-1">
                      <p className="text-sm text-gray-900 dark:text-white font-medium leading-tight">{notif.text}</p>
                      <p className="text-xs text-[#1A2933] dark:text-blue-400 font-bold mt-1">
                        {new Date(notif.created_at).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true })}
                      </p>
                    </div>
                  </Link>
                ))
              )}
            </div>
          </div>
        )}

        {/* Menu Dropdown */}
        {showDropdown && (
          <div className="absolute top-14 right-0 w-64 bg-white/90 dark:bg-black/90 backdrop-blur-xl rounded-2xl shadow-2xl border border-white/20 dark:border-gray-800 p-2 animate-in fade-in zoom-in-95 duration-150 z-[60]">
            <Link to={`/profile/${currentUser?.username}`} className="flex items-center gap-3 p-3 hover:bg-gray-100/50 dark:hover:bg-gray-800/50 rounded-xl transition-colors" onClick={() => setShowDropdown(false)}>
              <ProfileAvatar userId={currentUser?.id || ''} defaultAvatar={currentUser?.avatar_url || undefined} name={currentUser?.display_name || currentUser?.username || 'User'} className="w-10 h-10 rounded-full object-cover border dark:border-gray-700 shadow-sm" />
              <div>
                <p className="font-bold text-sm text-gray-900 dark:text-white flex items-center gap-1">
                  See Profile
                  {currentUser?.is_verified && <VerifiedBadge />}
                </p>
                <p className="text-xs text-gray-500">@{currentUser?.display_name}</p>
              </div>
            </Link>
            <div className="h-px bg-gray-100 dark:bg-gray-800 my-2" />
            <Link to="/settings" className="flex items-center gap-3 p-3 hover:bg-gray-100/50 dark:hover:bg-gray-800/50 rounded-xl transition-colors" onClick={() => setShowDropdown(false)}>
              <div className="bg-gray-100 dark:bg-gray-800 p-2 rounded-full"><User size={20} className="text-gray-600 dark:text-gray-300" /></div>
              <span className="font-bold text-sm text-gray-700 dark:text-gray-200">Settings</span>
            </Link>
            <Link to="/features" className="flex items-center gap-3 p-3 hover:bg-blue-50/50 dark:hover:bg-blue-950/30 rounded-xl transition-colors" onClick={() => setShowDropdown(false)}>
              <div className="bg-blue-50 dark:bg-blue-900/30 p-2 rounded-full text-[#1877F2]">
                <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275Z"/></svg>
              </div>
              <div className="flex flex-col">
                <span className="font-bold text-sm text-[#1877F2]">12 Core Features</span>
                <span className="text-[10px] text-gray-500">Explore High-Tech Ecosystem</span>
              </div>
            </Link>
            <button 
              onClick={() => { logout(); setShowDropdown(false); navigate('/login'); }}
              className="flex items-center gap-3 w-full p-3 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-xl text-left text-red-600 transition-colors mt-1"
            >
              <div className="bg-red-50 dark:bg-red-900/30 p-2 rounded-full"><LogOut size={20} /></div>
              <span className="font-bold text-sm">Log Out</span>
            </button>
          </div>
        )}
      </div>
      </div>
    </nav>
  );
};

export default Navbar;
