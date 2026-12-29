import React, { useEffect, useMemo, useState } from 'react';
import {
  User,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
} from 'firebase/firestore';
import {
  Globe,
  Megaphone,
  Sliders,
  LayoutGrid,
  Moon,
  Sun,
  PhoneCall,
  ShieldCheck,
  Users,
  History,
  LogOut,
  Check,
  AlertCircle,
  Loader2,
  Menu,
  X,
  Save,
  RotateCcw,
  BookOpen,
  LayoutDashboard,
  RefreshCw,
  FolderOpen,
  ShieldAlert,
} from 'lucide-react';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
  SUPER_ADMIN_EMAIL,
  testFirestoreConnection,
} from './firebase';
import {
  AdminMember,
  ConfigHistoryItem,
  DEFAULT_CONFIG,
  mergeWithDefaults,
  RemoteAppConfig,
  validateConfigBeforePublish,
} from './types';
import {
  AdsSection,
  DomainsSection,
  UiFeaturesSection,
  WidgetsSection,
} from './components/SectionsCore';
import {
  CallScreenSection,
  HistoryJsonSection,
  IslamicSection,
  SecurityAuthSection,
  TeamSection,
} from './components/SectionsAdvanced';
import {
  CacheRefreshSection,
  FileOpenerShareSection,
  KillSwitchesLimitsSection,
  OverviewSection,
} from './components/SectionsOps';

type TabId =
  | 'overview'
  | 'domains'
  | 'cache'
  | 'ads'
  | 'ui'
  | 'widgets'
  | 'file-opener'
  | 'islamic'
  | 'call'
  | 'security'
  | 'kills'
  | 'team'
  | 'history';

const NAV_ITEMS: { id: TabId; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'domains', label: 'Domains & Routing', icon: Globe },
  { id: 'cache', label: 'Cache & Refresh', icon: RefreshCw },
  { id: 'ads', label: 'Ads & Timers', icon: Megaphone },
  { id: 'ui', label: 'UI & Features', icon: Sliders },
  { id: 'widgets', label: 'Widgets', icon: LayoutGrid },
  { id: 'file-opener', label: 'File Opener & Share', icon: FolderOpen },
  { id: 'islamic', label: 'Islamic Companion', icon: BookOpen },
  { id: 'call', label: 'Call Screen', icon: PhoneCall },
  { id: 'security', label: 'Security & Auth', icon: ShieldCheck },
  { id: 'kills', label: 'Kill Switches & Push', icon: ShieldAlert },
  { id: 'team', label: 'Team & Status', icon: Users },
  { id: 'history', label: 'History & JSON', icon: History },
];

export default function App() {
  const [dark, setDark] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('next_admin_theme');
      if (saved === 'light') return false;
      return true;
    } catch {
      return true;
    }
  });

  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [isAuthorized, setIsAuthorized] = useState(false);
  const [checkingRole, setCheckingRole] = useState(false);
  const [authError, setAuthError] = useState('');

  const [activeTab, setActiveTab] = useState<TabId>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [savedConfig, setSavedConfig] = useState<RemoteAppConfig>(() => structuredClone(DEFAULT_CONFIG));
  const [draftConfig, setDraftConfig] = useState<RemoteAppConfig>(() => structuredClone(DEFAULT_CONFIG));
  const [hasRemoteDoc, setHasRemoteDoc] = useState(false);
  const [loadingData, setLoadingData] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [publishNote, setPublishNote] = useState('');
  const [toast, setToast] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const [admins, setAdmins] = useState<AdminMember[]>([]);
  const [history, setHistory] = useState<ConfigHistoryItem[]>([]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    try {
      localStorage.setItem('next_admin_theme', dark ? 'dark' : 'light');
    } catch {}
  }, [dark]);

  useEffect(() => {
    void testFirestoreConnection();
    const unsub = onAuthStateChanged(auth, async (u) => {
      setUser(u);
      setAuthReady(true);
      setAuthError('');

      if (!u) {
        setIsAuthorized(false);
        return;
      }

      if (!u.emailVerified) {
        setIsAuthorized(false);
        return;
      }

      if (u.email?.toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase()) {
        setIsAuthorized(true);
        return;
      }

      setCheckingRole(true);
      try {
        const snap = await getDoc(doc(db, 'admins', u.uid));
        setIsAuthorized(snap.exists());
      } catch (err) {
        console.warn('Admin role check failed:', err);
        setIsAuthorized(false);
      } finally {
        setCheckingRole(false);
      }
    });
    return unsub;
  }, []);

  const isSuperAdmin = Boolean(
    user?.emailVerified && user.email?.toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase()
  );

  const showToast = (kind: 'success' | 'error', text: string) => {
    setToast({ kind, text });
    window.setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  };

  const loadAllData = async () => {
    if (!auth.currentUser) return;
    setLoadingData(true);
    try {
      const liveRef = doc(db, 'app_config', 'live');
      const liveSnap = await getDoc(liveRef);
      if (liveSnap.exists()) {
        const merged = mergeWithDefaults(liveSnap.data() as Partial<RemoteAppConfig>);
        setSavedConfig(merged);
        setDraftConfig(structuredClone(merged));
        setHasRemoteDoc(true);
      } else {
        const initial = mergeWithDefaults(DEFAULT_CONFIG);
        setSavedConfig(initial);
        setDraftConfig(structuredClone(initial));
        setHasRemoteDoc(false);
      }

      try {
        const histQ = query(
          collection(db, 'app_config_history'),
          orderBy('revision', 'desc'),
          limit(20)
        );
        const histSnap = await getDocs(histQ);
        const rows: ConfigHistoryItem[] = histSnap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<ConfigHistoryItem, 'id'>),
        }));
        setHistory(rows);
      } catch (e) {
        console.warn('Could not load history:', e);
      }

      try {
        const admSnap = await getDocs(query(collection(db, 'admins'), limit(50)));
        setAdmins(admSnap.docs.map((d) => d.data() as AdminMember));
      } catch (e) {
        console.warn('Could not load admins:', e);
      }
    } catch (error) {
      try {
        handleFirestoreError(error, OperationType.GET, 'app_config/live');
      } catch (wrapped) {
        showToast('error', 'Failed to load live config. Check Firestore rules and connection.');
        console.error(wrapped);
      }
    } finally {
      setLoadingData(false);
    }
  };

  useEffect(() => {
    if (authReady && isAuthorized) {
      void loadAllData();
    }
  }, [authReady, isAuthorized]);

  const isDirty = useMemo(
    () => JSON.stringify(draftConfig) !== JSON.stringify(savedConfig),
    [draftConfig, savedConfig]
  );

  const updateDraft = (mutator: (draft: RemoteAppConfig) => void) => {
    setDraftConfig((prev) => {
      const next = structuredClone(prev);
      mutator(next);
      return next;
    });
  };

  const handleSignIn = async () => {
    setAuthError('');
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err: any) {
      setAuthError(err?.message || 'Google sign-in failed.');
    }
  };

  const handlePublish = async (overrideDraft?: RemoteAppConfig, overrideNote?: string) => {
    const targetDraft = overrideDraft || draftConfig;
    const errors = validateConfigBeforePublish(targetDraft);
    if (errors.length > 0) {
      showToast('error', errors[0]);
      return;
    }

    setPublishing(true);
    try {
      const nowIso = new Date().toISOString();
      const nextRevision = (savedConfig.revision || 0) + 1;
      const actor = user?.email || user?.uid || 'admin';

      const payload: RemoteAppConfig = {
        ...targetDraft,
        version: 5,
        revision: nextRevision,
        updatedAt: nowIso,
        updatedBy: actor,
      };

      await setDoc(doc(db, 'app_config', 'live'), payload);

      const effectiveNote = (overrideNote || publishNote).trim().slice(0, 300) || `Published from ${activeTab}`;
      const historyId = `rev_${nextRevision}_${Date.now()}`;
      try {
        await setDoc(doc(db, 'app_config_history', historyId), {
          revision: nextRevision,
          note: effectiveNote,
          snapshot: payload,
          createdAt: nowIso,
          createdBy: actor,
        });
        setHistory((prev) => [
          {
            id: historyId,
            revision: nextRevision,
            note: effectiveNote,
            snapshot: payload,
            createdAt: nowIso,
            createdBy: actor,
          },
          ...prev,
        ].slice(0, 20));
      } catch (histErr) {
        console.warn('Snapshot history write warning:', histErr);
      }

      setSavedConfig(structuredClone(payload));
      setDraftConfig(structuredClone(payload));
      setHasRemoteDoc(true);
      setPublishNote('');
      showToast('success', overrideNote ? `Done! ${overrideNote} (Rev ${nextRevision} live).` : `Published Revision ${nextRevision} live to website & Android app.`);
    } catch (error) {
      try {
        handleFirestoreError(error, OperationType.WRITE, 'app_config/live');
      } catch {
        showToast('error', 'Publish denied or failed. Verify your Firestore rules and admin account.');
      }
    } finally {
      setPublishing(false);
    }
  };

  const handleForceClearCache = async (note?: string) => {
    const nextDraft = structuredClone(draftConfig);
    const nextEpoch = (savedConfig.cacheControl?.cacheEpoch || draftConfig.cacheControl?.cacheEpoch || 0) + 1;
    nextDraft.cacheControl = {
      ...nextDraft.cacheControl,
      cacheEpoch: nextEpoch,
      lastClearedAt: new Date().toISOString(),
      note: note || `Global cache flush v${nextEpoch}`,
    };
    setDraftConfig(nextDraft);
    await handlePublish(nextDraft, `Cleared all users' cache (Epoch v${nextEpoch})`);
  };

  const handleAddAdmin = async (member: Omit<AdminMember, 'addedAt' | 'addedBy'>) => {
    try {
      const docData: AdminMember = {
        ...member,
        addedAt: new Date().toISOString(),
        addedBy: user?.email || SUPER_ADMIN_EMAIL,
      };
      await setDoc(doc(db, 'admins', member.uid), docData);
      setAdmins((prev) => [...prev.filter((a) => a.uid !== member.uid), docData]);
      showToast('success', `Added ${member.email} as ${member.role}.`);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `admins/${member.uid}`);
    }
  };

  const handleRemoveAdmin = async (uid: string) => {
    try {
      await deleteDoc(doc(db, 'admins', uid));
      setAdmins((prev) => prev.filter((a) => a.uid !== uid));
      showToast('success', 'Removed admin member.');
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `admins/${uid}`);
    }
  };

  if (!authReady || checkingRole) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8FAFC] dark:bg-[#0B1120]">
        <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#0B1120] flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-8">
          <div className="w-10 h-10 rounded-lg bg-blue-600 text-white flex items-center justify-center mb-5 font-semibold text-base">
            N
          </div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
            Next Control Console
          </h1>
          <p className="text-[13px] text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed">
            Sign in with your verified Google admin account to manage live app links, AdMob rules,
            widgets, call screens, and security policies.
          </p>
          {authError ? (
            <div className="mt-4 p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-[12px] text-red-700 dark:text-red-300">
              {authError}
            </div>
          ) : null}
          <button
            type="button"
            onClick={handleSignIn}
            className="mt-6 w-full py-2.5 px-4 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-[13px] font-semibold hover:opacity-90 transition-opacity"
          >
            Continue with Google
          </button>
          <p className="mt-5 text-[12px] text-slate-400 text-center">
            No API secrets required in Vercel · Protected by Firestore Security Rules
          </p>
        </div>
      </div>
    );
  }

  if (!isAuthorized) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#0B1120] flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-7">
          <div className="w-10 h-10 rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center mb-4">
            <AlertCircle className="w-5 h-5" />
          </div>
          <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Access Restricted
          </h1>
          <p className="text-[13px] text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed">
            Your signed-in account ({user.email}) is not authorized to edit live settings. Ask the
            owner to grant access using your Firebase UID below:
          </p>
          <div className="mt-4 p-3 rounded-lg bg-slate-100 dark:bg-[#0B1120] font-mono text-[12px] text-slate-800 dark:text-slate-200 break-all">
            {user.uid}
          </div>
          <button
            type="button"
            onClick={() => signOut(auth)}
            className="mt-5 inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-[13px] font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <LogOut className="w-4 h-4" />
            Sign out
          </button>
        </div>
      </div>
    );
  }

  const activeNav = NAV_ITEMS.find((n) => n.id === activeTab) || NAV_ITEMS[0];

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 flex">
      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 bg-white dark:bg-[#0F172A] border-r border-slate-200 dark:border-slate-800 flex flex-col transition-transform lg:translate-x-0 lg:static ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="h-16 px-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <span className="text-[15px] font-semibold tracking-tight whitespace-nowrap">
            Next Control Console
          </span>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="lg:hidden p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Close menu"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav className="flex-1 p-3 space-y-0.5 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  setMobileMenuOpen(false);
                }}
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13px] font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
          <div className="text-[12px] text-slate-500 dark:text-slate-400">
            <div className="font-medium text-slate-800 dark:text-slate-200 truncate">
              {user.email}
            </div>
            <div className="mt-0.5 tabular-nums">
              {hasRemoteDoc ? `Live · Rev ${savedConfig.revision || 0}` : 'Not published yet'}
            </div>
          </div>
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setDark((d) => !d)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[12px] hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              {dark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              {dark ? 'Light' : 'Dark'}
            </button>
            <button
              type="button"
              onClick={() => signOut(auth)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[12px] text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign out
            </button>
          </div>
        </div>
      </aside>

      {mobileMenuOpen ? (
        <div
          className="fixed inset-0 z-30 bg-black/40 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      ) : null}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-20 h-16 px-4 md:px-8 bg-white/95 dark:bg-[#0B1120]/95 backdrop-blur border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-[14px] min-w-0">
              <span className="hidden sm:inline text-slate-400">Console</span>
              <span className="hidden sm:inline text-slate-300 dark:text-slate-700">/</span>
              <h1 className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                {activeNav.label}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {isDirty ? (
              <button
                type="button"
                onClick={() => setDraftConfig(structuredClone(savedConfig))}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-[12px] font-medium hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Discard
              </button>
            ) : null}
            <button
              type="button"
              disabled={publishing || (!isDirty && hasRemoteDoc)}
              onClick={() => void handlePublish()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-[13px] font-medium disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap transition-colors"
            >
              {publishing ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Save className="w-4 h-4" />
              )}
              {hasRemoteDoc ? 'Publish Live' : 'Initialize Live Config'}
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 md:p-8 max-w-[1160px] w-full mx-auto">
          {toast ? (
            <div
              className={`mb-5 px-4 py-3 rounded-lg border text-[13px] flex items-center gap-2.5 ${
                toast.kind === 'success'
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-200'
                  : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900 text-red-800 dark:text-red-200'
              }`}
            >
              {toast.kind === 'success' ? (
                <Check className="w-4 h-4 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              <span>{toast.text}</span>
            </div>
          ) : null}

          {isDirty ? (
            <div className="mb-5 px-4 py-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 flex flex-wrap items-center justify-between gap-3">
              <span className="text-[12px] font-medium text-amber-900 dark:text-amber-200">
                You have unpublished changes in your draft.
              </span>
              <input
                type="text"
                value={publishNote}
                placeholder="Optional revision note (e.g. Turned off Islamic ads)"
                onChange={(e) => setPublishNote(e.target.value)}
                className="rounded-md border border-amber-300 dark:border-amber-800 bg-white dark:bg-[#0B1120] px-2.5 py-1 text-[12px] text-slate-900 dark:text-slate-100 w-full sm:w-72 focus:outline-none focus:ring-2 focus:ring-amber-500/30"
              />
            </div>
          ) : null}

          {loadingData ? (
            <div className="py-20 flex items-center justify-center">
              <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
            </div>
          ) : (
            <>
              {activeTab === 'overview' ? (
                <OverviewSection
                  config={draftConfig}
                  hasRemoteDoc={hasRemoteDoc}
                  publishing={publishing}
                  onForceClearCache={handleForceClearCache}
                  onJumpTab={(t) => setActiveTab(t)}
                  update={updateDraft}
                />
              ) : null}
              {activeTab === 'domains' ? (
                <DomainsSection config={draftConfig} update={updateDraft} />
              ) : null}
              {activeTab === 'cache' ? (
                <CacheRefreshSection
                  config={draftConfig}
                  update={updateDraft}
                  publishing={publishing}
                  onForceClearCache={handleForceClearCache}
                />
              ) : null}
              {activeTab === 'ads' ? (
                <AdsSection config={draftConfig} update={updateDraft} />
              ) : null}
              {activeTab === 'ui' ? (
                <UiFeaturesSection config={draftConfig} update={updateDraft} />
              ) : null}
              {activeTab === 'widgets' ? (
                <WidgetsSection config={draftConfig} update={updateDraft} />
              ) : null}
              {activeTab === 'file-opener' ? (
                <FileOpenerShareSection config={draftConfig} update={updateDraft} />
              ) : null}
              {activeTab === 'islamic' ? (
                <IslamicSection config={draftConfig} update={updateDraft} />
              ) : null}
              {activeTab === 'call' ? (
                <CallScreenSection config={draftConfig} update={updateDraft} />
              ) : null}
              {activeTab === 'security' ? (
                <SecurityAuthSection config={draftConfig} update={updateDraft} />
              ) : null}
              {activeTab === 'kills' ? (
                <KillSwitchesLimitsSection config={draftConfig} update={updateDraft} />
              ) : null}
              {activeTab === 'team' ? (
                <TeamSection
                  config={draftConfig}
                  update={updateDraft}
                  admins={admins}
                  isSuperAdmin={isSuperAdmin}
                  superAdminEmail={SUPER_ADMIN_EMAIL}
                  currentUid={user.uid}
                  onAddAdmin={handleAddAdmin}
                  onRemoveAdmin={handleRemoveAdmin}
                />
              ) : null}
              {activeTab === 'history' ? (
                <HistoryJsonSection
                  config={draftConfig}
                  history={history}
                  onRollback={(snapshot, rev) => {
                    setDraftConfig(mergeWithDefaults(snapshot));
                    setPublishNote(`Rollback to revision ${rev}`);
                    showToast('success', `Loaded revision ${rev} into draft. Click Publish Live to apply.`);
                  }}
                  onImport={(parsed) => {
                    setDraftConfig(mergeWithDefaults(parsed));
                    showToast('success', 'Imported JSON into draft. Review and click Publish Live.');
                  }}
                  onResetDefaults={() => {
                    setDraftConfig(mergeWithDefaults(DEFAULT_CONFIG));
                    showToast('success', 'Draft reset to safe defaults.');
                  }}
                />
              ) : null}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
