import React, { useEffect, useState, useMemo, useRef } from 'react';
import { Bell, Heart, MessageSquare, UserPlus, Eye, MessageCircle, Check, CheckCircle } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useNavigate } from 'react-router-dom';
import { ProfileAvatar } from '@/components/ProfileAvatar';
import { formatTime } from '@/lib/utils';
import { useGlobalStore } from '@/store/useGlobalStore';
import { localDB } from '@/lib/dexie';
import { db } from '@/lib/firebase';

const Notifications: React.FC = () => {
  const { currentUser } = useAuth();
  const navigate = useNavigate();

  // Single Source of Truth from global store
  const storeNotifications = useGlobalStore((state) => state.notifications);
  const storeMessages = useGlobalStore((state) => state.messages);
  const markNotificationAsRead = useGlobalStore((state) => state.markNotificationAsRead);
  const markAllNotificationsAsRead = useGlobalStore((state) => state.markAllNotificationsAsRead);
  const markChatAsRead = useGlobalStore((state) => state.markChatAsRead);

  const [profilesCache, setProfilesCache] = useState<Record<string, any>>({});
  const profilesCacheRef = useRef(profilesCache);
  const fetchingRefs = useRef(new Set<string>());

  useEffect(() => {
    profilesCacheRef.current = profilesCache;
  }, [profilesCache]);

  // Combine notifications & unread messages directly from store state (Zero latency)
  const notifications = useMemo(() => {
    if (!currentUser?.id) return [];

    const locallyReadIds = new Set<string>(
      JSON.parse(localStorage.getItem('read_msg_ids_' + currentUser.id) || '[]')
    );

    // Filter unread incoming messages
    const validMsgs = storeMessages.filter((msg: any) => {
      if (msg.receiver_id !== currentUser.id) return false;
      if (msg.is_read) return false;
      if (msg.deleted_for_everyone || (msg.deleted_for || []).includes(currentUser.id)) return false;
      if (locallyReadIds.has(msg.id)) return false;
      return true;
    });

    const msgSenders = new Set<string>();
    const msgNotifs: any[] = [];

    validMsgs.forEach((msg: any) => {
      if (!msgSenders.has(msg.sender_id)) {
        msgSenders.add(msg.sender_id);
        msgNotifs.push({
          id: `msg-${msg.id}`,
          type: 'message',
          sender_id: msg.sender_id,
          created_at: msg.created_at,
          is_read: false,
          real_msg_id: msg.id,
          content: msg.content || msg.text || 'sent you a message'
        });
      }
    });

    const combined = [...storeNotifications, ...msgNotifs]
      .sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime())
      .slice(0, 50);

    return combined.map((n: any) => {
      const sender = profilesCache[n.sender_id] || null;
      return {
        ...n,
        sender: sender || n.sender || null,
        sender_name: n.sender_name || sender?.display_name || sender?.name,
        sender_username: n.sender_username || sender?.username,
        sender_avatar: n.sender_avatar || sender?.avatar_url
      };
    });
  }, [currentUser, storeNotifications, storeMessages, profilesCache]);

  // Asynchronously resolve unknown profile senders from Dexie and Firestore (chunked)
  useEffect(() => {
    if (!currentUser) return;
    const fetchMissingProfiles = async () => {
      const senderIds = [...new Set(notifications.map(n => n.sender_id).filter(Boolean))];
      const missingIds = senderIds.filter(id => !profilesCacheRef.current[id] && !fetchingRefs.current.has(id));
      if (missingIds.length === 0) return;

      missingIds.forEach(id => fetchingRefs.current.add(id));

      const newProfiles: any[] = [];

      // Check Dexie first
      for (const id of missingIds) {
        try {
          const localUser = await localDB.users.get(id);
          if (localUser) {
            newProfiles.push(localUser);
          }
        } catch (_) {}
      }

      const stillMissing = missingIds.filter(id => !newProfiles.some(p => p.id === id));
      if (stillMissing.length > 0) {
        try {
          const { collection, query, where, documentId, getDocs, doc, getDoc } = await import('firebase/firestore');
          for (let i = 0; i < stillMissing.length; i += 30) {
            const chunk = stillMissing.slice(i, i + 30);
            try {
              const q = query(collection(db, 'profiles'), where(documentId(), 'in', chunk));
              const snap = await getDocs(q);
              snap.docs.forEach(d => {
                const data = { id: d.id, ...d.data() };
                newProfiles.push(data);
                localDB.users.put(data as any).catch(() => {});
              });
            } catch (err) {
              for (const id of chunk) {
                try {
                  const dSnap = await getDoc(doc(db, 'profiles', id));
                  if (dSnap.exists()) {
                    const data = { id: dSnap.id, ...dSnap.data() };
                    newProfiles.push(data);
                    localDB.users.put(data as any).catch(() => {});
                  }
                } catch (_) {}
              }
            }
          }
        } catch (e) {
          console.warn("Error fetching missing profile data for notifications:", e);
        }
      }

      if (newProfiles.length > 0) {
        setProfilesCache(prev => {
          const next = { ...prev };
          newProfiles.forEach(p => { next[p.id] = p; });
          return next;
        });
      }
    };

    fetchMissingProfiles();
  }, [currentUser, notifications]);

  const handleMarkAsRead = async (item: any) => {
    if (item?.real_msg_id || item?.type === 'message') {
      if (item.sender_id) {
        await markChatAsRead(item.sender_id);
      }
      if (currentUser?.id && item.real_msg_id) {
        const key = 'read_msg_ids_' + currentUser.id;
        const list: string[] = JSON.parse(localStorage.getItem(key) || '[]');
        if (!list.includes(item.real_msg_id)) {
          list.push(item.real_msg_id);
          localStorage.setItem(key, JSON.stringify(list.slice(-100)));
        }
      }
    } else if (item?.id && !item.id.toString().startsWith('msg-')) {
      await markNotificationAsRead(item.id);
    }
  };

  const handleMarkAllAsRead = async () => {
    if (!currentUser?.id) return;
    await markAllNotificationsAsRead(currentUser.id);

    // Also mark any unread messages from active senders
    const unreadSenders = new Set(
      storeMessages
        .filter(m => m.receiver_id === currentUser.id && !m.is_read)
        .map(m => m.sender_id)
    );
    for (const senderId of unreadSenders) {
      await markChatAsRead(senderId);
    }
  };

  const getIcon = (type: string) => {
    switch (type) {
      case 'like': return <Heart className="text-red-500" size={20} />;
      case 'comment': return <MessageSquare className="text-blue-500" size={20} />;
      case 'friend_request': return <UserPlus className="text-green-500" size={20} />;
      case 'friend_accept': return <CheckCircle className="text-blue-500" size={20} />;
      case 'story_view': return <Eye className="text-purple-500" size={20} />;
      case 'message': return <MessageCircle className="text-yellow-500" size={20} />;
      default: return <Bell className="text-gray-500" size={20} />;
    }
  };

  const getMessage = (n: any) => {
    const name = n.sender?.display_name || n.sender_name || n.sender?.name || 'Someone';
    const username = n.sender?.username || n.sender_username;
    const usernameTag = username ? ` (@${username})` : '';
    const userLabel = `${name}${usernameTag}`;

    switch (n.type) {
      case 'like': return <><span className="font-bold">{userLabel}</span> liked your post.</>;
      case 'comment': return <><span className="font-bold">{userLabel}</span> commented on your post{n.content ? `: "${n.content.slice(0, 35)}"` : '.'}</>;
      case 'friend_request': return <><span className="font-bold">{userLabel}</span> sent you a friend request.</>;
      case 'friend_accept': return <><span className="font-bold">{userLabel}</span> accepted your friend request.</>;
      case 'story_view': return <><span className="font-bold">{userLabel}</span> viewed your story.</>;
      case 'message': return <><span className="font-bold">{userLabel}</span>: {n.content || 'sent you a message.'}</>;
      default: return <><span className="font-bold">{userLabel}</span> interacted with you.</>;
    }
  };

  const handleNotificationClick = async (n: any) => {
    await handleMarkAsRead(n);

    if (n.type === 'friend_request' || n.type === 'friend_accept') navigate('/friends');
    else if (n.type === 'message') navigate(`/messages?user=${n.sender_id}`, { state: { userId: n.sender_id } });
    else if (n.type === 'story_view') navigate('/');
    else if (n.post_id) navigate(`/post/${n.post_id}`);
    else navigate(`/profile/${currentUser?.username}`);
  };

  const hasUnread = notifications.some((n: any) => !n.is_read);

  return (
    <div className="max-w-[800px] mx-auto py-8 px-4">
      <div className="flex items-center justify-between mb-8">
        <h1 className="text-3xl font-black text-gray-900 dark:text-white">Notifications</h1>
        {hasUnread && (
          <button 
            onClick={handleMarkAllAsRead} 
            className="text-[#1877F2] font-bold hover:underline flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Check size={18} /> Mark all as read
          </button>
        )}
      </div>

      {notifications.length === 0 ? (
        <div className="text-center p-20 bg-white dark:bg-black rounded-2xl shadow-sm border border-gray-100 dark:border-gray-800">
          <Bell size={48} className="mx-auto text-gray-300 mb-4" />
          <p className="text-gray-500 font-bold text-lg">No notifications yet.</p>
        </div>
      ) : (
        <div className="bg-white dark:bg-black rounded-2xl shadow-sm border border-gray-100 dark:border-gray-800 overflow-hidden divide-y divide-gray-100 dark:divide-gray-800">
          {notifications.map((n: any) => (
            <div 
              key={n.id} 
              onClick={() => handleNotificationClick(n)}
              className={`p-4 flex items-start gap-4 cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-900 transition-colors ${!n.is_read ? 'bg-blue-50/50 dark:bg-blue-900/10' : ''}`}
            >
              <div className="relative">
                <ProfileAvatar 
                  userId={n.sender_id} 
                  defaultAvatar={n.sender?.avatar_url || n.sender_avatar} 
                  name={n.sender?.display_name || n.sender_name} 
                  className="w-12 h-12 rounded-full object-cover" 
                />
                <div className="absolute -bottom-1 -right-1 bg-white dark:bg-black rounded-full p-0.5 shadow-sm">
                  {getIcon(n.type)}
                </div>
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-gray-900 dark:text-gray-100 text-sm leading-snug">{getMessage(n)}</p>
                <p className="text-xs text-gray-500 mt-1 font-medium">{formatTime(n.created_at, { showYear: true })}</p>
              </div>
              {!n.is_read && <div className="w-2.5 h-2.5 bg-[#1877F2] rounded-full mt-2 shrink-0" />}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default Notifications;
