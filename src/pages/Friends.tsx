import React, { useState, useEffect } from 'react';
import { UserMinus, MessageSquare, Check, X, UserPlus, Search, Users, Ban, UserCheck } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { db } from '../lib/firebase';
import { collection, query, where, getDocs, updateDoc, doc, getDoc, deleteDoc, addDoc, onSnapshot, or, limit } from 'firebase/firestore';
import { useNavigate } from 'react-router-dom';
import { VerifiedBadge } from '@/components/VerifiedBadge';
import { ProfileAvatar } from '@/components/ProfileAvatar';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { redis } from '@/lib/redis';
import { triggerNotification } from '@/services/notificationService';
import { localDB, getBase64Image, LocalFriend } from '@/lib/dexie';
import { toast } from 'sonner';

const Friends: React.FC = () => {
  const { currentUser } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTab, setActiveTab] = useState<'friends' | 'requests' | 'discover' | 'blocked'>('discover');

  const [localPendingRequests, setLocalPendingRequests] = useState<Record<string, boolean>>({});
  const [localCancelledRequests, setLocalCancelledRequests] = useState<Record<string, boolean>>({});
  const [localAcceptedRequests, setLocalAcceptedRequests] = useState<Record<string, boolean>>({});
  const [localDeletedRequests, setLocalDeletedRequests] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!currentUser) return;

    // Always attach the listener so new friends appear instantly.
    const q = query(collection(db, 'friendships'), or(where('sender_id', '==', currentUser.id), where('receiver_id', '==', currentUser.id)));
    const unsub = onSnapshot(q, (snapshot) => {
      // Re-fetch in background to update Dexie and UI if changes occur
      queryClient.invalidateQueries({ queryKey: ['friends'] });
    }, (error) => {
      console.warn("friendships onSnapshot error:", error);
    });

    return () => unsub();
  }, [currentUser, queryClient]);

  const { data: friendsData, isLoading: loading } = useQuery({
    queryKey: ['friends', searchQuery],
    queryFn: async () => {
      if (!currentUser?.id) return { requests: [], friends: [], discovery: [], blockedUsers: [] };

      const cacheKey = `friends_cache_${currentUser.id}_${searchQuery.trim()}`;

      let allRel: any[] = [];
      let profSnapDocs: any[] = [];
      try {
        const qRel = query(
          collection(db, 'friendships'),
          or(where('sender_id', '==', currentUser.id), where('receiver_id', '==', currentUser.id))
        );
        const qProf = query(collection(db, 'profiles'), limit(100));
        const [relSnap, profSnap] = await Promise.all([getDocs(qRel), getDocs(qProf)]);
        allRel = relSnap.docs.map(d => ({ id: d.id, ...d.data() }) as any);
        profSnapDocs = profSnap.docs;
      } catch (fetchErr) {
        console.warn("Firestore friends fetch failed, falling back to Dexie cache:", fetchErr);
        const localFriends = await localDB.friends.toArray().catch(() => []);
        return {
          requests: localFriends.filter(f => f.status === 'pending' && !f.is_pending),
          friends: localFriends.filter(f => f.status === 'accepted'),
          blockedUsers: localFriends.filter(f => f.status === 'blocked'),
          discovery: []
        };
      }

      const allProfTemp = profSnapDocs.map(d => ({ id: d.id, ...d.data() }) as any).filter(p => p.id !== currentUser.id && !p.is_group);
      
      allProfTemp.sort((a, b) => {
        let timeA = 0; let timeB = 0;
        if (a.created_at) timeA = typeof a.created_at.toDate === 'function' ? a.created_at.toDate().getTime() : new Date(a.created_at).getTime();
        if (b.created_at) timeB = typeof b.created_at.toDate === 'function' ? b.created_at.toDate().getTime() : new Date(b.created_at).getTime();
        return timeB - timeA;
      });

      let allProf = allProfTemp;
      if (searchQuery.trim()) {
         const sq = searchQuery.toLowerCase();
         allProf = allProfTemp.filter(p => 
            p.display_name?.toLowerCase().includes(sq) || p.username?.toLowerCase().includes(sq)
         );
      }

      const profMap = new Map(allProf.map((p: any) => [p.id, p]));
      
      const missingProfIds = allRel
        .map(rel => rel.sender_id === currentUser.id ? rel.receiver_id : rel.sender_id)
        .filter(id => !profMap.has(id));

      if (missingProfIds.length > 0) {
        // 2. Friends Center Batching: Stop querying profiles individually inside loops.
        // Use batched array queries (e.g., Firestore where('id', 'in', batchOfIds))
        const missingProfs = [];
        for (let i = 0; i < missingProfIds.length; i += 30) {
           const batch = missingProfIds.slice(i, i + 30);
           const batchQ = query(collection(db, 'profiles'), where('__name__', 'in', batch));
           const batchSnap = await getDocs(batchQ);
           batchSnap.docs.forEach(d => {
             const pData = { id: d.id, ...d.data() } as any;
             missingProfs.push(pData);
             localDB.users.put({
               id: d.id,
               name: pData.display_name || pData.name,
               display_name: pData.display_name || pData.name,
               username: pData.username || '',
               avatar: pData.avatar_url || pData.avatar || '',
               avatar_url: pData.avatar_url || pData.avatar || '',
               is_verified: !!pData.is_verified
             }).catch(() => {});
           });
        }
        
        missingProfs.forEach((p: any) => profMap.set(p.id, p));
      }

      const reqs: any[] = [];
      const frs: any[] = [];
      const blks: any[] = [];
      const disc: any[] = [];
      
      const relatedIds = new Set<string>([currentUser.id]);

      const dexieUpdates: LocalFriend[] = [];

      allRel.forEach(rel => {
        const otherId = rel.sender_id === currentUser.id ? rel.receiver_id : rel.sender_id;
        const otherProf = profMap.get(otherId);
        if (!otherProf) return;

        relatedIds.add(otherId);
        
        const localFriend: LocalFriend = {
          id: otherProf.id,
          friendship_id: rel.id,
          name: otherProf.display_name || '',
          username: otherProf.username || '',
          avatar: otherProf.avatar_url || '',
          status: rel.status,
          is_pending: rel.status === 'pending' && rel.sender_id === currentUser.id
        };
        dexieUpdates.push(localFriend);

        if (rel.status === 'accepted') {
          frs.push({ ...otherProf, friendship_id: rel.id });
        } else if (rel.status === 'pending') {
          if (rel.receiver_id === currentUser.id) {
            reqs.push({ ...otherProf, friendship_id: rel.id, profiles: otherProf });
          } else {
            disc.push({ ...otherProf, friendship_id: rel.id, is_pending: true });
          }
        } else if (rel.status === 'blocked') {
          blks.push({ ...otherProf, friendship_id: rel.id });
        }
      });

      allProf.forEach((p: any) => {
        if (!relatedIds.has(p.id)) {
          disc.push(p);
        }
      });

      const filterList = (list: any[]) => {
        if (!searchQuery.trim()) return list;
        const q = searchQuery.toLowerCase();
        return list.filter(p => {
          const target = p.profiles || p;
          const name = (target.display_name || '').toLowerCase();
          const user = (target.username || '').toLowerCase();
          return name.includes(q) || user.includes(q);
        });
      };

      const uniqueById = (list: any[]) => {
        const map = new Map();
        list.forEach(item => {
          const id = item.id;
          if (!map.has(id)) map.set(id, item);
        });
        return Array.from(map.values());
      };

      const result = {
        requests: uniqueById(filterList(reqs)),
        friends: uniqueById(filterList(frs)),
        blockedUsers: uniqueById(filterList(blks)),
        discovery: uniqueById(filterList(disc))
      };

      // Sync Dexie friends table cleanly when unfiltered
      if (!searchQuery.trim()) {
        try {
          await localDB.friends.clear();
          if (dexieUpdates.length > 0) {
            await localDB.friends.bulkPut(dexieUpdates);
          }
        } catch (err) {
          console.error("Dexie save error:", err);
        }
      }

      try {
        await redis.setex(cacheKey, 10, JSON.stringify(result));
      } catch (e) {
        console.warn('Redis write failed for friends cache', e);
      }

      return result;
    },
    staleTime: 10 * 1000,
    gcTime: Infinity,
  });

  const { requests = [], friends = [], discovery = [], blockedUsers = [] } = friendsData || {};

  const displayedRequests = requests.filter((r: any) => !localAcceptedRequests[r.friendship_id] && !localDeletedRequests[r.friendship_id]);
  
  const acceptedFriends = requests
    .filter((r: any) => localAcceptedRequests[r.friendship_id])
    .map((r: any) => ({
      id: r.id,
      display_name: r.profiles?.display_name || r.display_name,
      username: r.profiles?.username || r.username,
      avatar_url: r.profiles?.avatar_url || r.avatar_url,
      is_verified: r.profiles?.is_verified || r.is_verified,
      friendship_id: r.friendship_id
    }));
  
  const displayedFriends = [...friends, ...acceptedFriends].filter((f: any) => !localDeletedRequests[f.friendship_id]);

  const displayedDiscovery = discovery
    .map((p: any) => {
      let isPending = p.is_pending;
      if (localPendingRequests[p.id]) isPending = true;
      if (localCancelledRequests[p.id]) isPending = false;
      return { ...p, is_pending: isPending };
    })
    .filter((p: any) => !localDeletedRequests[p.friendship_id || p.id]);

  const handleStatus = async (id: string, status: 'accepted' | 'delete' | 'blocked') => {
    // Optimistic Local Delete for instant UI update
    if (status === 'delete') {
      try {
        await localDB.friends.where('friendship_id').equals(id).delete();
      } catch (e) {
        console.warn("Failed to delete from localDB", e);
      }
      setLocalDeletedRequests(prev => ({ ...prev, [id]: true }));
      // Attempt P2P Cascade Delete if possible (via global DataChannel if available)
      if ((window as any).cinemaPeers) {
        Object.values((window as any).cinemaPeers).forEach((peer: any) => {
          if (peer?.open) peer.send({ type: "DELETE_SYNC", id });
        });
      }
      if ((window as any).meetPeers) {
        Object.values((window as any).meetPeers).forEach((peer: any) => {
          if (peer?.open) peer.send({ type: "DELETE_SYNC", id });
        });
      }
    } else if (status === 'accepted') {
      setLocalAcceptedRequests(prev => ({ ...prev, [id]: true }));
      const reqToAccept = requests.find((r: any) => r.friendship_id === id);
      if (reqToAccept) {
        localDB.friends.put({
          id: reqToAccept.id,
          friendship_id: id,
          name: reqToAccept.display_name || reqToAccept.name || 'Friend',
          username: reqToAccept.username || '',
          avatar: reqToAccept.avatar_url || reqToAccept.avatar || '',
          status: 'accepted',
          is_pending: false
        }).catch(() => {});
      }
    }

    // Query Client optimistic Update as backup
    const previousData = queryClient.getQueryData(['friends', searchQuery]);
    queryClient.setQueryData(['friends', searchQuery], (old: any) => {
      if (!old) return old;
      if (status === 'delete') {
        return {
          ...old,
          requests: old.requests.filter((r: any) => r.friendship_id !== id),
          friends: old.friends.filter((f: any) => f.friendship_id !== id)
        };
      }
      if (status === 'accepted') {
        const acceptedReq = old.requests.find((r: any) => r.friendship_id === id);
        if (!acceptedReq) return old;
        return {
          ...old,
          requests: old.requests.filter((r: any) => r.friendship_id !== id),
          friends: [...old.friends.filter((f: any) => f.id !== acceptedReq.id), { ...acceptedReq, friendship_id: id, status: 'accepted' }]
        };
      }
      return old;
    });

    try {
      if (status === 'delete') {
          // Realtime Database Deletion from Firestore
          await deleteDoc(doc(db, 'friendships', id));
      } else {
          await updateDoc(doc(db, 'friendships', id), { status });
          
          if (status === 'accepted') {
            const docSnap = await getDoc(doc(db, 'friendships', id));
            if (docSnap.exists()) {
              const friendship = docSnap.data();
              const otherId = friendship.sender_id === currentUser?.id ? friendship.receiver_id : friendship.sender_id;
              const senderName = currentUser?.display_name || currentUser?.username || 'Someone';
              const usernameTag = currentUser?.username ? ` (@${currentUser.username})` : '';

              try {
                const otherDoc = await getDoc(doc(db, 'profiles', otherId));
                if (otherDoc.exists()) {
                  const p = otherDoc.data();
                  await localDB.friends.put({
                    id: otherId,
                    friendship_id: id,
                    name: p.display_name || p.name || 'Friend',
                    username: p.username || '',
                    avatar: p.avatar_url || p.avatar || '',
                    status: 'accepted',
                    is_pending: false
                  });
                  await localDB.users.put({
                    id: otherId,
                    display_name: p.display_name || p.name || 'Friend',
                    name: p.display_name || p.name || 'Friend',
                    username: p.username || '',
                    avatar_url: p.avatar_url || p.avatar || ''
                  });
                }
              } catch (_) {}

              await addDoc(collection(db, 'notifications'), {
                user_id: otherId,
                sender_id: currentUser?.id,
                sender_name: senderName,
                sender_username: currentUser?.username || '',
                sender_avatar: currentUser?.avatar_url || '',
                type: 'friend_accept',
                is_read: false,
                created_at: new Date().toISOString()
              });
              
              triggerNotification(
                otherId,
                `${senderName}${usernameTag}`,
                'accepted your friend request!',
                {
                  type: 'friend_accept',
                  sender_id: currentUser?.id,
                  sender_name: senderName,
                  sender_username: currentUser?.username || '',
                  sender_avatar: currentUser?.avatar_url || '',
                  url: '/friends'
                }
              );

              queryClient.invalidateQueries({ queryKey: ['notifications', otherId] });
            }
          }
      }
    } catch (err) {
      console.error("Error updating status:", err);
      // Revert states
      if (status === 'accepted') {
        setLocalAcceptedRequests(prev => ({ ...prev, [id]: false }));
        localDB.friends.where('friendship_id').equals(id).modify({ status: 'pending', is_pending: true }).catch(() => {});
      } else if (status === 'delete') {
        setLocalDeletedRequests(prev => ({ ...prev, [id]: false }));
      }
      queryClient.setQueryData(['friends', searchQuery], previousData);
      toast.error('Failed to update friend status. Please check your connection and try again.');
    }
  };

  const sendRequest = async (targetId: string) => {
    // Local state optimistic update for instant rendering
    setLocalPendingRequests(prev => ({ ...prev, [targetId]: true }));
    setLocalCancelledRequests(prev => ({ ...prev, [targetId]: false }));

    // Query Client optimistic Update as backup
    const previousData = queryClient.getQueryData(['friends', searchQuery]);
    queryClient.setQueryData(['friends', searchQuery], (old: any) => {
      if (!old) return old;
      const targetUser = old.discovery.find((u: any) => u.id === targetId);
      if (!targetUser) return old;
      return {
        ...old,
        discovery: old.discovery.map((u: any) => u.id === targetId ? { ...u, is_pending: true, friendship_id: 'temp-' + Date.now() } : u)
      };
    });

    try {
      await addDoc(collection(db, 'friendships'), { sender_id: currentUser?.id, receiver_id: targetId, status: 'pending' });
      const senderName = currentUser?.display_name || currentUser?.username || 'Someone';
      const usernameTag = currentUser?.username ? ` (@${currentUser.username})` : '';

      await addDoc(collection(db, 'notifications'), {
        user_id: targetId,
        sender_id: currentUser?.id,
        sender_name: senderName,
        sender_username: currentUser?.username || '',
        sender_avatar: currentUser?.avatar_url || '',
        type: 'friend_request',
        is_read: false,
        created_at: new Date().toISOString()
      });

      triggerNotification(
        targetId,
        `${senderName}${usernameTag}`,
        'sent you a friend request!',
        {
          type: 'friend_request',
          sender_id: currentUser?.id,
          sender_name: senderName,
          sender_username: currentUser?.username || '',
          sender_avatar: currentUser?.avatar_url || '',
          url: '/friends'
        }
      );

      queryClient.invalidateQueries({ queryKey: ['notifications', targetId] });
    } catch (err) {
      console.error("Error sending request:", err);
      // Revert states
      setLocalPendingRequests(prev => ({ ...prev, [targetId]: false }));
      queryClient.setQueryData(['friends', searchQuery], previousData);
      toast.error('Could not send friend request. Please try again.');
    }
  };

  const cancelRequest = async (friendshipId: string) => {
    // Local state optimistic update for instant rendering
    // Find the profile ID from discovery or requests
    const targetInDiscovery = discovery.find((u: any) => u.friendship_id === friendshipId);
    if (targetInDiscovery) {
      setLocalPendingRequests(prev => ({ ...prev, [targetInDiscovery.id]: false }));
      setLocalCancelledRequests(prev => ({ ...prev, [targetInDiscovery.id]: true }));
    }

    const previousData = queryClient.getQueryData(['friends', searchQuery]);
    queryClient.setQueryData(['friends', searchQuery], (old: any) => {
      if (!old) return old;
      return {
        ...old,
        discovery: old.discovery.map((u: any) => u.friendship_id === friendshipId ? { ...u, is_pending: false, friendship_id: null } : u),
        requests: old.requests.filter((u: any) => u.friendship_id !== friendshipId)
      };
    });
    try {
        await deleteDoc(doc(db, 'friendships', friendshipId));
    } catch(e) {
      console.error("Error cancelling request:", e);
      if (targetInDiscovery) {
        setLocalPendingRequests(prev => ({ ...prev, [targetInDiscovery.id]: true }));
        setLocalCancelledRequests(prev => ({ ...prev, [targetInDiscovery.id]: false }));
      }
      queryClient.setQueryData(['friends', searchQuery], previousData);
      toast.error('Could not cancel friend request. Please try again.');
    }
  };

  const blockUser = async (targetId: string, friendshipId?: string) => {
    try {
        if (friendshipId) {
            await updateDoc(doc(db, 'friendships', friendshipId), { status: 'blocked', sender_id: currentUser?.id, receiver_id: targetId });
        } else {
            await addDoc(collection(db, 'friendships'), { sender_id: currentUser?.id, receiver_id: targetId, status: 'blocked' });
        }
        toast.success('User blocked');
        // invalidated by onSnapshot
    } catch(e) {
        console.error("Error blocking user:", e);
        toast.error('Failed to block user. Please try again.');
    }
  };

  const unblockUser = async (friendshipId: string) => {
      try {
          await deleteDoc(doc(db, 'friendships', friendshipId));
          toast.success('User unblocked');
          // invalidated by onSnapshot
      } catch(e) {
          console.error("Error unblocking user:", e);
          toast.error('Failed to unblock user. Please try again.');
      }
  }

  return (
    <div className="max-w-[1000px] mx-auto py-8 px-4 pb-24">
      <div className="flex flex-col md:flex-row items-center justify-between mb-8 gap-4">
        <h1 className="text-3xl font-black text-gray-900 dark:text-white">Friends Center</h1>
        
        <div className="flex items-center gap-2 bg-white dark:bg-black p-2 rounded-full shadow-sm border border-gray-200 dark:border-gray-800 w-full md:w-auto">
            <Search size={20} className="text-gray-400 ml-2" />
            <input 
                type="text" 
                placeholder="Find friends..." 
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="bg-transparent outline-none px-2 py-1 w-full md:w-64 text-gray-900 dark:text-white placeholder-gray-500"
            />
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 overflow-x-auto pb-4 mb-6 scrollbar-hide">
        <button onClick={() => setActiveTab('discover')} className={`px-6 py-2 rounded-full font-bold whitespace-nowrap transition-all ${activeTab === 'discover' ? 'bg-[#1877F2] text-white shadow-md' : 'bg-white dark:bg-black text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-900 border border-gray-200 dark:border-gray-800'}`}>
            Discover
        </button>
        <button onClick={() => setActiveTab('friends')} className={`px-6 py-2 rounded-full font-bold whitespace-nowrap transition-all ${activeTab === 'friends' ? 'bg-[#1877F2] text-white shadow-md' : 'bg-white dark:bg-black text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-900 border border-gray-200 dark:border-gray-800'}`}>
            My Friends <span className="ml-1 opacity-80 text-xs bg-white/20 px-1.5 py-0.5 rounded-full">{displayedFriends.length}</span>
        </button>
        <button onClick={() => setActiveTab('requests')} className={`px-6 py-2 rounded-full font-bold whitespace-nowrap transition-all ${activeTab === 'requests' ? 'bg-[#1877F2] text-white shadow-md' : 'bg-white dark:bg-black text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-900 border border-gray-200 dark:border-gray-800'}`}>
            Requests <span className={`ml-1 text-xs px-1.5 py-0.5 rounded-full ${displayedRequests.length > 0 ? 'bg-red-500 text-white' : 'bg-gray-200 dark:bg-gray-800 text-gray-600 dark:text-gray-400'}`}>{displayedRequests.length}</span>
        </button>
        <button onClick={() => setActiveTab('blocked')} className={`px-6 py-2 rounded-full font-bold whitespace-nowrap transition-all ${activeTab === 'blocked' ? 'bg-[#1877F2] text-white shadow-md' : 'bg-white dark:bg-black text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-900 border border-gray-200 dark:border-gray-800'}`}>
            Blocked
        </button>
      </div>

      {loading && !friendsData ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[...Array(8)].map((_, i) => (
              <div key={i} className="bg-white dark:bg-black border border-gray-100 dark:border-gray-800 rounded-2xl p-4 flex flex-col items-center text-center animate-pulse">
                <div className="w-20 h-20 rounded-full bg-gray-200 dark:bg-gray-800 mb-3"></div>
                <div className="h-4 bg-gray-200 dark:bg-gray-800 rounded w-2/3 mb-2"></div>
                <div className="h-3 bg-gray-200 dark:bg-gray-800 rounded w-1/2 mb-4"></div>
                <div className="w-full h-10 bg-gray-200 dark:bg-gray-800 rounded-xl"></div>
              </div>
            ))}
          </div>
      ) : (
        <>
            {activeTab === 'requests' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 animate-in fade-in duration-300">
                    {displayedRequests.length === 0 ? (
                        <div className="col-span-full text-center py-20 text-gray-400 font-medium">No pending friend requests.</div>
                    ) : displayedRequests.map((r: any) => (
                    <div key={r.id} className="bg-white dark:bg-black border border-gray-100 dark:border-gray-800 rounded-2xl shadow-sm p-5 flex flex-col items-center transition-all hover:shadow-md">
                        <div onClick={() => navigate(`/profile/${r.profiles?.username || r.username}`)} className="cursor-pointer">
                            <ProfileAvatar userId={r.profiles?.id || r.id || ''} defaultAvatar={r.profiles?.avatar_url || r.avatar_url || undefined} name={r.profiles?.display_name || r.display_name || r.profiles?.username || r.username || 'User'} className="w-24 h-24 rounded-full object-cover shadow-lg border-2 border-white dark:border-gray-700 mb-4" />
                        </div>
                        <p className="font-bold text-gray-900 dark:text-white text-lg mb-4 flex items-center gap-1">
                          {r.profiles?.display_name || r.display_name}
                          {(r.profiles?.is_verified || r.is_verified) && <VerifiedBadge />}
                        </p>
                        <div className="flex gap-2 w-full">
                        <button onClick={() => handleStatus(r.friendship_id, 'accepted')} className="flex-1 bg-[#1877F2] text-white py-2.5 rounded-xl font-bold flex items-center justify-center gap-2 shadow-sm hover:bg-[#166fe5] transition-all"><Check size={18}/> Accept</button>
                        <button onClick={() => handleStatus(r.friendship_id, 'delete')} className="bg-gray-100 dark:bg-gray-900 text-gray-700 dark:text-gray-300 px-4 rounded-xl font-bold hover:bg-gray-200 dark:hover:bg-gray-800 transition-all"><X size={18}/></button>
                        </div>
                    </div>
                    ))}
                </div>
            )}

            {activeTab === 'discover' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 animate-in fade-in duration-300">
                    {displayedDiscovery.length === 0 ? (
                        <div className="col-span-full text-center py-20 text-gray-400 font-medium">No new users found. Try searching!</div>
                    ) : displayedDiscovery.map((p: any) => (
                    <div key={p.id} className="bg-white dark:bg-black border border-gray-100 dark:border-gray-800 rounded-2xl p-4 flex flex-col items-center text-center transition-all hover:shadow-md relative group">
                        <div onClick={() => navigate(`/profile/${p.username}`)} className="cursor-pointer">
                            <ProfileAvatar userId={p.id} defaultAvatar={p.avatar_url || undefined} name={p.display_name || p.username || 'User'} className="w-20 h-20 rounded-full object-cover shadow-md mb-3 border-2 border-white dark:border-gray-700" />
                        </div>
                        <p className="font-bold text-gray-900 dark:text-white truncate w-full flex items-center justify-center gap-1">
                          {p.display_name}
                          {p.is_verified && <VerifiedBadge />}
                        </p>
                        <p className="text-xs text-gray-500 mb-4 font-medium italic">@{p.username}</p>
                        {p.is_pending ? (
                            <button onClick={() => cancelRequest(p.friendship_id)} className="w-full bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400 py-2 rounded-xl font-bold flex items-center justify-center gap-2 hover:bg-red-100 dark:hover:bg-red-900/40 transition-all">
                                <X size={16}/> Cancel Request
                            </button>
                        ) : (
                            <button onClick={() => sendRequest(p.id)} className="w-full bg-[#f0f2f5] dark:bg-gray-900 text-gray-800 dark:text-white py-2 rounded-xl font-bold flex items-center justify-center gap-2 hover:bg-blue-50 dark:hover:bg-blue-900/20 hover:text-blue-600 dark:hover:text-blue-400 transition-all">
                                <UserPlus size={16}/> Add Friend
                            </button>
                        )}
                        <button onClick={() => blockUser(p.id)} className="absolute top-2 right-2 p-1.5 text-gray-300 hover:text-red-500 rounded-full hover:bg-red-50 dark:hover:bg-red-900/20 transition-all opacity-0 group-hover:opacity-100" title="Block User">
                            <Ban size={16} />
                        </button>
                    </div>
                    ))}
                </div>
            )}

            {activeTab === 'friends' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 animate-in fade-in duration-300">
                    {displayedFriends.length === 0 ? (
                        <div className="col-span-full text-center py-20 text-gray-400 font-medium">You haven't added any friends yet.</div>
                    ) : displayedFriends.map((f: any) => (
                    <div key={f.id} className="bg-white dark:bg-black border border-gray-100 dark:border-gray-800 rounded-2xl p-4 flex items-center justify-between shadow-sm hover:shadow-md transition-all group">
                        <div className="flex items-center gap-4 cursor-pointer" onClick={() => navigate(`/profile/${f.username}`)}>
                        <ProfileAvatar userId={f.id} defaultAvatar={f.avatar_url || undefined} name={f.display_name || f.username || 'User'} className="w-16 h-16 rounded-full border shadow-sm object-cover" />
                        <div>
                            <p className="font-bold text-gray-900 dark:text-white text-lg group-hover:text-[#1877F2] transition-colors flex items-center gap-1">
                              {f.display_name}
                              {f.is_verified && <VerifiedBadge />}
                            </p>
                            <p className="text-sm text-gray-500 font-bold">Connected Friend</p>
                        </div>
                        </div>
                        <div className="flex gap-2">
                            <button onClick={() => navigate('/messages', { state: { userId: f.id } })} className="bg-[#f0f2f5] dark:bg-gray-900 p-3 rounded-full hover:bg-[#1877F2] hover:text-white transition-all text-[#1877F2]" title="Message"><MessageSquare size={20}/></button>
                            <button onClick={() => handleStatus(f.friendship_id, 'delete')} className="bg-[#f0f2f5] dark:bg-gray-900 p-3 rounded-full hover:bg-red-50 hover:text-red-600 transition-all text-gray-400" title="Unfriend"><UserMinus size={20}/></button>
                            <button onClick={() => blockUser(f.id, f.friendship_id)} className="bg-[#f0f2f5] dark:bg-gray-900 p-3 rounded-full hover:bg-red-50 hover:text-red-600 transition-all text-gray-400" title="Block"><Ban size={20}/></button>
                        </div>
                    </div>
                    ))}
                </div>
            )}

            {activeTab === 'blocked' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 animate-in fade-in duration-300">
                    {blockedUsers.length === 0 ? (
                        <div className="col-span-full text-center py-20 text-gray-400 font-medium">No blocked users.</div>
                    ) : blockedUsers.map((f: any) => (
                    <div key={f.id} className="bg-white dark:bg-black border border-gray-100 dark:border-gray-800 rounded-2xl p-4 flex items-center justify-between shadow-sm hover:shadow-md transition-all">
                        <div className="flex items-center gap-4 opacity-50">
                        <ProfileAvatar userId={f.id} defaultAvatar={f.avatar_url || undefined} name={f.display_name || f.username || 'User'} className="w-12 h-12 rounded-full border shadow-sm object-cover grayscale" />
                        <div>
                            <p className="font-bold text-gray-900 dark:text-white">{f.display_name}</p>
                            <p className="text-xs text-red-500 font-bold">Blocked</p>
                        </div>
                        </div>
                        <button onClick={() => unblockUser(f.friendship_id)} className="bg-gray-100 dark:bg-gray-900 px-4 py-2 rounded-xl font-bold hover:bg-gray-200 dark:hover:bg-gray-800 transition-all text-gray-600 dark:text-gray-300 text-sm">Unblock</button>
                    </div>
                    ))}
                </div>
            )}
        </>
      )}
    </div>
  );
};

export default Friends;
