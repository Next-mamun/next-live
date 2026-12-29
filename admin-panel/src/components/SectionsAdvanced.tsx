import React, { useState } from 'react';
import {
  Phone,
  PhoneOff,
  Plus,
  RotateCcw,
  Download,
  Upload,
  Trash2,
  UserPlus,
  Shield,
} from 'lucide-react';
import {
  AdminMember,
  ConfigHistoryItem,
  DEFAULT_CONFIG,
  RemoteAppConfig,
} from '../types';
import {
  ColorField,
  FieldRow,
  inputClass,
  NumberInput,
  SectionBlock,
  StringListEditor,
  TextInput,
  ToggleRow,
} from './Controls';

interface SectionProps {
  config: RemoteAppConfig;
  update: (mutator: (draft: RemoteAppConfig) => void) => void;
}

export const IslamicSection: React.FC<SectionProps> = ({ config, update }) => (
  <div className="space-y-6">
    <SectionBlock
      title="Islamic Companion Content"
      description="Update daily Quran ayah, hadith, announcement, and tasbih options live across the app and Android widget."
    >
      <ToggleRow
        label="Show Daily Hadith"
        checked={config.islamicWidget.showHadith}
        onChange={(next) => update((d) => { d.islamicWidget.showHadith = next; })}
      />
      <ToggleRow
        label="Show Daily Quran Ayah"
        checked={config.islamicWidget.showAyah}
        onChange={(next) => update((d) => { d.islamicWidget.showAyah = next; })}
      />
      <ToggleRow
        label="Show Tasbih Counter"
        checked={config.islamicWidget.showTasbih}
        onChange={(next) => update((d) => { d.islamicWidget.showTasbih = next; })}
      />
      <FieldRow label="Notice / Announcement">
        <TextInput
          value={config.islamicWidget.announcement}
          placeholder="Jumma Mubarak! Remember Surah Al-Kahf today."
          onChange={(v) => update((d) => { d.islamicWidget.announcement = v; })}
        />
      </FieldRow>
    </SectionBlock>

    <SectionBlock title="Daily Quran Ayah">
      <FieldRow label="Arabic Text">
        <input
          type="text"
          dir="rtl"
          value={config.islamicWidget.dailyAyah.ar}
          onChange={(e) => update((d) => { d.islamicWidget.dailyAyah.ar = e.target.value; })}
          className={`${inputClass} text-right text-base`}
        />
      </FieldRow>
      <FieldRow label="Bengali Translation">
        <textarea
          rows={2}
          value={config.islamicWidget.dailyAyah.bn}
          onChange={(e) => update((d) => { d.islamicWidget.dailyAyah.bn = e.target.value; })}
          className={inputClass}
        />
      </FieldRow>
      <FieldRow label="Surah Reference">
        <TextInput
          value={config.islamicWidget.dailyAyah.surah}
          onChange={(v) => update((d) => { d.islamicWidget.dailyAyah.surah = v; })}
        />
      </FieldRow>
    </SectionBlock>

    <SectionBlock title="Daily Hadith">
      <FieldRow label="Arabic Text">
        <input
          type="text"
          dir="rtl"
          value={config.islamicWidget.dailyHadith.ar}
          onChange={(e) => update((d) => { d.islamicWidget.dailyHadith.ar = e.target.value; })}
          className={`${inputClass} text-right text-base`}
        />
      </FieldRow>
      <FieldRow label="Bengali Translation">
        <textarea
          rows={2}
          value={config.islamicWidget.dailyHadith.bn}
          onChange={(e) => update((d) => { d.islamicWidget.dailyHadith.bn = e.target.value; })}
          className={inputClass}
        />
      </FieldRow>
      <FieldRow label="Hadith Source">
        <TextInput
          value={config.islamicWidget.dailyHadith.source}
          onChange={(v) => update((d) => { d.islamicWidget.dailyHadith.source = v; })}
        />
      </FieldRow>
    </SectionBlock>

    <SectionBlock
      title="Tasbih Presets"
      description="Customize the selectable dhikr options and target counts."
      rightSlot={
        <button
          type="button"
          onClick={() =>
            update((d) => {
              d.islamicWidget.tasbihOptions.push({
                label: 'La ilaha illallah',
                ar: 'لَا إِلٰهَ إِلَّا اللّٰهُ',
                target: 33,
              });
            })
          }
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-[12px] font-medium"
        >
          <Plus className="w-3.5 h-3.5" />
          Add Dhikr
        </button>
      }
    >
      <div className="space-y-2.5">
        {config.islamicWidget.tasbihOptions.map((item, idx) => (
          <div
            key={idx}
            className="grid grid-cols-1 md:grid-cols-[1fr_1fr_100px_36px] gap-2 items-center"
          >
            <TextInput
              value={item.label}
              placeholder="Bengali label"
              onChange={(val) =>
                update((d) => {
                  d.islamicWidget.tasbihOptions[idx].label = val;
                })
              }
            />
            <input
              type="text"
              dir="rtl"
              value={item.ar}
              placeholder="Arabic"
              onChange={(e) =>
                update((d) => {
                  d.islamicWidget.tasbihOptions[idx].ar = e.target.value;
                })
              }
              className={`${inputClass} text-right`}
            />
            <input
              type="number"
              min={1}
              max={10000}
              value={item.target}
              onChange={(e) =>
                update((d) => {
                  d.islamicWidget.tasbihOptions[idx].target = Math.max(1, Number(e.target.value) || 33);
                })
              }
              className={`${inputClass} tabular-nums font-mono`}
            />
            <button
              type="button"
              onClick={() =>
                update((d) => {
                  if (d.islamicWidget.tasbihOptions.length <= 1) return;
                  d.islamicWidget.tasbihOptions.splice(idx, 1);
                })
              }
              aria-label="Remove tasbih option"
              className="p-2 text-slate-400 hover:text-red-600 flex items-center justify-center"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        ))}
      </div>
    </SectionBlock>
  </div>
);

export const CallScreenSection: React.FC<SectionProps> = ({ config, update }) => {
  const c = config.incomingCallScreen;
  return (
    <div className="grid grid-cols-1 xl:grid-cols-[1fr_320px] gap-6 items-start">
      <div className="space-y-6">
        <SectionBlock
          title="Incoming Call Popup Design"
          description="Customize the full-screen Android incoming call notification popup shown even when the phone is locked."
        >
          <ToggleRow
            label="Custom Call Screen Enabled"
            checked={c.enabled}
            onChange={(next) => update((d) => { d.incomingCallScreen.enabled = next; })}
          />
          <FieldRow label="Voice Call Title">
            <TextInput
              value={c.voiceTitle}
              onChange={(v) => update((d) => { d.incomingCallScreen.voiceTitle = v; })}
            />
          </FieldRow>
          <FieldRow label="Video Call Title">
            <TextInput
              value={c.videoTitle}
              onChange={(v) => update((d) => { d.incomingCallScreen.videoTitle = v; })}
            />
          </FieldRow>
          <FieldRow label="Subtitle">
            <TextInput
              value={c.subtitle}
              onChange={(v) => update((d) => { d.incomingCallScreen.subtitle = v; })}
            />
          </FieldRow>
          <FieldRow label="Ringing Text">
            <TextInput
              value={c.ringingText}
              onChange={(v) => update((d) => { d.incomingCallScreen.ringingText = v; })}
            />
          </FieldRow>
          <FieldRow label="Answer Button Label">
            <TextInput
              value={c.answerLabel}
              onChange={(v) => update((d) => { d.incomingCallScreen.answerLabel = v; })}
            />
          </FieldRow>
          <FieldRow label="Decline Button Label">
            <TextInput
              value={c.declineLabel}
              onChange={(v) => update((d) => { d.incomingCallScreen.declineLabel = v; })}
            />
          </FieldRow>
          <FieldRow label="Ring Timeout (15–120s)">
            <NumberInput
              value={c.timeoutSec}
              min={15}
              max={120}
              suffix="sec"
              onChange={(v) => update((d) => { d.incomingCallScreen.timeoutSec = v; })}
            />
          </FieldRow>
          <FieldRow label="Decline Webhook URL" hint="Optional HTTPS endpoint notified when a user declines.">
            <TextInput
              mono
              value={c.declineEndpoint}
              placeholder="https://nextoai.vercel.app/api/calls/decline"
              onChange={(v) => update((d) => { d.incomingCallScreen.declineEndpoint = v.trim(); })}
            />
          </FieldRow>
        </SectionBlock>

        <SectionBlock title="Colors & Call Behavior">
          <FieldRow label="Gradient Top">
            <ColorField value={c.backgroundTopColor} onChange={(v) => update((d) => { d.incomingCallScreen.backgroundTopColor = v; })} />
          </FieldRow>
          <FieldRow label="Gradient Middle">
            <ColorField value={c.backgroundMidColor} onChange={(v) => update((d) => { d.incomingCallScreen.backgroundMidColor = v; })} />
          </FieldRow>
          <FieldRow label="Gradient Bottom">
            <ColorField value={c.backgroundBottomColor} onChange={(v) => update((d) => { d.incomingCallScreen.backgroundBottomColor = v; })} />
          </FieldRow>
          <FieldRow label="Accent Ring Color">
            <ColorField value={c.accentColor} onChange={(v) => update((d) => { d.incomingCallScreen.accentColor = v; })} />
          </FieldRow>
          <FieldRow label="Answer Button Color">
            <ColorField value={c.answerColor} onChange={(v) => update((d) => { d.incomingCallScreen.answerColor = v; })} />
          </FieldRow>
          <FieldRow label="Decline Button Color">
            <ColorField value={c.declineColor} onChange={(v) => update((d) => { d.incomingCallScreen.declineColor = v; })} />
          </FieldRow>
          <ToggleRow label="Play Ringtone" checked={c.playRingtone} onChange={(n) => update((d) => { d.incomingCallScreen.playRingtone = n; })} />
          <ToggleRow label="Vibrate Device" checked={c.vibrate} onChange={(n) => update((d) => { d.incomingCallScreen.vibrate = n; })} />
          <ToggleRow label="Show Pulse Ring" checked={c.showPulseRing} onChange={(n) => update((d) => { d.incomingCallScreen.showPulseRing = n; })} />
          <ToggleRow label="Show Avatar Border" checked={c.showAvatarBorder} onChange={(n) => update((d) => { d.incomingCallScreen.showAvatarBorder = n; })} />
        </SectionBlock>
      </div>

      <div className="xl:sticky xl:top-20">
        <div
          className="rounded-[28px] p-6 text-white border border-slate-800 aspect-[9/16] flex flex-col items-center justify-between shadow-lg"
          style={{
            background: `linear-gradient(180deg, ${c.backgroundTopColor || '#0B141A'} 0%, ${c.backgroundMidColor || '#0F2027'} 52%, ${c.backgroundBottomColor || '#091116'} 100%)`,
          }}
        >
          <div className="text-center pt-4">
            <p className="text-xs font-medium opacity-80">{c.voiceTitle || 'Next Voice Call'}</p>
            <p className="text-[11px] opacity-55 mt-0.5">{c.subtitle || 'End-to-end encrypted'}</p>
          </div>

          <div className="flex flex-col items-center">
            <div
              className="w-24 h-24 rounded-full flex items-center justify-center text-2xl font-bold bg-white/10"
              style={{
                border: c.showAvatarBorder ? `3px solid ${c.accentColor || '#25D366'}` : 'none',
                boxShadow: c.showPulseRing ? `0 0 0 12px ${c.accentColor || '#25D366'}22` : 'none',
              }}
            >
              NA
            </div>
            <h3 className="text-lg font-semibold mt-5">Amina Rahman</h3>
            <p className="text-xs mt-1 opacity-75">{c.ringingText || 'Ringing...'}</p>
          </div>

          <div className="w-full flex items-center justify-around pb-4">
            <div className="flex flex-col items-center gap-2">
              <div
                className="w-14 h-14 rounded-full flex items-center justify-center shadow"
                style={{ backgroundColor: c.declineColor || '#EF4444' }}
              >
                <PhoneOff className="w-5 h-5 text-white" />
              </div>
              <span className="text-xs font-medium opacity-90">{c.declineLabel || 'Decline'}</span>
            </div>
            <div className="flex flex-col items-center gap-2">
              <div
                className="w-14 h-14 rounded-full flex items-center justify-center shadow"
                style={{ backgroundColor: c.answerColor || '#22C55E' }}
              >
                <Phone className="w-5 h-5 text-white" />
              </div>
              <span className="text-xs font-medium opacity-90">{c.answerLabel || 'Answer'}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export const SecurityAuthSection: React.FC<SectionProps> = ({ config, update }) => (
  <div className="space-y-6">
    <SectionBlock
      title="Anti-Tamper & MOD Protection"
      description="Control signature checks, debug/root/hooking protection, and Play Store enforcement. Private HMAC secrets (NEXT_INTEGRITY_SECRET) always stay on your server in Vercel env vars."
    >
      <FieldRow label="Expected Package Name">
        <TextInput mono disabled value={config.security.expectedPackageName} onChange={() => {}} />
      </FieldRow>
      <FieldRow
        label="Allowed Signing SHA-256"
        hint="64-character hex fingerprints from your Play Store Release Keystore."
      >
        <StringListEditor
          items={config.security.allowedCertSha256}
          onChange={(next) => update((d) => { d.security.allowedCertSha256 = next; })}
          placeholder="AB:CD:EF:... (64 hex chars)"
          transform={(raw) => raw.replace(/:/g, '').trim().toUpperCase()}
          addLabel="Add SHA-256"
          emptyText="No release certificate pinned yet. Pin once signed with your release keystore."
        />
      </FieldRow>
      <ToggleRow
        label="Enforce Signature Verification"
        description="Blocks modified/re-signed APKs when at least one SHA-256 fingerprint is added."
        checked={config.security.enforceSignatureCheck}
        onChange={(n) => update((d) => { d.security.enforceSignatureCheck = n; })}
      />
      <ToggleRow
        label="Block Debug Builds"
        checked={config.security.blockDebugBuilds}
        onChange={(n) => update((d) => { d.security.blockDebugBuilds = n; })}
      />
      <ToggleRow
        label="Block Frida & Hooking Tools"
        checked={config.security.blockFridaAndHooks}
        onChange={(n) => update((d) => { d.security.blockFridaAndHooks = n; })}
      />
      <ToggleRow
        label="Block Rooted Devices"
        checked={config.security.blockRootedDevices}
        onChange={(n) => update((d) => { d.security.blockRootedDevices = n; })}
      />
      <ToggleRow
        label="Require Play Store Installer"
        description="Keep off while testing sideloaded APKs."
        checked={config.security.enforcePlayStoreInstaller}
        onChange={(n) => update((d) => { d.security.enforcePlayStoreInstaller = n; })}
      />
    </SectionBlock>

    <SectionBlock
      title="Google Sign-In Controls"
      description="Tune native One-Tap Credential Manager and browser fallback across Android."
    >
      <ToggleRow
        label="Use Native One-Tap Account Sheet"
        checked={config.googleAuth.useNativeOneTap}
        onChange={(n) => update((d) => { d.googleAuth.useNativeOneTap = n; })}
      />
      <ToggleRow
        label="Use Browser Custom Tab Fallback"
        checked={config.googleAuth.useCustomTabFallback}
        onChange={(n) => update((d) => { d.googleAuth.useCustomTabFallback = n; })}
      />
      <FieldRow label="Google Web Client ID" hint="Public OAuth 2.0 Web Client ID (never paste client secret here).">
        <TextInput
          mono
          value={config.googleAuth.webClientId}
          placeholder="xxxxx.apps.googleusercontent.com"
          onChange={(v) => update((d) => { d.googleAuth.webClientId = v.trim(); })}
        />
      </FieldRow>
      <FieldRow label="Auth Bridge URL">
        <TextInput
          mono
          value={config.googleAuth.authBridgeUrl}
          onChange={(v) => update((d) => { d.googleAuth.authBridgeUrl = v.trim(); })}
        />
      </FieldRow>
    </SectionBlock>
  </div>
);

export const TeamSection: React.FC<{
  config: RemoteAppConfig;
  update: (mutator: (draft: RemoteAppConfig) => void) => void;
  admins: AdminMember[];
  isSuperAdmin: boolean;
  superAdminEmail: string;
  currentUid: string;
  onAddAdmin: (member: Omit<AdminMember, 'addedAt' | 'addedBy'>) => Promise<void>;
  onRemoveAdmin: (uid: string) => Promise<void>;
}> = ({ config, update, admins, isSuperAdmin, superAdminEmail, currentUid, onAddAdmin, onRemoveAdmin }) => {
  const [uid, setUid] = useState('');
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [role, setRole] = useState<AdminMember['role']>('editor');
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uid.trim() || !email.trim()) return;
    setBusy(true);
    try {
      await onAddAdmin({
        uid: uid.trim(),
        email: email.trim().toLowerCase(),
        displayName: displayName.trim() || undefined,
        role,
      });
      setUid('');
      setEmail('');
      setDisplayName('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <SectionBlock
        title="Public Status Notice"
        description="This control panel itself always requires verified admin sign-in to edit. Use this field if you want a public-facing status note exposed via /api/app-config."
      >
        <FieldRow label="Public Notice Text">
          <TextInput
            value={config.publicStatusNotice}
            placeholder="All Next web and Android services operating normally."
            onChange={(v) => update((d) => { d.publicStatusNotice = v; })}
          />
        </FieldRow>
      </SectionBlock>

      <SectionBlock
        title="Authorized Admins & Editors"
        description="Only verified accounts listed here (plus the primary super admin) can edit or publish live configuration."
      >
        <div className="flex items-center justify-between py-2.5 px-3 rounded-lg bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800">
          <div className="min-w-0">
            <div className="text-[13px] font-medium text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Shield className="w-4 h-4 text-blue-600 shrink-0" />
              <span className="truncate">{superAdminEmail}</span>
            </div>
            <div className="text-[12px] text-slate-500 mt-0.5">Primary Owner · Full access</div>
          </div>
          <span className="text-[12px] font-medium text-slate-600 dark:text-slate-300 shrink-0">
            Super Admin
          </span>
        </div>

        {admins.length > 0 ? (
          <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800 overflow-hidden">
            {admins.map((m) => (
              <div
                key={m.uid}
                className="flex items-center justify-between gap-4 px-3 py-2.5 bg-white dark:bg-[#111827]"
              >
                <div className="min-w-0">
                  <div className="text-[13px] font-medium text-slate-900 dark:text-slate-100 truncate">
                    {m.displayName || m.email}
                  </div>
                  <div className="text-[11px] font-mono text-slate-500 truncate">
                    {m.email} · {m.uid}
                  </div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <span className="text-[12px] text-slate-500 capitalize">{m.role.replace('_', ' ')}</span>
                  {isSuperAdmin && m.uid !== currentUid ? (
                    <button
                      type="button"
                      onClick={() => onRemoveAdmin(m.uid)}
                      className="p-1 text-slate-400 hover:text-red-600"
                      aria-label={`Remove ${m.email}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-[12px] text-slate-500">No additional team admins added yet.</p>
        )}

        {isSuperAdmin ? (
          <form onSubmit={handleSubmit} className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
            <h3 className="text-[13px] font-medium text-slate-800 dark:text-slate-200">
              Add Team Member
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <TextInput mono value={uid} placeholder="Firebase Auth UID" onChange={setUid} />
              <TextInput value={email} placeholder="Verified Google email" onChange={setEmail} />
              <TextInput value={displayName} placeholder="Display name (optional)" onChange={setDisplayName} />
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as AdminMember['role'])}
                className={inputClass}
              >
                <option value="editor">Editor</option>
                <option value="admin">Admin</option>
                <option value="super_admin">Super Admin</option>
              </select>
            </div>
            <button
              type="submit"
              disabled={busy || !uid.trim() || !email.trim()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-[13px] font-medium disabled:opacity-50"
            >
              <UserPlus className="w-4 h-4" />
              Grant Access
            </button>
          </form>
        ) : null}
      </SectionBlock>
    </div>
  );
};

export const HistoryJsonSection: React.FC<{
  config: RemoteAppConfig;
  history: ConfigHistoryItem[];
  onRollback: (snapshot: RemoteAppConfig, revision: number) => void;
  onImport: (parsed: Partial<RemoteAppConfig>) => void;
  onResetDefaults: () => void;
}> = ({ config, history, onRollback, onImport, onResetDefaults }) => {
  const [importError, setImportError] = useState('');

  const handleExport = () => {
    const blob = new Blob([JSON.stringify(config, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `next-app-config-rev${config.revision || 0}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportError('');
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || '{}'));
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          setImportError('Invalid JSON object.');
          return;
        }
        onImport(parsed);
      } catch {
        setImportError('Could not parse JSON file.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div className="space-y-6">
      <SectionBlock
        title="Revision History & Rollback"
        description="Every publish creates an immutable snapshot so you can restore an earlier configuration in one click."
      >
        {history.length === 0 ? (
          <p className="text-[13px] text-slate-500">
            No revision snapshots yet. Publish your first update to begin tracking history.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800 overflow-hidden">
            {history.map((item) => (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-white dark:bg-[#111827]"
              >
                <div className="min-w-0">
                  <div className="text-[13px] font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                    Revision {item.revision}
                    {item.note ? ` · ${item.note}` : ''}
                  </div>
                  <div className="text-[12px] text-slate-500 tabular-nums mt-0.5">
                    {new Date(item.createdAt).toLocaleString()} · {item.createdBy}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onRollback(item.snapshot, item.revision)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-[12px] font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Load snapshot
                </button>
              </div>
            ))}
          </div>
        )}
      </SectionBlock>

      <SectionBlock
        title="JSON Export, Import & Live Preview"
        description="Back up the full configuration, import a saved JSON snapshot, or reset your local draft to safe defaults."
        rightSlot={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExport}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-[12px] font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Download className="w-3.5 h-3.5" />
              Export JSON
            </button>
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-[12px] font-medium hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              Import JSON
              <input type="file" accept="application/json" onChange={handleImportFile} className="hidden" />
            </label>
            <button
              type="button"
              onClick={() => {
                if (window.confirm('Reset local draft to default safe settings? (Not published until you click Publish Live.)')) {
                  onResetDefaults();
                  void DEFAULT_CONFIG;
                }
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 text-[12px] font-medium hover:bg-red-50 dark:hover:bg-red-950/30"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset Draft
            </button>
          </div>
        }
      >
        {importError ? <p className="text-[12px] text-red-600">{importError}</p> : null}
        <pre className="p-4 rounded-lg bg-slate-950 text-slate-100 text-[12px] font-mono overflow-x-auto max-h-[480px] leading-relaxed">
          {JSON.stringify(config, null, 2)}
        </pre>
      </SectionBlock>
    </div>
  );
};
