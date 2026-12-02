import React from 'react';
import { Users, RefreshCw, UserPlus, X, ShieldAlert } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { ProfileAvatar } from '@/components/ProfileAvatar';
import { VerifiedBadge } from '@/components/VerifiedBadge';
import type {
  ContactFriendSuggestion,
  ContactsBridgeMode,
  ContactsPermissionStatus,
} from '@/services/contactsSyncService';

interface SuggestedContactFriendsSectionProps {
  mode: ContactsBridgeMode;
  isAndroidWebView?: boolean;
  canOpenAppSettings?: boolean;
  permissionStatus: ContactsPermissionStatus;
  suggestions: ContactFriendSuggestion[];
  isLoading: boolean;
  errorMessage: string | null;
  syncedCount: number;
  lastSyncedAt: number;
  onSyncContacts: () => void;
  onOpenAppSettings?: () => void;
  onSendRequest: (targetId: string) => void;
  onCancelRequest: (friendshipId: string, targetId: string) => void;
}

export const SuggestedContactFriendsSection: React.FC<SuggestedContactFriendsSectionProps> = ({
  mode,
  isAndroidWebView = false,
  canOpenAppSettings = false,
  permissionStatus,
  suggestions,
  isLoading,
  errorMessage,
  syncedCount,
  lastSyncedAt,
  onSyncContacts,
  onOpenAppSettings,
  onSendRequest,
  onCancelRequest,
}) => {
  const navigate = useNavigate();
  const isGranted = permissionStatus === 'granted';

  return (
    <section
      aria-label="Suggested Friends from Contacts"
      className="mb-8 bg-white dark:bg-black border border-gray-200 dark:border-gray-800 rounded-2xl p-4 sm:p-5 shadow-sm"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="text-lg sm:text-xl font-black text-gray-900 dark:text-white tracking-tight">
              Suggested Friends
            </h2>
            {suggestions.length > 0 && (
              <span className="text-xs font-bold text-gray-500 dark:text-gray-400 tabular-nums">
                · {suggestions.length} from contacts
              </span>
            )}
          </div>
          <p className="text-xs sm:text-sm text-gray-500 dark:text-gray-400 mt-0.5">
            {isGranted && lastSyncedAt > 0
              ? `Synced ${syncedCount} contacts · Known people on Next`
              : 'Sync your contacts to find people you know on Next.'}
          </p>
        </div>

        <button
          type="button"
          disabled={isLoading}
          onClick={onSyncContacts}
          className="shrink-0 min-h-[42px] px-4 py-2 rounded-xl bg-[#1877F2] hover:bg-blue-600 disabled:opacity-60 text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
        >
          <RefreshCw size={15} className={isLoading ? 'animate-spin' : ''} />
          <span>{isLoading ? 'Syncing...' : 'Sync Contacts'}</span>
        </button>
      </div>

      {errorMessage && (
        <div className="mb-4 p-3.5 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs sm:text-sm text-red-700 dark:text-red-300 min-w-0">
            <ShieldAlert size={18} className="shrink-0" />
            <span className="break-words">{errorMessage}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {canOpenAppSettings && onOpenAppSettings && (
              <button
                type="button"
                onClick={onOpenAppSettings}
                className="px-3 py-1.5 rounded-lg bg-white dark:bg-gray-900 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-200 font-bold text-xs whitespace-nowrap"
              >
                App Settings
              </button>
            )}
            <button
              type="button"
              onClick={onSyncContacts}
              className="px-3 py-1.5 rounded-lg bg-red-100 dark:bg-red-900/40 text-red-700 dark:text-red-200 font-bold text-xs whitespace-nowrap"
            >
              Retry
            </button>
          </div>
        </div>
      )}

      {isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {[...Array(4)].map((_, idx) => (
            <div
              key={idx}
              className="rounded-2xl border border-gray-100 dark:border-gray-800 p-4 flex flex-col items-center animate-pulse"
            >
              <div className="w-16 h-16 rounded-full bg-gray-200 dark:bg-gray-800 mb-3" />
              <div className="h-4 w-24 bg-gray-200 dark:bg-gray-800 rounded mb-1.5" />
              <div className="h-3 w-16 bg-gray-200 dark:bg-gray-800 rounded mb-3" />
              <div className="h-9 w-full bg-gray-200 dark:bg-gray-800 rounded-xl" />
            </div>
          ))}
        </div>
      ) : suggestions.length > 0 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {suggestions.map((person) => (
            <div
              key={person.id}
              className="bg-gray-50/70 dark:bg-gray-900/50 border border-gray-200/80 dark:border-gray-800 rounded-2xl p-4 flex flex-col items-center text-center transition-all hover:shadow-md"
            >
              <button
                type="button"
                onClick={() => navigate(`/profile/${person.username || person.id}`)}
                className="cursor-pointer rounded-full focus-visible:ring-2 focus-visible:ring-[#1877F2]"
              >
                <ProfileAvatar
                  userId={person.id}
                  defaultAvatar={person.avatar_url || undefined}
                  name={person.display_name || person.username || 'User'}
                  className="w-16 h-16 rounded-full object-cover shadow-sm mb-2.5 border-2 border-white dark:border-gray-700"
                />
              </button>
              <p className="font-bold text-gray-900 dark:text-white truncate w-full flex items-center justify-center gap-1 text-sm">
                <span className="truncate">{person.display_name}</span>
                {person.is_verified && <VerifiedBadge size={14} />}
              </p>
              <p className="text-xs text-gray-500 dark:text-gray-400 truncate w-full mt-0.5">
                {person.username ? `@${person.username}` : 'Next member'} · From contacts
              </p>

              <div className="w-full mt-3">
                {person.is_pending ? (
                  <button
                    type="button"
                    onClick={() => onCancelRequest(person.friendship_id || '', person.id)}
                    className="w-full min-h-[40px] bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400 py-2 px-3 rounded-xl font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 hover:bg-red-100 dark:hover:bg-red-900/40 transition-colors"
                  >
                    <X size={15} />
                    <span>Cancel Request</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onSendRequest(person.id)}
                    className="w-full min-h-[40px] bg-[#1877F2] hover:bg-blue-600 text-white py-2 px-3 rounded-xl font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <UserPlus size={15} />
                    <span>Add Friend</span>
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      ) : permissionStatus === 'denied' ? (
        <div className="p-4 rounded-xl bg-gray-50 dark:bg-gray-900/60 border border-gray-200/70 dark:border-gray-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs sm:text-sm text-gray-600 dark:text-gray-300">
          <div className="flex items-center gap-3 min-w-0">
            <Users size={18} className="text-gray-500 shrink-0" />
            <span>
              Contacts permission is not granted yet. Tap <strong>Sync Contacts</strong> to allow permission and find friends.
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {canOpenAppSettings && onOpenAppSettings && (
              <button
                type="button"
                onClick={onOpenAppSettings}
                className="px-3 py-1.5 rounded-lg border border-gray-300 dark:border-gray-700 text-gray-700 dark:text-gray-200 font-bold text-xs whitespace-nowrap"
              >
                App Settings
              </button>
            )}
            <button
              type="button"
              onClick={onSyncContacts}
              className="px-3 py-1.5 rounded-lg bg-[#1877F2] text-white font-bold text-xs whitespace-nowrap"
            >
              Allow Contacts
            </button>
          </div>
        </div>
      ) : isGranted && lastSyncedAt > 0 ? (
        <div className="p-4 rounded-xl bg-gray-50 dark:bg-gray-900/60 border border-gray-200/70 dark:border-gray-800 text-center text-xs sm:text-sm text-gray-500 dark:text-gray-400">
          No new matching contacts found on Next yet. Tap <strong>Sync Contacts</strong> anytime to check again.
        </div>
      ) : (
        <div className="p-4 rounded-xl bg-gray-50 dark:bg-gray-900/60 border border-gray-200/70 dark:border-gray-800 flex items-center justify-between gap-3 text-xs sm:text-sm text-gray-600 dark:text-gray-300">
          <div className="flex items-center gap-3 min-w-0">
            <Users size={18} className="text-[#1877F2] shrink-0" />
            <span>
              {mode === 'unsupported'
                ? isAndroidWebView
                  ? 'Android Contacts bridge is not connected in this app build. Update your Android WebView APK bridge or check App Settings.'
                  : 'Contacts permission sync runs automatically in the Next Android App (or supported mobile browsers).'
                : 'Tap Sync Contacts to upload your contacts and discover people you already know.'}
            </span>
          </div>
          {mode === 'unsupported' && canOpenAppSettings && onOpenAppSettings && (
            <button
              type="button"
              onClick={onOpenAppSettings}
              className="shrink-0 px-3 py-1.5 rounded-lg border border-gray-300 dark:border-gray-700 text-gray-700 dark:text-gray-200 font-bold text-xs whitespace-nowrap"
            >
              App Settings
            </button>
          )}
        </div>
      )}
    </section>
  );
};
