import React, { createContext, useContext, useState, useCallback, useEffect, useRef } from 'react';
import { X, RefreshCw } from 'lucide-react';
import * as idb from 'idb-keyval';
import { getSafeMessagePreview, parseMessageJsonMeta } from '@/lib/utils';
import { toast } from 'sonner';

interface UploadTask {
  id: string;
  file?: File | string; // Can be a File or a processed base64 string
  progress: number;
  status: 'optimizing' | 'processing' | 'uploading' | 'success' | 'error' | 'paused';
  type: 'post' | 'story' | 'message' | 'reel' | 'profile';
  metadata?: any;
}


interface UploadContextType {
  uploads: UploadTask[];
  addUpload: (file: File | string, type: 'post' | 'story' | 'message' | 'reel' | 'profile', metadata?: any) => string;
  removeUpload: (id: string) => void;
  retryUpload: (id: string) => void;
  pauseUpload: (id: string) => void;
  resumeUpload: (id: string) => void;
}

const UploadContext = createContext<UploadContextType | undefined>(undefined);

export const UploadProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [uploads, setUploads] = useState<UploadTask[]>([]);
  const uploadsRef = useRef<UploadTask[]>([]);
  const intervals = useRef<{ [key: string]: NodeJS.Timeout }>({});

  // Keep ref in sync with state
  useEffect(() => {
    uploadsRef.current = uploads;
  }, [uploads]);

  // Persistence: Load from localStorage on mount
  useEffect(() => {
    try {
      const saved = localStorage.getItem('next_uploads');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          setUploads(parsed.map((u: any) => ({ ...u, status: u.status === 'success' ? 'success' : 'paused' })));
        }
      }
    } catch (_) {}
  }, []);

  // Persistence: Save to localStorage on change
  useEffect(() => {
    try {
      const toSave = uploads.filter(u => u.status !== 'success');
      if (toSave.length > 0) {
        localStorage.setItem('next_uploads', JSON.stringify(toSave.map(({ file, ...rest }) => rest)));
      } else {
        localStorage.removeItem('next_uploads');
      }
    } catch (_) {}
  }, [uploads]);

  const abortControllers = useRef<{ [key: string]: AbortController }>({});
  const uploadTasks = useRef<{ [key: string]: any }>({}); // To store Firebase upload tasks

  const simulateProgress = (id: string, startProgress: number = 0, max: number = 90, speed: number = 5) => {
    if (intervals.current[id]) clearInterval(intervals.current[id]);
    
    let progress = startProgress;
    const interval = setInterval(() => {
      // Smoother progress increment
      const increment = (Math.random() * speed) / 5; 
      progress += increment;
      if (progress > max) {
        progress = max;
      }
      setUploads(prev => prev.map(u => u.id === id ? { ...u, progress: Math.min(progress, max) } : u));
    }, 100);
    
    intervals.current[id] = interval;
    return interval;
  };

  const processAndUpload = async (id: string, file: File | string, type: string, metadata: any, startProgress: number = 0) => {
    const interval = simulateProgress(id, startProgress, 90, 8);
    const controller = new AbortController();
    abortControllers.current[id] = controller;
    
    try {
      let mediaUrl = '';
      let mediaType = metadata?.mediaType || 'text';

      // Check if paused before starting
      if (uploadsRef.current.find(u => u.id === id)?.status === 'paused') return;

      // If it's a non-empty File or data/blob/url string, process it
      if (file instanceof File || (typeof file === 'string' && file.trim().length > 0)) {
        const isExplicitVideo = metadata?.payload?.media_type === 'video' || metadata?.media_type === 'video' || metadata?.mediaType === 'video';
        const isExplicitAudio = metadata?.payload?.media_type === 'audio' || metadata?.media_type === 'audio' || metadata?.mediaType === 'audio';
        const isExplicitImage = metadata?.payload?.media_type === 'image' || metadata?.media_type === 'image' || metadata?.mediaType === 'image';
        const isExplicitDoc = metadata?.payload?.media_type === 'document' || metadata?.media_type === 'document' || metadata?.mediaType === 'document';

        const isVideo = isExplicitVideo || (file instanceof File && (file.type.startsWith('video/') || /\.(mp4|mov|avi|mkv|webm|3gp|flv|wmv|m4v)$/i.test(file.name))) || (typeof file === 'string' && (file.startsWith('data:video/') || file.includes('/video/')));
        const isAudio = isExplicitAudio || (file instanceof File && (file.type.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|aac|opus|flac)$/i.test(file.name))) || (typeof file === 'string' && (file.startsWith('data:audio/') || file.includes('/audio/')));
        const isImage = !isVideo && !isAudio && !isExplicitDoc && (isExplicitImage || (file instanceof File && (file.type.startsWith('image/') || /\.(jpg|jpeg|png|gif|webp|heic|bmp|svg)$/i.test(file.name))) || (typeof file === 'string' && (file.startsWith('data:image/') || file.includes('/image/'))));
        const isDoc = isExplicitDoc || (!isVideo && !isAudio && !isImage && file instanceof File);

        mediaType = isVideo ? 'video' : isAudio ? 'audio' : isImage ? 'image' : 'document';

        console.log('Processing upload:', { id, mediaType, isVideo, isImage, isAudio, isDoc, fileType: file instanceof File ? file.type : 'base64/url' });

        if (isVideo || isImage || isAudio || isDoc) {
          try {
            // Perform ultra-strict AI content scan for images and videos (unless already scanned by caller)
            if ((isImage || isVideo) && !metadata?.skipModeration) {
              const { scanMediaContent, showAdultContentBlockedAlert } = await import('@/services/contentModeration');
              const moderationCheck = await scanMediaContent(file);
              if (!moderationCheck.isSafe) {
                clearInterval(interval);
                setUploads(prev => prev.filter(x => x.id !== id));
                idb.del(`file_${id}`);
                showAdultContentBlockedAlert(moderationCheck.message);
                if (metadata?.onError) metadata.onError(new Error(moderationCheck.message || 'Blocked'));
                return;
              }
            }

            // Native Android OS-level resumable background upload for videos (survives exit, kill, offline, & reboot)
            if (isVideo && (type === 'post' || type === 'reel') && file instanceof File) {
              try {
                const {
                  isAndroidBackgroundUploadSupported,
                  enqueueAndroidBackgroundUpload,
                } = await import('@/services/androidNativeBridge');

                if (isAndroidBackgroundUploadSupported()) {
                  setUploads(prev => prev.map(x => x.id === id ? { ...x, status: 'uploading', progress: 1 } : x));
                  clearInterval(interval);

                  const handoff = await enqueueAndroidBackgroundUpload(
                    file,
                    {
                      jobId: id,
                      type: type === 'reel' ? 'reel' : 'post',
                      userId: String(metadata?.userId || ''),
                      content: String(metadata?.payload?.content || metadata?.payload?.caption || metadata?.content || ''),
                      mediaType: 'video',
                      category: metadata?.category || metadata?.payload?.category,
                      thumbnailUrl: metadata?.payload?.thumbnail_url,
                    },
                    (stagePct) => {
                      setUploads(prev => prev.map(x => x.id === id ? { ...x, progress: Math.max(x.progress, stagePct) } : x));
                    }
                  );

                  if (handoff.ok) {
                    toast.success('Background video upload started', {
                      description: 'Your upload will finish automatically even if you leave the app or lose connection temporarily.',
                    });

                    const nativeUrl = await new Promise<string>((resolve, reject) => {
                      const onNativeProgress = (ev: Event) => {
                        const d = (ev as CustomEvent)?.detail;
                        if (!d || d.jobId !== id) return;
                        if (typeof d.progress === 'number') {
                          setUploads(prev =>
                            prev.map(x => x.id === id ? { ...x, status: 'uploading', progress: Math.max(5, Math.min(99, d.progress)) } : x)
                          );
                        }
                        if (d.status === 'success') {
                          window.removeEventListener('next_bg_transfer_progress', onNativeProgress);
                          resolve(String(d.mediaUrl || ''));
                        } else if (d.status === 'error' || d.status === 'cancelled') {
                          window.removeEventListener('next_bg_transfer_progress', onNativeProgress);
                          reject(new Error(d.error || 'Background upload cancelled or failed'));
                        }
                      };
                      window.addEventListener('next_bg_transfer_progress', onNativeProgress);
                      controller.signal.addEventListener('abort', () => {
                        window.removeEventListener('next_bg_transfer_progress', onNativeProgress);
                        reject(new Error('Aborted'));
                      });
                    });

                    const { invalidatePostsCache } = await import('@/lib/redis');
                    await invalidatePostsCache().catch(() => {});
                    setUploads(prev => prev.map(u => u.id === id ? { ...u, progress: 100, status: 'success' } : u));
                    idb.del(`file_${id}`);
                    if (metadata?.onSuccess) {
                      await metadata.onSuccess(nativeUrl);
                    }
                    setTimeout(() => {
                      setUploads(prev => prev.filter(u => u.id !== id));
                    }, 3000);
                    return;
                  }
                }
              } catch (bgErr: any) {
                if (bgErr?.message === 'Aborted') throw bgErr;
                console.warn('Native background upload handoff skipped, falling back to browser upload:', bgErr);
              }
            }

            let fileBody: File | Blob;
            
            if (file instanceof File) {
              fileBody = file;
            } else {
              const res = await fetch(file);
              fileBody = await res.blob();
            }

            if (type === 'profile' && false) { // Disabling direct Firebase Storage for profile for now, use Cloudinary fallback or main path below
              console.log(`Uploading ${mediaType} to Firebase Storage (Profile Picture)...`);
              setUploads(prev => prev.map(x => x.id === id ? { ...x, status: 'uploading', progress: 0 } : x));
              clearInterval(interval);
              
              let fileExt = 'jpeg';
              let actualFile = file as File;
              if (actualFile && actualFile.name) {
                fileExt = actualFile.name.split('.').pop() || 'jpeg';
              }
              
              if (isImage) {
                try {
                  const { default: imageCompression } = await import('browser-image-compression');
                  const options = { maxSizeMB: 1, maxWidthOrHeight: 1024, useWebWorker: true };
                  fileBody = await imageCompression(fileBody as File, options);
                  if (fileBody.type && fileBody.type.includes('/')) {
                    fileExt = fileBody.type.split('/')[1] || fileExt;
                  }
                } catch (err) {
                  console.warn('Image optimization failed, uploading raw.', err);
                }
              }

              const fileName = `${Date.now()}_${Math.random().toString(36).substring(7)}.${fileExt}`;
              const filePath = `profiles/${metadata.userId}/${fileName}`;
              
              const [{ storage }, { ref, uploadBytesResumable, getDownloadURL }] = await Promise.all([
                import('../lib/firebase'),
                import('firebase/storage'),
              ]);
              const storageRef = ref(storage, filePath);
              const uploadTask = uploadBytesResumable(storageRef, fileBody);
              uploadTasks.current[id] = uploadTask;

              mediaUrl = await new Promise((resolve, reject) => {
                uploadTask.on('state_changed', 
                  (snapshot) => {
                    const progress = (snapshot.bytesTransferred / snapshot.totalBytes) * 100;
                    setUploads(prev => prev.map(x => x.id === id ? { ...x, progress } : x));
                  }, 
                  (error) => {
                    reject(error);
                  }, 
                  async () => {
                    const downloadURL = await getDownloadURL(uploadTask.snapshot.ref);
                    resolve(downloadURL);
                  }
                );
                
                controller.signal.addEventListener('abort', () => {
                  uploadTask.cancel();
                  reject(new Error('Aborted'));
                });
              });

              console.log('Upload to Firebase successful:', mediaUrl);
              setUploads(prev => prev.map(x => x.id === id ? { ...x, progress: 100 } : x));

            } else {
              if (isImage && fileBody.size > 400 * 1024) {
                try {
                  const { default: imageCompression } = await import('browser-image-compression');
                  const options = {
                    maxSizeMB: 2,
                    maxWidthOrHeight: 1920,
                    useWebWorker: false,
                  };
                  fileBody = await Promise.race([
                    imageCompression(fileBody as File, options),
                    new Promise<File | Blob>((resolve) => setTimeout(() => resolve(fileBody), 4000))
                  ]);
                } catch (err) {
                  console.warn('Image optimization failed, uploading raw.', err);
                }
              }

              try {
                console.log(`Uploading ${mediaType} to Cloudinary...`);
                setUploads(prev => prev.map(x => x.id === id ? { ...x, status: 'uploading', progress: 0 } : x));
                clearInterval(interval);

                const formData = new FormData();
                formData.append('file', fileBody);
                formData.append('upload_preset', 'next_app_uploads'); // User-provided upload preset

                mediaUrl = await new Promise((resolve, reject) => {
                  const xhr = new XMLHttpRequest();
                  const cloudName = 'dcwe6ln0h'; // User-provided cloud name
                  const resourceType = mediaType === 'image' ? 'image' : mediaType === 'video' ? 'video' : 'auto';
                  xhr.open('POST', `https://api.cloudinary.com/v1_1/${cloudName}/${resourceType}/upload`);
                  
                  xhr.upload.onprogress = (e) => {
                    if (e.lengthComputable) {
                      const percentage = (e.loaded / e.total) * 100;
                      setUploads(prev => prev.map(x => x.id === id ? { ...x, progress: percentage } : x));
                    }
                  };

                  xhr.onload = () => {
                    if (xhr.status === 200) {
                      const response = JSON.parse(xhr.responseText);
                      let finalUrl = response.secure_url;
                      if (mediaType === 'video' && finalUrl.includes('/upload/')) {
                        finalUrl = finalUrl.replace('/upload/', '/upload/q_auto/');
                      }
                      resolve(finalUrl);
                      console.log('Upload to Cloudinary successful:', finalUrl);
                    } else {
                      reject(new Error(`Cloudinary Upload Error: ${xhr.statusText} ${xhr.responseText}`));
                    }
                  };

                  xhr.onerror = () => reject(new Error('Cloudinary Upload failed due to network error.'));
                  
                  if (controller.signal.aborted) {
                    xhr.abort();
                    return reject(new Error('Aborted'));
                  }

                  controller.signal.addEventListener('abort', () => {
                    xhr.abort();
                    reject(new Error('Aborted'));
                  });

                  xhr.send(formData);
                });
              } catch (cloudinaryError: any) {
                console.warn('Cloudinary upload failed, attempting Firebase Storage fallback...', cloudinaryError);
                
                // Let's check if the abort signal has already been called
                if (controller.signal.aborted) throw new Error('Aborted');

                // Inform the user of fallback
                toast.loading('Cloudinary limit/quota reached. Automatically uploading via Firebase Storage...', { id: `fallback-${id}` });

                setUploads(prev => prev.map(x => x.id === id ? { ...x, status: 'uploading', progress: 0 } : x));
                
                let fileExt = 'bin';
                if (file instanceof File && file.name.includes('.')) {
                  fileExt = file.name.split('.').pop() || 'bin';
                } else if (fileBody instanceof File && fileBody.name?.includes('.')) {
                  fileExt = fileBody.name.split('.').pop() || 'bin';
                } else if (mediaType === 'video') {
                  fileExt = 'mp4';
                } else if (mediaType === 'audio') {
                  fileExt = 'mp3';
                } else if (mediaType === 'image') {
                  fileExt = 'jpeg';
                }
                
                const [{ auth, storage }, { ref, uploadBytesResumable, getDownloadURL }] = await Promise.all([
                  import('../lib/firebase'),
                  import('firebase/storage'),
                ]);
                const fileName = `${Date.now()}_${Math.random().toString(36).substring(7)}.${fileExt}`;
                const userId = metadata?.userId || auth.currentUser?.uid || 'anonymous';
                const filePath = `uploads/${userId}/${type}/${fileName}`;
                
                const storageRef = ref(storage, filePath);
                const uploadTask = uploadBytesResumable(storageRef, fileBody);
                uploadTasks.current[id] = uploadTask;

                mediaUrl = await new Promise((resolve, reject) => {
                  uploadTask.on('state_changed', 
                    (snapshot) => {
                      const progress = (snapshot.bytesTransferred / snapshot.totalBytes) * 100;
                      setUploads(prev => prev.map(x => x.id === id ? { ...x, progress } : x));
                    }, 
                    (error) => {
                      reject(error);
                    }, 
                    async () => {
                      const downloadURL = await getDownloadURL(uploadTask.snapshot.ref);
                      resolve(downloadURL);
                    }
                  );
                  
                  controller.signal.addEventListener('abort', () => {
                    uploadTask.cancel();
                    reject(new Error('Aborted'));
                  });
                });
                
                console.log('Firebase Storage fallback successful:', mediaUrl);
                toast.dismiss(`fallback-${id}`);
                toast.success('Media successfully sent!');
              }
            }
            
          } catch (storageError: any) {
             if (storageError.message === 'Aborted') throw storageError;

            console.warn('Failed to upload. Falling back to base64 encoding (not recommended for large files).', storageError);
            
            if (mediaType === 'video' || mediaType === 'audio') {
              throw new Error(`${mediaType} upload failed. ${storageError.message || storageError}`);
            }
            
            // Fallback to base64 if storage fails for images
            if (file instanceof File) {
              if (file.size > 1024 * 1024 * 500) { // 500MB limit for base64 fallback
                throw new Error("File is too large for base64 fallback.");
              }
              mediaUrl = await new Promise<string>((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(reader.result as string);
                reader.onerror = reject;
                controller.signal.addEventListener('abort', () => {
                  reader.abort();
                  reject(new Error('Aborted'));
                });
                reader.readAsDataURL(file);
              });
            } else {
              mediaUrl = file;
            }
          }
        }
      } else {
        mediaUrl = file as string; 
      }

      if (controller.signal.aborted) return;

      // Final check before database call
      const currentStatus = uploadsRef.current.find(u => u.id === id)?.status;
      if (currentStatus === 'paused' || currentStatus === undefined) {
        console.log('Upload paused or undefined, returning:', currentStatus);
        return;
      }

      setUploads(prev => prev.map(x => x.id === id ? { ...x, status: 'uploading' } : x));

      if (type === 'post') {
        const [{ serverTimestamp }, { dualWritePost }, { invalidatePostsCache }] = await Promise.all([
          import('firebase/firestore'),
          import('@/lib/dbHelper'),
          import('@/lib/redis'),
        ]);
        let postData: any;
        if (metadata.payload) {
          postData = { ...metadata.payload, media_url: mediaUrl, media_type: mediaType };
        } else {
          postData = {
            user_id: metadata.userId,
            content: metadata.content || '',
            media_url: mediaUrl,
            media_type: mediaType,
            views: 0
          };
          if (metadata.category) postData.category = metadata.category;
        }

        postData.created_at = serverTimestamp();
        await dualWritePost(postData);
        await invalidatePostsCache();
      } else if (type === 'story') {
        const safeHours = Math.min(168, Math.max(24, Number(metadata?.durationHours) || 24));
        const createdAtMs = Date.now();
        const expiresAtMs = createdAtMs + safeHours * 60 * 60 * 1000;
        const vis = metadata.visibility || 'friends';
        const cleanExcluded: string[] = Array.isArray(metadata.excludedUserIds)
          ? Array.from(new Set(metadata.excludedUserIds.filter((uid: string) => uid && uid !== metadata.userId))).slice(0, 200) as string[]
          : [];
        let cleanAllowed: string[] = Array.isArray(metadata.allowedUserIds)
          ? Array.from(new Set(metadata.allowedUserIds.filter((uid: string) => uid && uid !== metadata.userId))).slice(0, 200) as string[]
          : [];

        if (vis === 'friends_except' && cleanAllowed.length === 0) {
          try {
            const { fetchStatusAudienceContacts } = await import('@/services/statusService');
            const { friends } = await fetchStatusAudienceContacts(metadata.userId);
            const excludedSet = new Set(cleanExcluded);
            cleanAllowed = friends
              .map((f) => f.id)
              .filter((fid) => fid && !excludedSet.has(fid))
              .slice(0, 200);
          } catch {}
        }

        const storyPayload: Record<string, any> = {
          user_id: metadata.userId,
          author_name: (metadata.authorName || '').slice(0, 120),
          author_username: (metadata.authorUsername || '').slice(0, 64),
          author_avatar: (metadata.authorAvatar || '').slice(0, 2048),
          author_verified: Boolean(metadata.authorVerified),
          media_url: (mediaUrl || '').slice(0, 800000),
          media_type: metadata.mediaType === 'text' ? 'text' : mediaType === 'video' ? 'video' : 'image',
          caption: (metadata.caption || '').trim().slice(0, 1000),
          text_content: (metadata.textContent || '').trim().slice(0, 1000),
          bg_style: (metadata.bgStyle || 'emerald').slice(0, 128),
          font_style: metadata.fontStyle || 'bold',
          visibility: vis,
          allowed_user_ids: cleanAllowed,
          excluded_user_ids: cleanExcluded,
          duration_hours: safeHours,
          expires_at: new Date(expiresAtMs).toISOString(),
          expires_at_ms: expiresAtMs,
          created_at: new Date(createdAtMs).toISOString(),
          created_at_ms: createdAtMs,
          edit_metadata: metadata.editMetadata || null,
        };
        const [{ db }, { addDoc, collection }] = await Promise.all([
          import('../lib/firebase'),
          import('firebase/firestore'),
        ]);
        await addDoc(collection(db, 'stories'), storyPayload);
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('next_status_updated'));
        }
      } else if (type === 'reel') {
        const [{ serverTimestamp }, { dualWritePost }] = await Promise.all([
          import('firebase/firestore'),
          import('@/lib/dbHelper'),
        ]);
        const payload = {
          user_id: metadata.userId,
          content: metadata.payload.content || metadata.payload.caption || '',
          media_url: mediaUrl,
          media_type: 'video',
          created_at: serverTimestamp(),
          source_type: metadata.payload.source_type || 'local',
          youtube_id: metadata.payload.youtube_id || null,
          views: 0
        };
        await dualWritePost(payload);
      } else if (type === 'message') {
        const [{ auth, db }, { addDoc, collection }, { dualWriteMessage }, { triggerNotification }, { redis }] = await Promise.all([
          import('../lib/firebase'),
          import('firebase/firestore'),
          import('@/lib/dbHelper'),
          import('@/services/notificationService'),
          import('@/lib/redis'),
        ]);
        const createdAtIso = metadata?.payload?.local_created_at || new Date().toISOString();
        const msgId = metadata?.payload?.id || (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `msg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
        const payload = { ...metadata.payload, id: msgId, created_at: createdAtIso };
        if (mediaUrl) payload.media_url = mediaUrl;
        if (!payload.media_type && mediaType) payload.media_type = mediaType;
        await dualWriteMessage(payload);
        
        // Trigger Push & In-App Notification with sender's username and deep link
        const senderUsername = metadata.sender_username || auth.currentUser?.displayName?.toLowerCase().replace(/\s+/g, '') || auth.currentUser?.email?.split('@')[0] || '';
        const senderName = metadata.sender_name || auth.currentUser?.displayName || senderUsername || 'User';
        const usernameTag = senderUsername ? ` (@${senderUsername})` : '';
        const senderTitle = `${senderName}${usernameTag}`;
        const parsedMeta = parseMessageJsonMeta(payload.content);
        const isViewOnce = Boolean(payload.is_view_once || parsedMeta.is_view_once);
        const notifBody = getSafeMessagePreview({ ...payload, is_view_once: isViewOnce });
        const senderId = metadata.payload.sender_id || auth.currentUser?.uid;
        const receiverId = metadata.payload.receiver_id;
        const senderAvatar = metadata.sender_avatar || auth.currentUser?.photoURL || '';

        try {
          triggerNotification(
            receiverId,
            senderTitle,
            notifBody,
            {
              type: 'message',
              notif_id: msgId,
              sender_id: senderId,
              sender_name: senderName,
              sender_username: senderUsername,
              sender_avatar: senderAvatar,
              url: `/messages?user=${senderId}`,
              is_view_once: isViewOnce,
              content: notifBody
            }
          );
        } catch (notifErr) {
          console.error('Notification failed:', notifErr);
        }
        
        try {
          const cacheKey = `messages_cache_${[metadata.payload.sender_id, metadata.payload.receiver_id].sort().join('_')}`;
          await redis.del(cacheKey);
        } catch (e) {
          console.warn('Redis delete failed', e);
        }

        await addDoc(collection(db, 'notifications'), {
          user_id: receiverId,
          notif_id: msgId,
          sender_id: senderId,
          sender_name: senderName,
          sender_username: senderUsername,
          sender_avatar: senderAvatar,
          type: 'message',
          is_view_once: isViewOnce,
          content: notifBody,
          is_read: false,
          created_at: new Date().toISOString()
        }).catch((err) => console.warn('Notification doc write warning:', err));
      } else if (type === 'profile') {
        const payload = { ...(metadata.payload || {}) };
        if (mediaUrl) {
          if ('cover_url' in payload) payload.cover_url = mediaUrl;
          else payload.avatar_url = mediaUrl;
        }
        const targetId = String(metadata.userId || '');
        if (targetId.startsWith('group_')) {
          const { supabase } = await import('@/lib/supabase');
          await supabase
            .from('profiles')
            .update({ ...payload, updated_at: new Date().toISOString() })
            .eq('id', targetId);
        } else if (targetId) {
          const [{ db }, { setDoc, doc }, { syncProfileToSupabase, cacheUserInDexie }] = await Promise.all([
            import('../lib/firebase'),
            import('firebase/firestore'),
            import('@/lib/profileSync'),
          ]);
          await setDoc(doc(db, 'profiles', targetId), payload, { merge: true }).catch((err) => {
            console.warn('Firestore profile update warning:', err);
          });
          const mergedProfile = { ...(metadata?.fullProfile || {}), id: targetId, ...payload };
          await syncProfileToSupabase(mergedProfile);
          await cacheUserInDexie(mergedProfile);
        }
      }

      clearInterval(interval);
      setUploads(prev => prev.map(u => u.id === id ? { ...u, progress: 100, status: 'success' } : u));
      idb.del(`file_${id}`); // Clean up IndexedDB

      if (metadata?.onSuccess) {
        await metadata.onSuccess(mediaUrl);
      }

      setTimeout(() => {
        setUploads(prev => prev.filter(u => u.id !== id));
      }, 3000);

    } catch (error) {
      clearInterval(interval);
      if (error instanceof Error && error.message === 'Aborted') {
        console.log('Upload aborted');
      } else {
        console.error('Upload failed:', error);
        const errorMessage = error instanceof Error ? error.message : 'Unknown error';
        toast.error(`Upload Failed: ${errorMessage}`);
        setUploads(prev => prev.map(u => u.id === id ? { ...u, status: 'error' } : u));
      }
      if (metadata?.onError) {
        metadata.onError(error);
      }
    }
  };

  const addUpload = useCallback((file: File | string, type: 'post' | 'story' | 'message' | 'reel' | 'profile', metadata?: any) => {
    const id = Date.now().toString();
    const newUpload: UploadTask = { id, file, progress: 0, status: 'processing', type, metadata };
    
    // Synchronously update the ref so processAndUpload can see it immediately
    uploadsRef.current = [...uploadsRef.current, newUpload];
    
    setUploads(uploadsRef.current);
    
    // Save file to IndexedDB for persistence
    idb.set(`file_${id}`, file);

    processAndUpload(id, file, type, metadata);
    return id;
  }, []);

   const pauseUpload = useCallback((id: string) => {
    console.log('Pausing upload:', id);
    if (intervals.current[id]) {
      clearInterval(intervals.current[id]);
      delete intervals.current[id];
    }
    if (uploadTasks.current[id]) {
       uploadTasks.current[id].pause();
    }
    if (abortControllers.current[id]) {
      abortControllers.current[id].abort();
      delete abortControllers.current[id];
    }
    setUploads(prev => {
      const next = prev.map(u => u.id === id ? { ...u, status: 'paused' as const } : u);
      uploadsRef.current = next;
      return next;
    });
  }, []);

  const resumeUpload = useCallback(async (id: string) => {
    const upload = uploadsRef.current.find(u => u.id === id);
    if (upload) {
      setUploads(prev => {
        const next = prev.map(u => u.id === id ? { ...u, status: 'processing' as const } : u);
        uploadsRef.current = next;
        return next;
      });
      
      // Retrieve file from IndexedDB
      let file = upload.file;
      if (!file) {
        file = await idb.get(`file_${id}`);
      }
      
      if (file) {
        if (uploadTasks.current[id] && typeof uploadTasks.current[id].resume === 'function') {
            uploadTasks.current[id].resume();
        } else {
           processAndUpload(id, file, upload.type, upload.metadata, upload.progress);
        }
      } else {
        setUploads(prev => {
          const next = prev.map(u => u.id === id ? { ...u, status: 'error' as const } : u);
          uploadsRef.current = next;
          return next;
        });
      }
    }
  }, []);

  const removeUpload = useCallback((id: string) => {
    console.log('Removing upload:', id);
    if (intervals.current[id]) {
      clearInterval(intervals.current[id]);
      delete intervals.current[id];
    }
    if (uploadTasks.current[id]) {
       uploadTasks.current[id].cancel();
       delete uploadTasks.current[id];
    }
    if (abortControllers.current[id]) {
      abortControllers.current[id].abort();
      delete abortControllers.current[id];
    }
    setUploads(prev => {
      const next = prev.filter(u => u.id !== id);
      uploadsRef.current = next;
      return next;
    });
    idb.del(`file_${id}`);
  }, []);

  const retryUpload = useCallback((id: string) => {
    const upload = uploadsRef.current.find(u => u.id === id);
    if (upload) {
      removeUpload(id);
      addUpload(upload.file!, upload.type, upload.metadata);
    }
  }, [addUpload, removeUpload]);

  return (
    <UploadContext.Provider value={{ uploads, addUpload, removeUpload, retryUpload, pauseUpload, resumeUpload }}>
      {children}
      {/* Circular Progress Indicator */}
      {uploads.length > 0 && (
        <div className="fixed top-4 left-4 z-[9999] flex flex-col gap-2">
          {uploads.map(upload => (
            <div key={upload.id} className="relative group bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm rounded-full p-2 shadow-lg border border-gray-200 dark:border-gray-700 flex items-center justify-center">
              <svg className="w-8 h-8" viewBox="0 0 36 36">
                <path
                  className="text-gray-200 dark:text-gray-700"
                  d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="3"
                />
                <path
                  className={`${upload.status === 'error' ? 'text-red-500' : 'text-[#1877F2]'} transition-all duration-300`}
                  d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="3"
                  strokeDasharray={`${upload.progress}, 100`}
                />
              </svg>
              <span className={`absolute text-[10px] font-black ${upload.status === 'error' ? 'text-red-500' : 'text-[#1877F2]'} group-hover:opacity-0 transition-opacity`}>
                {upload.status === 'error' ? '!' : `${Math.round(upload.progress)}%`}
              </span>
              <button 
                onClick={() => upload.status === 'error' ? retryUpload(upload.id) : removeUpload(upload.id)}
                className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity bg-black/50 rounded-full text-white"
                title={upload.status === 'error' ? 'Retry Upload' : 'Cancel Upload'}
              >
                {upload.status === 'error' ? <RefreshCw size={16} /> : <X size={16} />}
              </button>
            </div>
          ))}
        </div>
      )}
    </UploadContext.Provider>
  );
};

export const useUpload = () => {
  const context = useContext(UploadContext);
  if (context === undefined) {
    throw new Error('useUpload must be used within an UploadProvider');
  }
  return context;
};
