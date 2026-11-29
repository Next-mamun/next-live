import { localDB } from "@/lib/dexie";
import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { idbStorage } from './idbStorage';
import { db } from '@/lib/firebase';
import { collection, query, where, onSnapshot, orderBy, limit, getDocs, getDoc, doc, startAfter, or } from 'firebase/firestore';
import { toast } from 'sonner';
import { getActiveDB, switchDB } from '@/lib/dbHelper';
import { supabase } from '@/lib/supabase';

interface Post {
  id: string;
  [key: string]: any;
}

interface Message {
  id: string;
  [key: string]: any;
}

interface Notification {
  id: string;
  [key: string]: any;
}

interface GlobalState {
  currentUser: any | null;
  feedPosts: Post[];
  notifications: Notification[];
  messages: Message[];
  unreadMessagesCount: number;
  unreadNotificationsCount: number;
  lastFeedFetch: number | null;
  postsLoading: boolean;
  postsError: any;
  hasMorePosts: boolean;
  deletedPostIds: string[];
  isSupabaseActive: boolean;
  triggerFirebaseFallback: () => void;
  
  setCurrentUser: (user: any) => void;
  setFeedPosts: (posts: Post[]) => void;
  setDeletedPostIds: (ids: string[]) => void;
  addPostOptimistic: (post: Post) => void;
  updatePostOptimistic: (id: string, updates: Partial<Post>) => void;
  initMessageListener: (userId: string) => () => void;
  initNotificationListener: (userId: string) => () => void;
  fetchHomeFeed: (loadMore?: boolean, forceRefresh?: boolean) => Promise<void>;
  clearStore: () => void;
}

let messageUnsub: (() => void) | null = null;
let notifUnsub: (() => void) | null = null;
let initialMessageLoad = true;

export const useGlobalStore = create<GlobalState>()(
  persist(
    (set, get) => ({
      currentUser: null,
      feedPosts: [],
      notifications: [],
      messages: [],
      unreadMessagesCount: 0,
      unreadNotificationsCount: 0,
      lastFeedFetch: null,
      postsLoading: false,
      postsError: null,
      hasMorePosts: true,
      deletedPostIds: [],
      isSupabaseActive: true,

      triggerFirebaseFallback: () => {
        if (get().isSupabaseActive) {
          console.warn("⚠️ [Failover] Triggering Firebase Fallback for Messaging!");
          set({ isSupabaseActive: false });
        }
      },

      setCurrentUser: (user) => set({ currentUser: user }),

      setFeedPosts: (posts) => set({ feedPosts: posts, lastFeedFetch: Date.now() }),
      setDeletedPostIds: (ids) => set({ deletedPostIds: ids }),
      
      addPostOptimistic: (post) => set((state) => ({ 
        feedPosts: [post, ...state.feedPosts] 
      })),

      updatePostOptimistic: (id, updates) => set((state) => ({
        feedPosts: state.feedPosts.map(p => p.id === id ? { ...p, ...updates } : p)
      })),

      fetchHomeFeed: async (loadMore = false, forceRefresh = false) => {
        const { feedPosts } = get();

        // DELTA SYNC: No more 3-refresh logic. Just fetch smart incrementals if not loadMore.
        // We will do a regular fetch, but we do NOT clear localDB on start.
        try {
          set({ postsLoading: true, postsError: null });
          const activeDB = getActiveDB();
          let fetchedDocs: any[] = [];
          
          const profileCache = new Map();
          const getProfile = async (userId: string) => {
             if (!userId) return null;
             if (profileCache.has(userId)) return profileCache.get(userId);
             try {
               // STRICT ZERO-READ: Use Dexie if present!
               const localUser = await localDB.users.get(userId);
               if (localUser && (localUser.display_name || localUser.name)) {
                  const normalized = {
                    id: userId,
                    display_name: localUser.display_name || localUser.name || 'User',
                    name: localUser.display_name || localUser.name || 'User',
                    username: localUser.username || userId,
                    avatar_url: localUser.avatar_url || localUser.avatar || '',
                    avatar: localUser.avatar_url || localUser.avatar || '',
                    is_verified: !!localUser.is_verified,
                    email: localUser.email
                  };
                  profileCache.set(userId, normalized);
                  return normalized;
               }
               // Fetch from Firebase ONLY if completely missing
               const userDoc = await getDoc(doc(db, 'profiles', userId));
               const data = userDoc.exists() ? userDoc.data() : null;
               
               if (data) {
                 const normalized = {
                   id: userId,
                   display_name: data.display_name || data.name || 'User',
                   name: data.display_name || data.name || 'User',
                   username: data.username || userId,
                   avatar_url: data.avatar_url || data.avatar || '',
                   avatar: data.avatar_url || data.avatar || '',
                   is_verified: !!data.is_verified,
                   email: data.email
                 };
                 profileCache.set(userId, normalized);
                 localDB.users.put(normalized as any).catch(() => {});
                 return normalized;
               }
               return null;
             } catch (e) {
               console.warn("Profile fetch error for user:", userId, e);
               return { id: userId, display_name: 'User', name: 'User', avatar_url: '' };
             }
          };

          const fetchFromFirebase = async () => {
             // Zero-read hydration from Dexie
             if (!loadMore) {
                const localPosts = await localDB.posts.orderBy('created_at').reverse().limit(50).toArray();
                if (localPosts.length > 0) {
                   set({ feedPosts: localPosts as any, postsLoading: false });
                   // Delta sync
                   const latestTime = localPosts[0].created_at;
                   const qNew = query(collection(db, 'posts'), where('created_at', '>', latestTime), orderBy('created_at', 'desc'), limit(15));
                   try {
                     const snapNew = await getDocs(qNew);
                     if (!snapNew.empty) {
                        const newDocs = snapNew.docs.map(d => ({ id: d.id, ...d.data() }));
                        fetchedDocs = newDocs; 
                     }
                   } catch(e) { /* ignore index err for delta */ }
                   if (fetchedDocs.length === 0) return; // No new docs, save reads!
                }
             }

             let q = query(collection(db, 'posts'), orderBy('created_at', 'desc'), limit(20));
             if (loadMore && feedPosts.length > 0) {
               const lastPost = feedPosts[feedPosts.length - 1];
               if (lastPost.created_at) {
                 q = query(collection(db, 'posts'), orderBy('created_at', 'desc'), limit(20), startAfter(lastPost.created_at));
               }
             }
             
             if (fetchedDocs.length === 0) { // If delta sync didn't already populate it
               let snap;
               try {
                 snap = await getDocs(q);
               } catch (e: any) {
                 if (e.message && e.message.includes('index')) {
                   console.warn("Index missing for posts, falling back to in-memory sort...");
                   const fallbackQ = query(collection(db, 'posts'), limit(20));
                   snap = await getDocs(fallbackQ);
                   const allDocs = snap.docs.map(d => ({ id: d.id, ...d.data() }));
                   allDocs.sort((a: any, b: any) => {
                     const timeA = typeof a.created_at === 'string' ? new Date(a.created_at).getTime() : (a.created_at?.toMillis ? a.created_at.toMillis() : 0);
                     const timeB = typeof b.created_at === 'string' ? new Date(b.created_at).getTime() : (b.created_at?.toMillis ? b.created_at.toMillis() : 0);
                     return timeB - timeA;
                   });
                   if (loadMore && feedPosts.length > 0) {
                     const lastPost = feedPosts[feedPosts.length - 1];
                     const lastTime = typeof lastPost.created_at === 'string' ? new Date(lastPost.created_at).getTime() : (lastPost.created_at?.toMillis ? lastPost.created_at.toMillis() : 0);
                     fetchedDocs = allDocs.filter(d => {
                       const t = typeof d.created_at === 'string' ? new Date(d.created_at).getTime() : (d.created_at?.toMillis ? d.created_at.toMillis() : 0);
                       return t < lastTime;
                     }).slice(0, 20);
                   } else {
                     fetchedDocs = allDocs.slice(0, 20);
                   }
                   return;
                 } else {
                   throw e;
                 }
               }
               fetchedDocs = snap.docs.map(d => ({ id: d.id, ...d.data() }));
             }
          };

          const fetchFromSupabase = async () => {
             let supaQuery = supabase.from('posts').select('*').order('created_at', { ascending: false }).limit(20);
             if (loadMore && feedPosts.length > 0) {
                const lastPost = feedPosts[feedPosts.length - 1];
                let dateVal = new Date().toISOString();
                if (lastPost.created_at) {
                   dateVal = typeof lastPost.created_at === 'string' ? lastPost.created_at : 
                     (lastPost.created_at.toDate ? lastPost.created_at.toDate().toISOString() : dateVal);
                }
                supaQuery = supaQuery.lt('created_at', dateVal);
             }
             const { data, error } = await supaQuery;
             if (error) throw error;
             if (data) fetchedDocs = data;
          };

          try {
            if (activeDB === 'firebase') {
              try {
                await fetchFromFirebase();
              } catch (err) {
                console.warn("Firebase fetch failed, switching DB:", err);
                switchDB('firebase');
                await fetchFromSupabase();
              }
            } else {
              try {
                await fetchFromSupabase();
              } catch (err) {
                console.warn("Supabase fetch failed, switching DB:", err);
                switchDB('supabase');
                await fetchFromFirebase();
              }
            }
          } catch (err) {
             console.error("Both databases failed.", err);
             throw err;
          }

          if (fetchedDocs.length === 0 && loadMore) {
             set({ hasMorePosts: false, postsLoading: false });
             return;
          }

          const populatedPosts = await Promise.all(fetchedDocs.map(async (data) => {
            // Read embedded like_count, comment_count, author_name, and author_photo directly from each post doc
            let profiles = await getProfile(data.user_id);
            if (!profiles && data.author_name) {
              profiles = {
                display_name: data.author_name,
                avatar_url: data.author_photo,
                username: data.author_username || 'user'
              };
            }
            return { 
              ...data, 
              profiles, 
              comments: [], // Comments are lazy loaded on demand 
              likes: []     // Likes are lazy loaded on demand
            };
          })) as Post[];
          
          // Batch Fetch Data Normalization: Dual Video Source
          const feedVideos = populatedPosts.map(p => {
             let videoType: 'CLOUDINARY' | 'YOUTUBE' | 'NONE' = 'NONE';
             let youtubeId = '';
             let mediaUrl = p.video_url || p.image_url || '';
             
             if (mediaUrl.includes('youtube.com') || mediaUrl.includes('youtu.be')) {
               videoType = 'YOUTUBE';
               const match = mediaUrl.match(/(?:youtu\.be\/|youtube\.com\/(?:[^\/]+\/.+\/|(?:v|e(?:mbed)?)\/|.*[?&]v=)|youtu\.be\/)([^"&?\/\s]{11})/);
               if (match) youtubeId = match[1];
             } else if (p.video_url) {
               videoType = 'CLOUDINARY';
             }

             return {
                id: p.id,
                videoType,
                mediaUrl,
                youtubeId,
                thumbnailUrl: p.image_url || '',
                caption: p.content || '',
                author: p.profiles?.display_name || 'Unknown',
                timestamp: typeof p.created_at === 'string' ? p.created_at : (p.created_at?.toDate ? p.created_at.toDate().toISOString() : new Date().toISOString())
             };
          }).filter(v => v.videoType !== 'NONE');

          if (feedVideos.length > 0) {
             try {
               await import('@/lib/dexie').then(async ({ localDB }) => {
                 // Delta Sync: Don't clear, just bulk put and manage LRU cap (50)
                 await localDB.feed_videos.bulkPut(feedVideos as any);
                 const totalVideos = await localDB.feed_videos.count();
                 if (totalVideos > 50) {
                   const all = await localDB.feed_videos.orderBy('timestamp').toArray();
                   const toRemove = all.slice(0, totalVideos - 50);
                   const idsToRemove = toRemove.map(item => item.id).filter(Boolean);
                   if (idsToRemove.length > 0) await localDB.feed_videos.bulkDelete(idsToRemove);
                 }
                 
                 // Full content caching for main feed
                 const offlinePosts = populatedPosts.map(p => ({
                   ...p,
                   created_at: typeof p.created_at === 'string' ? p.created_at : (p.created_at?.toDate ? p.created_at.toDate().toISOString() : new Date().toISOString())
                 }));
                 await localDB.posts.bulkPut(offlinePosts as any);
                 const totalPosts = await localDB.posts.count();
                 if (totalPosts > 50) {
                   const allPosts = await localDB.posts.orderBy('created_at').toArray();
                   const toRemovePosts = allPosts.slice(0, totalPosts - 50);
                   const idsToRemovePosts = toRemovePosts.map((item: any) => item.id).filter(Boolean);
                   if (idsToRemovePosts.length > 0) await localDB.posts.bulkDelete(idsToRemovePosts);
                 }
               });
             } catch (e) {
               console.warn("feed_videos bulkPut error", e);
             }
          }
          
          set((state) => ({ 
            feedPosts: loadMore ? [...state.feedPosts, ...populatedPosts] : populatedPosts, 
            lastFeedFetch: Date.now(),
            hasMorePosts: populatedPosts.length === 100,
            postsLoading: false
          }));
        } catch (error: any) {
          console.error("Error fetching home feed:", error);
          set({ postsLoading: false, postsError: error });
        }
      },

      initMessageListener: (userId: string) => {
        if (messageUnsub) return messageUnsub;
        initialMessageLoad = true;
        
        // 1. Check local Dexie first for instant load
        localDB.messages.count().then(async count => {
          if (count > 0) {
            const localMsgs = await localDB.messages.toArray();
            const unread = localMsgs.filter(m => m.is_read === false).length;
            set({ messages: localMsgs, unreadMessagesCount: unread });
          }

          // 2. Fetch initial messages from Supabase or Firebase based on failover state
          const fetchInitialMessages = async () => {
            if (get().isSupabaseActive) {
              try {
                const { data: supaMsgs, error: supaErr } = await supabase
                  .from('messages')
                  .select('*')
                  .or(`sender_id.eq.${userId},receiver_id.eq.${userId}`)
                  .order('created_at', { ascending: false })
                  .limit(50);
  
                if (supaErr) throw supaErr;
                
                if (supaMsgs) {
                  const formatted = supaMsgs.map(m => ({
                    ...m,
                    content: m.content || m.text
                  }));
                  const unread = formatted.filter(m => m.is_read === false && m.receiver_id === userId).length;
                  set({ messages: formatted, unreadMessagesCount: unread });
                  try {
                    localDB.messages.bulkPut(formatted as any[]);
                  } catch (e) {}
                }
              } catch (err) {
                console.warn("Supabase initial messages fetch error:", err);
                // get().triggerFirebaseFallback();
              }
            }
          };

          fetchInitialMessages().then(() => {
            // 3. Setup Listener: Supabase Realtime OR Firebase onSnapshot
            if (get().isSupabaseActive) {
              const globalChannel = supabase.channel(`global-user-messages:${userId}`)
                .on(
                  'postgres_changes',
                  {
                    event: 'INSERT',
                    schema: 'public',
                    table: 'messages',
                  },
                  async (payload: any) => {
                    console.log('🌐 [Global Store Realtime] New Message Inserted:', payload.new);
                    const data = payload.new;
                    if (!data) return;
                    if (data.sender_id !== userId && data.receiver_id !== userId) return;
                    if (data.deleted_for_everyone || (data.deleted_for || []).includes(userId)) return;
  
                    const formattedMsg = {
                      id: data.id,
                      ...data,
                      content: data.content || data.text
                    };
  
                    set((state) => {
                      const exists = state.messages.some(m => m.id === formattedMsg.id);
                      const updated = exists ? state.messages.map(m => m.id === formattedMsg.id ? formattedMsg : m) : [formattedMsg, ...state.messages];
                      const unread = updated.filter(m => m.is_read === false && m.receiver_id === userId).length;
                      return { messages: updated, unreadMessagesCount: unread };
                    });
  
                    try {
                      localDB.messages.put(formattedMsg as any);
                    } catch (e) {}
  
                    // Notify if receiver is current user and not on /messages
                    if (data.receiver_id === userId) {
                      const isAtMessages = window.location.pathname.startsWith('/messages');
                      if (!isAtMessages) {
                        let senderName = 'Someone';
                        try {
                          const cachedUser = await localDB.users.get(data.sender_id);
                          if (cachedUser) {
                            senderName = cachedUser.display_name || cachedUser.name || 'Someone';
                          } else {
                            const senderDoc = await getDoc(doc(db, 'profiles', data.sender_id));
                            if (senderDoc.exists()) {
                              senderName = senderDoc.data()?.display_name || senderDoc.data()?.name || 'Someone';
                            }
                          }
                        } catch (e) {}
  
                        let messageContent = data.text || data.content || 'Sent a message';
                        if (typeof messageContent === 'string' && messageContent.includes('"JSON_PAYLOAD"')) {
                          try {
                            const obj = JSON.parse(messageContent);
                            messageContent = obj.text || (data.media_url ? 'Sent an attachment' : 'New message');
                          } catch (e) {}
                        }
  
                        const isMuted = localStorage.getItem(`muted_${data.sender_id}`) === 'true';
                        if (!isMuted) {
                          if (localStorage.getItem('next_media_sound') === 'true') {
                            try {
                              const AudioContext = window.AudioContext || (window as any).webkitAudioContext;
                              const ctx = new AudioContext();
                              const osc = ctx.createOscillator();
                              const gain = ctx.createGain();
                              osc.connect(gain);
                              gain.connect(ctx.destination);
                              osc.type = 'sine';
                              osc.frequency.setValueAtTime(800, ctx.currentTime);
                              gain.gain.setValueAtTime(0.1, ctx.currentTime);
                              osc.start();
                              gain.gain.exponentialRampToValueAtTime(0.00001, ctx.currentTime + 0.3);
                              osc.stop(ctx.currentTime + 0.3);
                            } catch (e) {}
                          }
  
                          toast(`New message from ${senderName}`, {
                            description: messageContent,
                            id: 'message-' + data.sender_id
                          });
                        }
                      }
                    }
                  }
                )
                .subscribe((status: string, err: any) => {
                  console.log(`🔌 [Global Store Realtime Channel Status]: ${status}`, err || '');
                  // Supabase auto-reconnects on TIMED_OUT or CHANNEL_ERROR.
                });
  
              messageUnsub = () => {
                supabase.removeChannel(globalChannel);
              };
            }
            
            if (!get().isSupabaseActive) {
              const qMessages = query(
                collection(db, 'messages'), 
                or(where('sender_id', '==', userId), where('receiver_id', '==', userId)),
                orderBy('created_at', 'desc'),
                limit(50)
              );
              
              messageUnsub = onSnapshot(qMessages, async (snapshot) => {
                const msgs = snapshot.docs.map(document => ({ id: document.id, ...document.data() })) as Message[];
                const unread = msgs.filter(m => m.is_read === false && m.receiver_id === userId).length;
                set({ messages: msgs, unreadMessagesCount: unread });
                
                if (msgs.length > 0) {
                  try {
                    localDB.messages.bulkPut(msgs as any[]);
                  } catch (e) { console.warn("Dexie save error:", e); }
                }
              });
            }
          });
        });

        return () => {
          if (messageUnsub) {
            messageUnsub();
            messageUnsub = null;
          }
        };
      },

      initNotificationListener: (userId: string) => {
        if (notifUnsub) return notifUnsub;

        const qNotifs = query(
          collection(db, 'notifications'),
          where('user_id', '==', userId),
          orderBy('created_at', 'desc')
        );

        notifUnsub = onSnapshot(qNotifs, (snapshot) => {
          const notifs = snapshot.docs.map(document => ({ id: document.id, ...document.data() })) as Notification[];
          const unread = notifs.filter(n => n.is_read === false).length;
          set({ notifications: notifs, unreadNotificationsCount: unread });
        }, (error) => {
          console.warn("Notifications snapshot listener error (handled):", error?.message || error);
        });

        // Module 2: Global Delete & Cache Invalidation Engine (Real-Time Active Client Removal)
        const qDeleted = query(collection(db, 'deleted_posts'), limit(20));
        const deletedUnsub = onSnapshot(qDeleted, (snapshot) => {
          snapshot.docChanges().forEach(change => {
            if (change.type === 'added') {
              const deletedId = change.doc.id; // Using doc.id as the postId, or change.doc.data().postId
              const data = change.doc.data();
              const targetId = data.postId || deletedId;
              
              // 1. Delete from IndexedDB
              import('@/lib/dexie').then(({ localDB }) => {
                localDB.feed_videos.delete(targetId);
                localDB.posts.delete(targetId);
              });
              
              // 2. Update UI
              set(state => ({
                feedPosts: state.feedPosts.filter(p => p.id !== targetId),
                deletedPostIds: [...new Set([...(state.deletedPostIds || []), targetId])]
              }));
            }
          });
        }, (error) => {
          console.warn("Deleted posts snapshot listener error (handled):", error?.message || error);
        });

        return () => {
          if (notifUnsub) notifUnsub();
          if (deletedUnsub) deletedUnsub();
        };
      },

      clearStore: () => {
        if (messageUnsub) messageUnsub();
        if (notifUnsub) notifUnsub();
        messageUnsub = null;
        notifUnsub = null;
        set({
          currentUser: null,
          feedPosts: [],
          notifications: [],
          messages: [],
          unreadMessagesCount: 0,
          unreadNotificationsCount: 0,
          lastFeedFetch: null
        });
      }
    }),
    {
      name: 'next_media_global_store',
      storage: createJSONStorage(() => idbStorage),
      partialize: (state) => ({ 
        currentUser: state.currentUser, 
        feedPosts: state.feedPosts, 
        lastFeedFetch: state.lastFeedFetch,
        messages: state.messages,
        notifications: state.notifications,
        unreadMessagesCount: state.unreadMessagesCount,
        unreadNotificationsCount: state.unreadNotificationsCount
      }),
    }
  )
);
