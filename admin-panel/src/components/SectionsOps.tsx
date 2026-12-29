import React, { useState } from 'react';
import {
  RefreshCw,
  PauseCircle,
  PlayCircle,
  Wrench,
  Globe,
  Copy,
  Check,
  ShieldAlert,
  ExternalLink,
  FolderOpen,
  Share2,
  Send,
} from 'lucide-react';
import { RemoteAppConfig } from '../types';
import {
  FieldRow,
  inputClass,
  NumberInput,
  SectionBlock,
  TextInput,
  ToggleRow,
} from './Controls';

interface SectionProps {
  config: RemoteAppConfig;
  update: (mutator: (draft: RemoteAppConfig) => void) => void;
}

export const OverviewSection: React.FC<{
  config: RemoteAppConfig;
  hasRemoteDoc: boolean;
  publishing: boolean;
  onForceClearCache: (note?: string) => Promise<void>;
  onJumpTab: (tab: any) => void;
  update: (mutator: (draft: RemoteAppConfig) => void) => void;
}> = ({ config, hasRemoteDoc, publishing, onForceClearCache, onJumpTab, update }) => {
  const safeStartHost = (() => {
    try {
      return new URL(config.startUrl).hostname;
    } catch {
      return config.startUrl;
    }
  })();

  const activeKillSwitches = Object.values(config.killSwitches).filter(Boolean).length;
  const activeFeatures = Object.values(config.features).filter(Boolean).length;
  const totalFeatures = Object.keys(config.features).length;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-4">
          <p className="text-[12px] text-slate-500 dark:text-slate-400">Active Primary Domain</p>
          <p className="text-[16px] font-semibold text-slate-900 dark:text-slate-100 mt-1 truncate">
            {safeStartHost}
          </p>
          <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
            {config.fallbackUrls.length} backup mirror{config.fallbackUrls.length === 1 ? '' : 's'}
          </p>
        </div>

        <div className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-4">
          <p className="text-[12px] text-slate-500 dark:text-slate-400">Cache Epoch</p>
          <p className="text-[22px] font-semibold text-slate-900 dark:text-slate-100 mt-1 tabular-nums">
            v{config.cacheControl.cacheEpoch || 0}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5 truncate">
            {config.cacheControl.lastClearedAt
              ? `Cleared ${new Date(config.cacheControl.lastClearedAt).toLocaleDateString()}`
              : 'No global flush yet'}
          </p>
        </div>

        <div className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-4">
          <p className="text-[12px] text-slate-500 dark:text-slate-400">Ads & Revenue</p>
          <p className="text-[18px] font-semibold mt-1 text-slate-900 dark:text-slate-100">
            {config.ads.enabled ? 'Active' : 'Paused'}
          </p>
          <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
            {config.ads.pausedAdRoutes.length} routes kept ad-free
          </p>
        </div>

        <div className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-4">
          <p className="text-[12px] text-slate-500 dark:text-slate-400">Live Status</p>
          <p className="text-[18px] font-semibold mt-1 text-slate-900 dark:text-slate-100">
            {config.maintenance.enabled
              ? 'Maintenance'
              : activeKillSwitches > 0
              ? `${activeKillSwitches} Restricted`
              : hasRemoteDoc
              ? `Online · Rev ${config.revision}`
              : 'Draft Only'}
          </p>
          <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
            {activeFeatures}/{totalFeatures} modules enabled
          </p>
        </div>
      </div>

      <SectionBlock
        title="One-Click Operations"
        description="Immediate actions that take effect across Android app WebViews and the live website."
      >
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
          <button
            type="button"
            disabled={publishing}
            onClick={() => void onForceClearCache('One-click flush from Overview')}
            className="flex flex-col items-start gap-2 p-4 rounded-xl border border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/30 hover:bg-blue-100/70 dark:hover:bg-blue-950/50 transition-colors text-left disabled:opacity-50"
          >
            <RefreshCw className={`w-5 h-5 text-blue-600 dark:text-blue-400 ${publishing ? 'animate-spin' : ''}`} />
            <div>
              <div className="text-[13px] font-semibold text-slate-900 dark:text-slate-100">
                Force Clear All Cache
              </div>
              <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                Bumps epoch & reloads apps fresh
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() =>
              update((d) => {
                d.ads.enabled = !d.ads.enabled;
              })
            }
            className="flex flex-col items-start gap-2 p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors text-left"
          >
            {config.ads.enabled ? (
              <PauseCircle className="w-5 h-5 text-amber-500" />
            ) : (
              <PlayCircle className="w-5 h-5 text-emerald-500" />
            )}
            <div>
              <div className="text-[13px] font-semibold text-slate-900 dark:text-slate-100">
                {config.ads.enabled ? 'Pause All Ads' : 'Resume All Ads'}
              </div>
              <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                Draft toggle · click Publish Live
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() =>
              update((d) => {
                d.maintenance.enabled = !d.maintenance.enabled;
              })
            }
            className="flex flex-col items-start gap-2 p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors text-left"
          >
            <Wrench className={`w-5 h-5 ${config.maintenance.enabled ? 'text-emerald-500' : 'text-red-500'}`} />
            <div>
              <div className="text-[13px] font-semibold text-slate-900 dark:text-slate-100">
                {config.maintenance.enabled ? 'Exit Maintenance' : 'Enter Maintenance'}
              </div>
              <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                Offline File Opener stays available
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onJumpTab('domains')}
            className="flex flex-col items-start gap-2 p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors text-left"
          >
            <Globe className="w-5 h-5 text-sky-500" />
            <div>
              <div className="text-[13px] font-semibold text-slate-900 dark:text-slate-100">
                Switch App Domain
              </div>
              <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                Move Android app to any custom URL
              </div>
            </div>
          </button>
        </div>
      </SectionBlock>

      <SectionBlock
        title="Quick Shortcuts & Active Setup"
        description="Jump straight into the most commonly adjusted areas."
      >
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-[13px]">
          <button
            type="button"
            onClick={() => onJumpTab('file-opener')}
            className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-blue-400 dark:hover:border-blue-600 text-left flex items-start gap-3 transition-colors"
          >
            <FolderOpen className="w-4 h-4 text-sky-500 mt-0.5 shrink-0" />
            <div>
              <div className="font-medium text-slate-900 dark:text-slate-100">Offline File Opener</div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                Native hidden viewer · {config.fileOpener.enabled ? 'Enabled' : 'Disabled'}
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onJumpTab('file-opener')}
            className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-blue-400 dark:hover:border-blue-600 text-left flex items-start gap-3 transition-colors"
          >
            <Share2 className="w-4 h-4 text-teal-500 mt-0.5 shrink-0" />
            <div>
              <div className="font-medium text-slate-900 dark:text-slate-100">Share-to-Next Chooser</div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                {config.shareSheet.uploadLabel} / {config.shareSheet.chatLabel}
              </div>
            </div>
          </button>

          <a
            href={config.startUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-blue-400 dark:hover:border-blue-600 text-left flex items-start gap-3 transition-colors"
          >
            <ExternalLink className="w-4 h-4 text-emerald-500 mt-0.5 shrink-0" />
            <div>
              <div className="font-medium text-slate-900 dark:text-slate-100">Open Live Website</div>
              <div className="text-[11px] text-slate-500 mt-0.5 truncate max-w-[200px]">
                {config.startUrl}
              </div>
            </div>
          </a>
        </div>
      </SectionBlock>
    </div>
  );
};

export const CacheRefreshSection: React.FC<{
  config: RemoteAppConfig;
  update: (mutator: (draft: RemoteAppConfig) => void) => void;
  publishing: boolean;
  onForceClearCache: (note?: string) => Promise<void>;
}> = ({ config, update, publishing, onForceClearCache }) => {
  const [note, setNote] = useState(config.cacheControl.note || '');
  const cc = config.cacheControl;

  return (
    <div className="space-y-6">
      <SectionBlock
        title="One-Click Global Cache Clear & Force Reload"
        description="Whenever you deploy a major website update (e.g. v1 → v2) and want every Android WebView and browser user to dump stale cached files instead of seeing a white screen, click the button below."
      >
        <div className="rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900/60 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="text-[14px] font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
              Current Cache Epoch: v{cc.cacheEpoch || 0}
            </div>
            <div className="text-[12px] text-slate-600 dark:text-slate-400 mt-1">
              {cc.lastClearedAt
                ? `Last global flush: ${new Date(cc.lastClearedAt).toLocaleString()}`
                : 'No global cache flush has been triggered yet.'}
            </div>
          </div>
          <button
            type="button"
            disabled={publishing}
            onClick={() => void onForceClearCache(note.trim() || 'Force cache refresh')}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-[13px] font-semibold whitespace-nowrap disabled:opacity-50 transition-colors"
          >
            <RefreshCw className={`w-4 h-4 ${publishing ? 'animate-spin' : ''}`} />
            Force Clear All Users&apos; Cache Now
          </button>
        </div>

        <FieldRow
          label="Flush Reason / Note"
          hint="Recorded in revision history so you remember why cache was cleared."
        >
          <TextInput
            value={note}
            placeholder="e.g. Deployed v2 UI — fixing stale white screen"
            onChange={(val) => {
              setNote(val);
              update((d) => {
                d.cacheControl.note = val;
              });
            }}
          />
        </FieldRow>

        <ToggleRow
          label="Clear Android WebView Cache"
          description="Calls wv.clearCache(true) on all Android devices once per epoch bump."
          checked={cc.clearWebViewCache}
          onChange={(next) =>
            update((d) => {
              d.cacheControl.clearWebViewCache = next;
            })
          }
        />
        <ToggleRow
          label="Unregister Service Workers & Cache Storage"
          description="Deletes stale PWA / offline HTTP caches inside browsers and WebView."
          checked={cc.clearServiceWorker}
          onChange={(next) =>
            update((d) => {
              d.cacheControl.clearServiceWorker = next;
            })
          }
        />
        <ToggleRow
          label="Clear Session / Web Storage on Bump"
          description="Use only if a broken client state causes crashes (keeps auth tokens safe on web)."
          checked={cc.clearStorageOnBump}
          onChange={(next) =>
            update((d) => {
              d.cacheControl.clearStorageOnBump = next;
            })
          }
        />
        <ToggleRow
          label="Clear WebView Cookies on Bump (Caution)"
          description="Keep OFF unless you intentionally want to sign out every user."
          checked={cc.clearCookiesOnBump}
          onChange={(next) =>
            update((d) => {
              d.cacheControl.clearCookiesOnBump = next;
            })
          }
        />
      </SectionBlock>
    </div>
  );
};

export const FileOpenerShareSection: React.FC<SectionProps> = ({ config, update }) => {
  const fo = config.fileOpener;
  const ss = config.shareSheet;

  return (
    <div className="space-y-6">
      <SectionBlock
        title="Offline Native Android File Opener"
        description="Hidden viewer activity (no launcher icon) that opens videos, audio, images (zoom), PDFs, ZIP/APK/Office archives, code/JSON/CSV, and unknown binary files completely offline."
      >
        <ToggleRow
          label="Enable Offline File Opener"
          checked={fo.enabled}
          onChange={(next) =>
            update((d) => {
              d.fileOpener.enabled = next;
            })
          }
        />
        <FieldRow
          label="Max Text / Code Preview (KB)"
          hint="Prevents lag when opening massive log or JSON files (64–4096 KB)."
        >
          <NumberInput
            value={fo.maxTextPreviewKb}
            min={64}
            max={4096}
            suffix="KB"
            onChange={(val) =>
              update((d) => {
                d.fileOpener.maxTextPreviewKb = val;
              })
            }
          />
        </FieldRow>
        <FieldRow
          label="Max Archive Entries Listed"
          hint="Maximum files shown inside ZIP / APK / Office archives (50–2000)."
        >
          <NumberInput
            value={fo.maxArchiveEntries}
            min={50}
            max={2000}
            suffix="files"
            onChange={(val) =>
              update((d) => {
                d.fileOpener.maxArchiveEntries = val;
              })
            }
          />
        </FieldRow>
        <ToggleRow
          label="Allow Hex / Metadata Inspector"
          description="Lets users inspect SHA-256, magic bytes, and hex dump for unknown files (.usb, .bin, .dat)."
          checked={fo.allowHexInspector}
          onChange={(next) =>
            update((d) => {
              d.fileOpener.allowHexInspector = next;
            })
          }
        />
        <ToggleRow
          label="Allow Export / Save Copy"
          checked={fo.allowExport}
          onChange={(next) =>
            update((d) => {
              d.fileOpener.allowExport = next;
            })
          }
        />
        <ToggleRow
          label="Allow 'Send to Next' Bridge Button"
          description="Forwards any opened file into the Share-to-Next chooser (Upload or Chat)."
          checked={fo.allowShareBackToNext}
          onChange={(next) =>
            update((d) => {
              d.fileOpener.allowShareBackToNext = next;
            })
          }
        />
      </SectionBlock>

      <SectionBlock
        title="Share-to-Next Two-Option Chooser"
        description="Controls the modal shown whenever a user shares a photo, video, link, or file from Gallery/Files into Next."
      >
        <ToggleRow
          label="Enable Share-to-Next Chooser"
          checked={ss.enabled}
          onChange={(next) =>
            update((d) => {
              d.shareSheet.enabled = next;
            })
          }
        />
        <ToggleRow
          label="Show 'Upload Post' Option"
          checked={ss.allowUploadPost}
          onChange={(next) =>
            update((d) => {
              d.shareSheet.allowUploadPost = next;
            })
          }
        />
        <ToggleRow
          label="Show 'Send to Chat / Inbox' Option"
          checked={ss.allowSendToChat}
          onChange={(next) =>
            update((d) => {
              d.shareSheet.allowSendToChat = next;
            })
          }
        />
        <ToggleRow
          label="Show 'Open Offline' Option"
          checked={ss.allowOpenInFileOpener}
          onChange={(next) =>
            update((d) => {
              d.shareSheet.allowOpenInFileOpener = next;
            })
          }
        />
        <FieldRow label="Upload Button Label">
          <TextInput
            value={ss.uploadLabel}
            onChange={(val) =>
              update((d) => {
                d.shareSheet.uploadLabel = val;
              })
            }
          />
        </FieldRow>
        <FieldRow label="Chat / Inbox Button Label">
          <TextInput
            value={ss.chatLabel}
            onChange={(val) =>
              update((d) => {
                d.shareSheet.chatLabel = val;
              })
            }
          />
        </FieldRow>
        <FieldRow label="Offline Viewer Button Label">
          <TextInput
            value={ss.fileOpenerLabel}
            onChange={(val) =>
              update((d) => {
                d.shareSheet.fileOpenerLabel = val;
              })
            }
          />
        </FieldRow>
      </SectionBlock>
    </div>
  );
};

export const KillSwitchesLimitsSection: React.FC<SectionProps> = ({ config, update }) => {
  const ks = config.killSwitches;
  const lim = config.limits;
  const [pushTitle, setPushTitle] = useState('');
  const [pushBody, setPushBody] = useState('');
  const [pushRoute, setPushRoute] = useState('/');
  const [copied, setCopied] = useState(false);

  const pushPayload = JSON.stringify(
    {
      topic: 'all',
      title: pushTitle.trim() || 'Next Update',
      body: pushBody.trim() || 'Open Next to see what is new.',
      data: { route: pushRoute.trim() || '/' },
    },
    null,
    2
  );

  const copyPayload = async () => {
    try {
      await navigator.clipboard.writeText(pushPayload);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {}
  };

  return (
    <div className="space-y-6">
      <SectionBlock
        title="Emergency Kill Switches"
        description="Safely pause individual high-risk write actions during incidents without taking the entire app offline."
      >
        <div className="flex items-start gap-2.5 p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 text-[12px] text-amber-900 dark:text-amber-200 mb-2">
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
          <span>Read-only mode shows a live top notice banner across web and Android immediately after publishing.</span>
        </div>
        <ToggleRow
          label="Read-Only Mode"
          description="Keep browsing online while pausing writes and showing a global status notice."
          checked={ks.readOnlyMode}
          onChange={(next) =>
            update((d) => {
              d.killSwitches.readOnlyMode = next;
            })
          }
        />
        <ToggleRow
          label="Disable New Signups"
          checked={ks.disableSignups}
          onChange={(next) =>
            update((d) => {
              d.killSwitches.disableSignups = next;
            })
          }
        />
        <ToggleRow
          label="Disable Creating Posts"
          checked={ks.disablePosting}
          onChange={(next) =>
            update((d) => {
              d.killSwitches.disablePosting = next;
            })
          }
        />
        <ToggleRow
          label="Disable Comments"
          checked={ks.disableComments}
          onChange={(next) =>
            update((d) => {
              d.killSwitches.disableComments = next;
            })
          }
        />
        <ToggleRow
          label="Disable Audio / Video Calls"
          checked={ks.disableCalls}
          onChange={(next) =>
            update((d) => {
              d.killSwitches.disableCalls = next;
            })
          }
        />
        <ToggleRow
          label="Disable Media Uploads"
          checked={ks.disableUploads}
          onChange={(next) =>
            update((d) => {
              d.killSwitches.disableUploads = next;
            })
          }
        />
      </SectionBlock>

      <SectionBlock
        title="Platform Limits & Quotas"
        description="Remote guardrails exposed to your web and server endpoints via /api/app-config."
      >
        <FieldRow label="Max Upload File Size" hint="5–500 MB">
          <NumberInput
            value={lim.maxUploadMb}
            min={5}
            max={500}
            suffix="MB"
            onChange={(val) =>
              update((d) => {
                d.limits.maxUploadMb = val;
              })
            }
          />
        </FieldRow>
        <FieldRow label="Max Post Text Length" hint="200–20000 characters">
          <NumberInput
            value={lim.maxPostLength}
            min={200}
            max={20000}
            suffix="chars"
            onChange={(val) =>
              update((d) => {
                d.limits.maxPostLength = val;
              })
            }
          />
        </FieldRow>
        <FieldRow label="AI Requests / Minute" hint="1–120 requests per user">
          <NumberInput
            value={lim.aiRequestsPerMin}
            min={1}
            max={120}
            suffix="/ min"
            onChange={(val) =>
              update((d) => {
                d.limits.aiRequestsPerMin = val;
              })
            }
          />
        </FieldRow>
      </SectionBlock>

      <SectionBlock
        title="Push Broadcast Composer (Payload Builder)"
        description="Prepare a topic notification payload to send via your authenticated server route /api/send-notification (FCM server keys always stay private in Vercel)."
      >
        <FieldRow label="Notification Title">
          <TextInput
            value={pushTitle}
            placeholder="New update in Next!"
            onChange={setPushTitle}
          />
        </FieldRow>
        <FieldRow label="Notification Body">
          <textarea
            rows={2}
            value={pushBody}
            placeholder="Check out the new offline file viewer and faster chat sharing."
            onChange={(e) => setPushBody(e.target.value)}
            className={inputClass}
          />
        </FieldRow>
        <FieldRow label="Deep-Link Route">
          <TextInput
            mono
            value={pushRoute}
            placeholder="/ or /reels or /lab/islamic"
            onChange={setPushRoute}
          />
        </FieldRow>
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-medium text-slate-500">Generated JSON Payload</span>
            <button
              type="button"
              onClick={copyPayload}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-[12px] font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copied' : 'Copy JSON'}
            </button>
          </div>
          <pre className="p-3.5 rounded-lg bg-slate-950 text-slate-100 text-[12px] font-mono overflow-x-auto leading-relaxed">
            {pushPayload}
          </pre>
          <p className="text-[11px] text-slate-500 flex items-center gap-1.5">
            <Send className="w-3 h-3" />
            Direct browser FCM sending is intentionally disabled so server credentials never leak.
          </p>
        </div>
      </SectionBlock>
    </div>
  );
};
