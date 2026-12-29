import React, { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { WifiOff, FolderOpen, RefreshCw } from 'lucide-react';

export function useOnlineStatus(): boolean {
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  return isOnline;
}

export const OfflineBanner: React.FC = () => {
  const isOnline = useOnlineStatus();
  const location = useLocation();

  if (isOnline) return null;

  const isOnFileOpener = location.pathname.startsWith('/file-opener');

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-20 lg:bottom-4 left-1/2 -translate-x-1/2 z-[110] w-[94%] max-w-md rounded-2xl bg-slate-900/95 dark:bg-zinc-900/95 text-white border border-slate-700/70 shadow-xl px-4 py-2.5 flex items-center justify-between gap-3 backdrop-blur-md"
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <WifiOff className="w-4 h-4 text-amber-400 shrink-0" />
        <span className="text-xs font-medium truncate">
          Offline Mode · Cached data &amp; tools active
        </span>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        {!isOnFileOpener && (
          <Link
            to="/file-opener"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#1877F2] hover:bg-blue-600 text-white text-xs font-semibold whitespace-nowrap transition-colors"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            <span>Open Files</span>
          </Link>
        )}
        <button
          type="button"
          onClick={() => window.location.reload()}
          aria-label="Retry connection"
          className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};

export default OfflineBanner;
