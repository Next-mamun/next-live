import React, { useEffect, useMemo, useState, useCallback } from 'react';
import {
  Bell,
  BellOff,
  Check,
  Compass,
  MapPin,
  Moon,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Sun,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  calculateDailyPrayerSchedule,
  DEFAULT_ISLAMIC_SETTINGS,
  getDailyPrayerCompletion,
  ISLAMIC_CITIES,
  IslamicSettings,
  loadIslamicSettings,
  PRAYER_META,
  PrayerKey,
  saveDailyPrayerCompletion,
  saveIslamicSettings,
} from '@/lib/islamicPrayer';
import {
  isInsideAndroidApp,
  markAndroidPrayerCompleted,
  syncAndroidIslamicConfig,
  syncAndroidTasbihState,
  testAndroidAzanNotification,
} from '@/services/androidNativeBridge';

const IslamicCompanion: React.FC = () => {
  const [settings, setSettings] = useState<IslamicSettings>(() => loadIslamicSettings());
  const [now, setNow] = useState<Date>(() => new Date());
  const [dateKey, setDateKey] = useState<string>(() => calculateDailyPrayerSchedule(loadIslamicSettings()).dateKey);
  const [completion, setCompletion] = useState<Record<PrayerKey, boolean>>(() =>
    getDailyPrayerCompletion(calculateDailyPrayerSchedule(loadIslamicSettings()).dateKey)
  );
  const [locating, setLocating] = useState(false);

  const schedule = useMemo(() => calculateDailyPrayerSchedule(settings, now), [settings, dateKey]);

  // Keep clock fresh every second for live countdown & midnight rollovers
  useEffect(() => {
    const timer = window.setInterval(() => {
      const current = new Date();
      setNow(current);
      const y = current.getFullYear();
      const m = String(current.getMonth() + 1).padStart(2, '0');
      const d = String(current.getDate()).padStart(2, '0');
      const key = `${y}-${m}-${d}`;
      if (key !== dateKey) {
        setDateKey(key);
        setCompletion(getDailyPrayerCompletion(key));
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [dateKey]);

  // Listen for widget / native notification "Mark Prayed" actions syncing back into WebView
  useEffect(() => {
    const onNativePrayerUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail;
      if (detail?.dateKey === dateKey && detail?.completion) {
        saveDailyPrayerCompletion(dateKey, detail.completion);
        setCompletion({
          fajr: Boolean(detail.completion.fajr),
          dhuhr: Boolean(detail.completion.dhuhr),
          asr: Boolean(detail.completion.asr),
          maghrib: Boolean(detail.completion.maghrib),
          isha: Boolean(detail.completion.isha),
        });
      }
    };
    window.addEventListener('next_islamic_prayer_updated', onNativePrayerUpdated);
    return () => window.removeEventListener('next_islamic_prayer_updated', onNativePrayerUpdated);
  }, [dateKey]);

  const [widgetFeed, setWidgetFeed] = useState<{
    showHadith?: boolean;
    showAyah?: boolean;
    showTasbih?: boolean;
    announcement?: string;
    dailyAyah?: { ar?: string; bn?: string; surah?: string };
    dailyHadith?: { ar?: string; bn?: string; source?: string };
    tasbihOptions?: Array<{ label: string; ar?: string; target: number }>;
  } | null>(null);

  const [tasbihIdx, setTasbihIdx] = useState(0);
  const [tasbihCount, setTasbihCount] = useState<number>(() => {
    try {
      return Math.max(0, Number(localStorage.getItem('next_islamic_tasbih_count') || 0));
    } catch {
      return 0;
    }
  });

  const tasbihOptions = widgetFeed?.tasbihOptions?.length
    ? widgetFeed.tasbihOptions
    : [
        { label: 'SubhanAllah', ar: 'سُبْحَانَ اللّٰهِ', target: 33 },
        { label: 'Alhamdulillah', ar: 'الْحَمْدُ لِلّٰهِ', target: 33 },
        { label: 'Allahu Akbar', ar: 'اللّٰهُ أَكْبَرُ', target: 34 },
        { label: 'Astaghfirullah', ar: 'أَسْتَغْفِرُ اللّٰهَ', target: 100 },
      ];
  const activeTasbih = tasbihOptions[tasbihIdx % tasbihOptions.length] || tasbihOptions[0];

  useEffect(() => {
    let active = true;
    fetch('/api/app-config')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data?.islamicWidget) return;
        setWidgetFeed(data.islamicWidget);
      })
      .catch(() => {});

    const onNativeTasbih = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail;
      if (typeof detail?.count === 'number') {
        setTasbihCount(detail.count);
        try {
          localStorage.setItem('next_islamic_tasbih_count', String(detail.count));
        } catch {}
      }
    };
    window.addEventListener('next_islamic_tasbih_updated', onNativeTasbih);
    return () => {
      active = false;
      window.removeEventListener('next_islamic_tasbih_updated', onNativeTasbih);
    };
  }, []);

  const handleTasbihTap = () => {
    const next = tasbihCount + 1 > activeTasbih.target ? 1 : tasbihCount + 1;
    setTasbihCount(next);
    try {
      localStorage.setItem('next_islamic_tasbih_count', String(next));
    } catch {}
    if (isInsideAndroidApp()) {
      syncAndroidTasbihState(activeTasbih.label, next, activeTasbih.target);
    }
  };

  const handleTasbihReset = () => {
    setTasbihCount(0);
    try {
      localStorage.setItem('next_islamic_tasbih_count', '0');
    } catch {}
    if (isInsideAndroidApp()) {
      syncAndroidTasbihState(activeTasbih.label, 0, activeTasbih.target);
    }
  };

  const handleSwitchTasbih = (idx: number) => {
    setTasbihIdx(idx);
    setTasbihCount(0);
    const chosen = tasbihOptions[idx];
    try {
      localStorage.setItem('next_islamic_tasbih_count', '0');
    } catch {}
    if (isInsideAndroidApp() && chosen) {
      syncAndroidTasbihState(chosen.label, 0, chosen.target);
    }
  };

  // Sync schedule + completion state to Android native scheduler & Home Screen Widget
  useEffect(() => {
    if (!isInsideAndroidApp()) return;
    syncAndroidIslamicConfig({
      dateKey: schedule.dateKey,
      cityName: schedule.cityName,
      cityBnName: schedule.cityBnName,
      hijriDate: schedule.hijriDate,
      qiblaDegrees: schedule.qiblaDegrees,
      notificationsEnabled: settings.notificationsEnabled,
      notifyBeforeMinutes: settings.notifyBeforeMinutes,
      prayerToggles: settings.prayerToggles,
      prayers: schedule.prayers.map((p) => ({
        key: p.key,
        labelEn: p.labelEn,
        labelBn: p.labelBn,
        time24: p.time24,
        time12: p.time12,
        minutesFromMidnight: p.minutesFromMidnight,
        enabled: settings.prayerToggles[p.key],
        completed: Boolean(completion[p.key]),
      })),
    });
  }, [schedule, settings, completion]);

  // Browser-tab Azan reminder check when inside desktop/mobile web browser
  useEffect(() => {
    if (isInsideAndroidApp() || !settings.notificationsEnabled) return;
    const currentMin = now.getHours() * 60 + now.getMinutes();
    if (now.getSeconds() !== 0) return;

    for (const prayer of schedule.prayers) {
      if (!settings.prayerToggles[prayer.key]) continue;
      const triggerMin = (prayer.minutesFromMidnight - settings.notifyBeforeMinutes + 1440) % 1440;
      if (currentMin === triggerMin) {
        const prefix =
          settings.notifyBeforeMinutes > 0
            ? `In ${settings.notifyBeforeMinutes} min: `
            : 'Now: ';
        const body = `${prefix}${prayer.labelEn} prayer time • ${prayer.time12}`;
        toast.info(`Azan Time — ${prayer.labelEn}`, { description: body });
        if ('Notification' in window && Notification.permission === 'granted') {
          try {
            new Notification(`Azan Time: ${prayer.labelEn}`, {
              body,
              icon: '/favicon.ico',
            });
          } catch {}
        }
      }
    }
  }, [now, schedule, settings]);

  const updateSettings = useCallback((patch: Partial<IslamicSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      saveIslamicSettings(next);
      return next;
    });
  }, []);

  const togglePrayerDone = useCallback(
    (key: PrayerKey) => {
      setCompletion((prev) => {
        const nextVal = !prev[key];
        const next = { ...prev, [key]: nextVal };
        saveDailyPrayerCompletion(dateKey, next);
        if (isInsideAndroidApp()) {
          markAndroidPrayerCompleted(key, nextVal, dateKey);
        }
        const meta = PRAYER_META.find((p) => p.key === key);
        if (nextVal) {
          toast.success(`${meta?.labelEn || key} prayer marked as completed`);
        }
        return next;
      });
    },
    [dateKey]
  );

  const togglePrayerBell = useCallback((key: PrayerKey) => {
    setSettings((prev) => {
      const next: IslamicSettings = {
        ...prev,
        prayerToggles: {
          ...prev.prayerToggles,
          [key]: !prev.prayerToggles[key],
        },
      };
      saveIslamicSettings(next);
      return next;
    });
  }, []);

  const handleUseGpsLocation = useCallback(() => {
    if (!('geolocation' in navigator)) {
      toast.error('GPS location is not supported on this device');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        updateSettings({
          cityId: 'gps',
          customLat: pos.coords.latitude,
          customLng: pos.coords.longitude,
          customName: 'GPS Location',
        });
        toast.success('Prayer schedule updated using GPS');
      },
      () => {
        setLocating(false);
        toast.error('GPS permission denied — please select a city');
      },
      { timeout: 8000, maximumAge: 600_000 }
    );
  }, [updateSettings]);

  const handleToggleMasterNotifications = useCallback(async () => {
    const targetState = !settings.notificationsEnabled;
    if (targetState && !isInsideAndroidApp() && 'Notification' in window && Notification.permission === 'default') {
      try {
        await Notification.requestPermission();
      } catch {}
    }
    updateSettings({ notificationsEnabled: targetState });
    toast.success(targetState ? 'Azan notifications enabled' : 'Azan notifications disabled');
  }, [settings.notificationsEnabled, updateSettings]);

  const handleTestAzanNotification = useCallback(async () => {
    if (isInsideAndroidApp()) {
      const ok = testAndroidAzanNotification();
      if (ok) {
        toast.success('Test Azan notification sent');
        return;
      }
    }
    if ('Notification' in window) {
      if (Notification.permission === 'default') {
        await Notification.requestPermission().catch(() => {});
      }
      if (Notification.permission === 'granted') {
        new Notification('Azan Time — Next Islamic', {
          body: 'Hayya alas-salah — It is time for prayer.',
          icon: '/favicon.ico',
        });
        toast.success('Test notification sent');
        return;
      }
    }
    toast.info('Azan reminder is active');
  }, []);

  // Compute Next Prayer countdown cleanly
  const nowSecondsTotal = now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();
  const nextPrayerInfo = useMemo(() => {
    for (const p of schedule.prayers) {
      const pSec = p.minutesFromMidnight * 60;
      if (pSec > nowSecondsTotal) {
        return { prayer: p, diffSec: pSec - nowSecondsTotal };
      }
    }
    const fajr = schedule.prayers[0];
    return {
      prayer: fajr,
      diffSec: 86400 - nowSecondsTotal + fajr.minutesFromMidnight * 60,
    };
  }, [schedule, nowSecondsTotal]);

  const countdownStr = useMemo(() => {
    const s = Math.max(0, nextPrayerInfo.diffSec);
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  }, [nextPrayerInfo.diffSec]);

  const completedCount = PRAYER_META.filter((m) => completion[m.key]).length;
  const insideApk = isInsideAndroidApp();

  return (
    <div className="min-h-full bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-slate-100 px-3.5 py-4 sm:p-6 pb-20">
      <div className="max-w-2xl mx-auto space-y-4">
        {/* Hero Card: Next Prayer Countdown + Hijri Date + Qibla */}
        <section className="rounded-3xl bg-gradient-to-br from-emerald-950 via-emerald-900 to-teal-900 text-white p-5 sm:p-6 shadow-md border border-emerald-700/40">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-emerald-300/90 flex items-center gap-1.5">
                <Moon size={13} />
                <span>Next Prayer • {schedule.hijriDate}</span>
              </p>
              <div className="mt-2 flex items-baseline gap-2.5">
                <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
                  {nextPrayerInfo.prayer.labelEn}
                </h2>
                <span className="text-sm font-semibold text-emerald-200">
                  {nextPrayerInfo.prayer.time12}
                </span>
              </div>
            </div>

            <div className="text-right shrink-0">
              <div
                className="text-2xl sm:text-3xl font-black tracking-tight text-amber-300"
                style={{ fontVariantNumeric: 'tabular-nums' }}
              >
                {countdownStr}
              </div>
              <p className="text-[11px] text-emerald-200/80 mt-0.5">Remaining</p>
            </div>
          </div>

          <div className="mt-5 pt-4 border-t border-white/15 flex flex-wrap items-center justify-between gap-3 text-xs text-emerald-100/90">
            <div className="flex items-center gap-1.5">
              <MapPin size={14} className="text-emerald-300" />
              <span className="font-semibold">
                {schedule.cityName}
              </span>
            </div>
            <div className="flex items-center gap-4">
              <span className="flex items-center gap-1" style={{ fontVariantNumeric: 'tabular-nums' }}>
                <Sun size={14} className="text-amber-300" />
                Sunrise {schedule.sunrise12}
              </span>
              <span className="flex items-center gap-1" style={{ fontVariantNumeric: 'tabular-nums' }}>
                <Compass size={14} className="text-emerald-300" />
                Qibla {schedule.qiblaDegrees}°
              </span>
            </div>
          </div>
        </section>

        {/* Daily Progress Summary + Zero-Ad Assurance */}
        <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 p-4 flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-bold text-slate-900 dark:text-white">
              Today&apos;s Prayer Tracker ({completedCount}/5 Done)
            </p>
            <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
              Tap &ldquo;Prayed&rdquo; after completing each prayer.
            </p>
          </div>
          <div className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400 text-xs font-bold shrink-0">
            <ShieldCheck size={16} />
            <span>100% Ad-Free</span>
          </div>
        </section>

        {/* Progress Bar */}
        <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-zinc-800 overflow-hidden">
          <div
            className="h-full bg-emerald-600 transition-all duration-300 rounded-full"
            style={{ width: `${(completedCount / 5) * 100}%` }}
          />
        </div>

        {/* 5 Daily Prayers + Azan & Tracker Controls */}
        <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 divide-y divide-slate-100 dark:divide-zinc-800 overflow-hidden">
          {schedule.prayers.map((prayer) => {
            const isNext = nextPrayerInfo.prayer.key === prayer.key;
            const isDone = Boolean(completion[prayer.key]);
            const isBellOn = settings.notificationsEnabled && settings.prayerToggles[prayer.key];

            return (
              <div
                key={prayer.key}
                className={`p-3.5 sm:px-5 flex items-center justify-between gap-3 transition-colors ${
                  isNext ? 'bg-emerald-50/70 dark:bg-emerald-950/25' : ''
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-base font-extrabold text-slate-900 dark:text-white">
                      {prayer.labelEn}
                    </span>
                    {isNext && (
                      <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                        • Next
                      </span>
                    )}
                  </div>
                  <p
                    className="text-sm font-bold text-emerald-700 dark:text-emerald-400 mt-0.5"
                    style={{ fontVariantNumeric: 'tabular-nums' }}
                  >
                    {prayer.time12}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => togglePrayerBell(prayer.key)}
                    className={`min-w-[44px] min-h-[44px] px-3 rounded-xl border flex items-center justify-center transition-colors cursor-pointer ${
                      isBellOn
                        ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700/60 text-amber-700 dark:text-amber-300'
                        : 'bg-slate-100 dark:bg-zinc-800 border-slate-200 dark:border-zinc-700 text-slate-400'
                    }`}
                    title={isBellOn ? 'Azan alert on' : 'Azan alert off'}
                    aria-label={`Toggle Azan notification for ${prayer.labelEn}`}
                  >
                    {isBellOn ? <Bell size={18} /> : <BellOff size={18} />}
                  </button>

                  <button
                    type="button"
                    onClick={() => togglePrayerDone(prayer.key)}
                    className={`min-h-[44px] px-4 rounded-xl font-bold text-xs sm:text-sm flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer ${
                      isDone
                        ? 'bg-emerald-600 text-white shadow-sm'
                        : 'bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-200 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 border border-slate-200 dark:border-zinc-700'
                    }`}
                  >
                    <Check size={16} strokeWidth={2.5} />
                    <span>{isDone ? 'Prayed' : 'Mark Done'}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </section>

        {/* Location, Mazhab & Azan Settings */}
        <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 p-4 sm:p-5 space-y-4">
          <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <Sparkles size={16} className="text-emerald-600" />
            <span>Azan Notification &amp; Location Settings</span>
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-500 dark:text-zinc-400 mb-1.5">
                Select City
              </label>
              <select
                value={settings.cityId}
                onChange={(e) =>
                  updateSettings({
                    cityId: e.target.value,
                    customLat: undefined,
                    customLng: undefined,
                  })
                }
                className="w-full min-h-[44px] px-3 rounded-xl bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 text-sm font-semibold outline-none focus:border-emerald-600"
              >
                {settings.cityId === 'gps' && (
                  <option value="gps">GPS Location ({schedule.cityName})</option>
                )}
                {ISLAMIC_CITIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} — {c.country}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-500 dark:text-zinc-400 mb-1.5">
                Asr Juristic Method
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => updateSettings({ asrJuristic: 'hanafi' })}
                  className={`min-h-[44px] rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                    settings.asrJuristic === 'hanafi'
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-slate-50 dark:bg-zinc-800 border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-200'
                  }`}
                >
                  Hanafi
                </button>
                <button
                  type="button"
                  onClick={() => updateSettings({ asrJuristic: 'standard' })}
                  className={`min-h-[44px] rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                    settings.asrJuristic === 'standard'
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-slate-50 dark:bg-zinc-800 border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-200'
                  }`}
                >
                  Shafi&apos;i / Standard
                </button>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-500 dark:text-zinc-400 mb-1.5">
                Reminder Timing
              </label>
              <select
                value={settings.notifyBeforeMinutes}
                onChange={(e) =>
                  updateSettings({
                    notifyBeforeMinutes: Number(e.target.value) as IslamicSettings['notifyBeforeMinutes'],
                  })
                }
                className="w-full min-h-[44px] px-3 rounded-xl bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 text-sm font-semibold outline-none focus:border-emerald-600"
              >
                <option value={0}>At Azan time</option>
                <option value={5}>5 minutes before</option>
                <option value={10}>10 minutes before</option>
                <option value={15}>15 minutes before</option>
              </select>
            </div>

            <div className="flex items-end">
              <button
                type="button"
                onClick={handleUseGpsLocation}
                disabled={locating}
                className="w-full min-h-[44px] px-4 rounded-xl bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 border border-slate-200 dark:border-zinc-700 text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <RefreshCw size={15} className={locating ? 'animate-spin' : ''} />
                <span>{locating ? 'Finding location...' : 'Use Current GPS Location'}</span>
              </button>
            </div>
          </div>

          <div className="pt-2 flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={handleToggleMasterNotifications}
              className={`flex-1 min-w-[180px] min-h-[44px] px-4 rounded-xl font-bold text-xs sm:text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                settings.notificationsEnabled
                  ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                  : 'bg-slate-200 dark:bg-zinc-800 text-slate-700 dark:text-zinc-200'
              }`}
            >
              {settings.notificationsEnabled ? <Bell size={16} /> : <BellOff size={16} />}
              <span>
                {settings.notificationsEnabled ? 'Azan Notifications On' : 'Azan Notifications Off'}
              </span>
            </button>

            <button
              type="button"
              onClick={handleTestAzanNotification}
              className="min-h-[44px] px-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 border border-amber-200 dark:border-amber-800/60 font-bold text-xs sm:text-sm hover:bg-amber-100 dark:hover:bg-amber-950/60 transition-colors cursor-pointer"
            >
              Test Azan Alert
            </button>

            <button
              type="button"
              onClick={() => {
                updateSettings(DEFAULT_ISLAMIC_SETTINGS);
                toast.success('Default Islamic settings restored');
              }}
              className="min-h-[44px] px-3 rounded-xl text-xs font-semibold text-slate-500 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer"
            >
              Reset
            </button>
          </div>
        </section>

        {/* Website-Controlled Daily Ayah / Hadith / Announcement */}
        {(widgetFeed?.announcement || widgetFeed?.showAyah !== false || widgetFeed?.showHadith !== false) && (
          <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-emerald-200/70 dark:border-emerald-900/40 p-4 space-y-3">
            {widgetFeed?.announcement && (
              <div className="rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 px-3 py-2 text-xs font-semibold text-amber-900 dark:text-amber-200">
                {widgetFeed.announcement}
              </div>
            )}
            {widgetFeed?.showAyah !== false && (
              <div className="space-y-1">
                <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400">Daily Quran Verse</div>
                <p className="text-base font-semibold text-right text-slate-900 dark:text-white leading-relaxed" dir="rtl">
                  {widgetFeed?.dailyAyah?.ar || 'فَإِنَّ مَعَ الْعُسْرِ يُسْرًا'}
                </p>
                <p className="text-xs sm:text-sm text-slate-700 dark:text-zinc-200">
                  {widgetFeed?.dailyAyah?.bn || 'Verily, with hardship comes ease.'}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                  {widgetFeed?.dailyAyah?.surah || 'Surah Ash-Sharh (94:6)'}
                </p>
              </div>
            )}
            {widgetFeed?.showHadith !== false && (
              <div className="pt-2.5 border-t border-slate-100 dark:border-zinc-800 space-y-1">
                <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400">Daily Hadith</div>
                <p className="text-xs sm:text-sm text-slate-700 dark:text-zinc-200">
                  {widgetFeed?.dailyHadith?.bn ||
                    'The best among you are those who learn the Quran and teach it.'}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                  {widgetFeed?.dailyHadith?.source || 'Sahih al-Bukhari 5027'}
                </p>
              </div>
            )}
          </section>
        )}

        {/* Interactive Tasbih Counter (synced with Android Home Screen Widget) */}
        {widgetFeed?.showTasbih !== false && (
          <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">Digital Tasbih</h3>
                <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                  Synced in real time with your home screen widget
                </p>
              </div>
              <button
                type="button"
                onClick={handleTasbihReset}
                className="min-h-[36px] px-3 rounded-lg bg-slate-100 dark:bg-zinc-800 text-xs font-semibold text-slate-700 dark:text-zinc-200 cursor-pointer"
              >
                Reset
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {tasbihOptions.map((opt, idx) => (
                <button
                  key={opt.label}
                  type="button"
                  onClick={() => handleSwitchTasbih(idx)}
                  className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                    idx === tasbihIdx % tasbihOptions.length
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300'
                  }`}
                >
                  {opt.label} ({opt.target})
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={handleTasbihTap}
              className="w-full min-h-[72px] rounded-2xl bg-emerald-600 hover:bg-emerald-700 active:scale-[0.99] text-white flex flex-col items-center justify-center transition-all cursor-pointer select-none"
            >
              <span className="text-xs opacity-90">{activeTasbih.ar || activeTasbih.label}</span>
              <span className="text-2xl font-extrabold tabular-nums">
                {tasbihCount} / {activeTasbih.target}
              </span>
            </button>
          </section>
        )}

        {/* Home Screen Islamic Widget Guide */}
        <section className="rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200/80 dark:border-emerald-900/50 p-4 flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
            <Smartphone size={20} />
          </div>
          <div className="text-xs space-y-1">
            <p className="font-bold text-emerald-950 dark:text-emerald-200">
              {insideApk ? 'Home Screen Islamic Widget Active' : 'Android Home Screen Islamic Widget'}
            </p>
            <p className="text-emerald-800/85 dark:text-emerald-300/90 leading-relaxed">
              Long-press your phone&apos;s home screen and add <strong>Widgets → Next Prayer &amp; Azan</strong> to track upcoming prayer times, daily ayah/hadith, live tasbih (+1), and mark prayers done right from your home screen.
            </p>
          </div>
        </section>
      </div>
    </div>
  );
};

export default IslamicCompanion;
