export type PrayerKey = 'fajr' | 'dhuhr' | 'asr' | 'maghrib' | 'isha';

export interface PrayerCity {
  id: string;
  name: string;
  bnName: string;
  country: string;
  lat: number;
  lng: number;
  timezoneOffsetHours?: number; // If omitted, uses device local offset
}

export interface IslamicSettings {
  cityId: string;
  customLat?: number;
  customLng?: number;
  customName?: string;
  asrJuristic: 'hanafi' | 'standard';
  notificationsEnabled: boolean;
  notifyBeforeMinutes: 0 | 5 | 10 | 15;
  prayerToggles: Record<PrayerKey, boolean>;
}

export interface ComputedPrayerTime {
  key: PrayerKey;
  labelEn: string;
  labelBn: string;
  minutesFromMidnight: number;
  time24: string;
  time12: string;
}

export interface DailyPrayerSchedule {
  dateKey: string;
  cityName: string;
  cityBnName: string;
  hijriDate: string;
  qiblaDegrees: number;
  sunriseMinutes: number;
  sunrise12: string;
  prayers: ComputedPrayerTime[];
}

export const PRAYER_META: Array<{ key: PrayerKey; labelEn: string; labelBn: string }> = [
  { key: 'fajr', labelEn: 'Fajr', labelBn: 'Fajr' },
  { key: 'dhuhr', labelEn: 'Dhuhr', labelBn: 'Dhuhr' },
  { key: 'asr', labelEn: 'Asr', labelBn: 'Asr' },
  { key: 'maghrib', labelEn: 'Maghrib', labelBn: 'Maghrib' },
  { key: 'isha', labelEn: 'Isha', labelBn: 'Isha' },
];

export const ISLAMIC_CITIES: PrayerCity[] = [
  { id: 'dhaka', name: 'Dhaka', bnName: 'Dhaka', country: 'Bangladesh', lat: 23.8103, lng: 90.4125, timezoneOffsetHours: 6 },
  { id: 'sylhet', name: 'Sylhet', bnName: 'Sylhet', country: 'Bangladesh', lat: 24.8949, lng: 91.8687, timezoneOffsetHours: 6 },
  { id: 'chattogram', name: 'Chattogram', bnName: 'Chattogram', country: 'Bangladesh', lat: 22.3569, lng: 91.7832, timezoneOffsetHours: 6 },
  { id: 'rajshahi', name: 'Rajshahi', bnName: 'Rajshahi', country: 'Bangladesh', lat: 24.3745, lng: 88.6042, timezoneOffsetHours: 6 },
  { id: 'khulna', name: 'Khulna', bnName: 'Khulna', country: 'Bangladesh', lat: 22.8456, lng: 89.5403, timezoneOffsetHours: 6 },
  { id: 'barishal', name: 'Barishal', bnName: 'Barishal', country: 'Bangladesh', lat: 22.701, lng: 90.3535, timezoneOffsetHours: 6 },
  { id: 'rangpur', name: 'Rangpur', bnName: 'Rangpur', country: 'Bangladesh', lat: 25.7439, lng: 89.2752, timezoneOffsetHours: 6 },
  { id: 'mymensingh', name: 'Mymensingh', bnName: 'Mymensingh', country: 'Bangladesh', lat: 24.7471, lng: 90.4203, timezoneOffsetHours: 6 },
  { id: 'makkah', name: 'Makkah', bnName: 'Makkah', country: 'Saudi Arabia', lat: 21.3891, lng: 39.8579, timezoneOffsetHours: 3 },
  { id: 'madinah', name: 'Madinah', bnName: 'Madinah', country: 'Saudi Arabia', lat: 24.5247, lng: 39.5692, timezoneOffsetHours: 3 },
  { id: 'dubai', name: 'Dubai', bnName: 'Dubai', country: 'UAE', lat: 25.2048, lng: 55.2708, timezoneOffsetHours: 4 },
  { id: 'kualalumpur', name: 'Kuala Lumpur', bnName: 'Kuala Lumpur', country: 'Malaysia', lat: 3.139, lng: 101.6869, timezoneOffsetHours: 8 },
  { id: 'london', name: 'London', bnName: 'London', country: 'UK', lat: 51.5072, lng: -0.1276, timezoneOffsetHours: 0 },
  { id: 'newyork', name: 'New York', bnName: 'New York', country: 'USA', lat: 40.7128, lng: -74.006, timezoneOffsetHours: -5 },
];

const SETTINGS_STORAGE_KEY = 'next_islamic_settings_v1';
const LOGS_STORAGE_KEY = 'next_islamic_prayer_logs_v1';

export const DEFAULT_ISLAMIC_SETTINGS: IslamicSettings = {
  cityId: 'dhaka',
  asrJuristic: 'hanafi',
  notificationsEnabled: true,
  notifyBeforeMinutes: 0,
  prayerToggles: {
    fajr: true,
    dhuhr: true,
    asr: true,
    maghrib: true,
    isha: true,
  },
};

export function getLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function loadIslamicSettings(): IslamicSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_ISLAMIC_SETTINGS;
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_ISLAMIC_SETTINGS,
      ...parsed,
      prayerToggles: {
        ...DEFAULT_ISLAMIC_SETTINGS.prayerToggles,
        ...(parsed?.prayerToggles || {}),
      },
    };
  } catch {
    return DEFAULT_ISLAMIC_SETTINGS;
  }
}

export function saveIslamicSettings(settings: IslamicSettings): void {
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {}
}

export function loadPrayerLogs(): Record<string, Record<PrayerKey, boolean>> {
  try {
    const raw = localStorage.getItem(LOGS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function getDailyPrayerCompletion(dateKey: string = getLocalDateKey()): Record<PrayerKey, boolean> {
  const logs = loadPrayerLogs();
  const row = logs[dateKey] || ({} as Record<PrayerKey, boolean>);
  return {
    fajr: Boolean(row.fajr),
    dhuhr: Boolean(row.dhuhr),
    asr: Boolean(row.asr),
    maghrib: Boolean(row.maghrib),
    isha: Boolean(row.isha),
  };
}

export function saveDailyPrayerCompletion(
  dateKey: string,
  completion: Record<PrayerKey, boolean>
): void {
  try {
    const logs = loadPrayerLogs();
    logs[dateKey] = completion;
    // Retain recent 45 days so localStorage stays compact
    const keys = Object.keys(logs).sort().slice(-45);
    const trimmed: Record<string, Record<PrayerKey, boolean>> = {};
    for (const k of keys) trimmed[k] = logs[k];
    localStorage.setItem(LOGS_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {}
}

const dtr = (deg: number) => (deg * Math.PI) / 180;
const rtd = (rad: number) => (rad * 180) / Math.PI;

function fixAngle(a: number): number {
  let res = a - 360 * Math.floor(a / 360);
  if (res < 0) res += 360;
  return res;
}

function fixHour(h: number): number {
  let res = h - 24 * Math.floor(h / 24);
  if (res < 0) res += 24;
  return res;
}

function julianDate(year: number, month: number, day: number): number {
  let y = year;
  let m = month;
  if (m <= 2) {
    y -= 1;
    m += 12;
  }
  const A = Math.floor(y / 100);
  const B = 2 - A + Math.floor(A / 4);
  return Math.floor(365.25 * (y + 4716)) + Math.floor(30.6001 * (m + 1)) + day + B - 1524.5;
}

function sunPosition(jd: number): { decl: number; eqTime: number } {
  const D = jd - 2451545.0;
  const g = fixAngle(357.529 + 0.98560028 * D);
  const q = fixAngle(280.459 + 0.98564736 * D);
  const L = fixAngle(q + 1.915 * Math.sin(dtr(g)) + 0.02 * Math.sin(dtr(2 * g)));
  const e = 23.439 - 0.00000036 * D;
  const RA = rtd(Math.atan2(Math.cos(dtr(e)) * Math.sin(dtr(L)), Math.cos(dtr(L)))) / 15;
  const eqTime = q / 15 - fixHour(RA);
  const decl = rtd(Math.asin(Math.sin(dtr(e)) * Math.sin(dtr(L))));
  return { decl, eqTime };
}

function sunAngleTime(
  jd: number,
  lat: number,
  angle: number,
  t: number,
  direction: 'ccw' | 'cw'
): number {
  const { decl } = sunPosition(jd + t);
  const noon = midDay(jd, t);
  const num = -Math.sin(dtr(angle)) - Math.sin(dtr(decl)) * Math.sin(dtr(lat));
  const den = Math.cos(dtr(decl)) * Math.cos(dtr(lat));
  const clamped = Math.max(-1, Math.min(1, num / (den || 1e-9)));
  const V = (1 / 15) * rtd(Math.acos(clamped));
  return noon + (direction === 'ccw' ? -V : V);
}

function midDay(jd: number, t: number): number {
  const { eqTime } = sunPosition(jd + t);
  return fixHour(12 - eqTime);
}

function asrTime(jd: number, lat: number, factor: number, t: number): number {
  const { decl } = sunPosition(jd + t);
  const angle = -rtd(Math.atan(1 / (factor + Math.tan(Math.abs(dtr(lat - decl))))));
  return sunAngleTime(jd, lat, angle, t, 'cw');
}

function formatClock(minutesTotal: number): { time24: string; time12: string } {
  const norm = ((Math.round(minutesTotal) % 1440) + 1440) % 1440;
  const h = Math.floor(norm / 60);
  const m = norm % 60;
  const time24 = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  const period = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  const time12 = `${h12}:${String(m).padStart(2, '0')} ${period}`;
  return { time24, time12 };
}

export function computeQiblaDirection(lat: number, lng: number): number {
  const kaabaLat = dtr(21.4225);
  const kaabaLng = dtr(39.8262);
  const userLat = dtr(lat);
  const userLng = dtr(lng);
  const y = Math.sin(kaabaLng - userLng);
  const x =
    Math.cos(userLat) * Math.tan(kaabaLat) -
    Math.sin(userLat) * Math.cos(kaabaLng - userLng);
  return Math.round(fixAngle(rtd(Math.atan2(y, x))));
}

export function formatHijriDate(date: Date = new Date()): string {
  try {
    return new Intl.DateTimeFormat('en-TN-u-ca-islamic-umalqura', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(date);
  } catch {
    return date.toLocaleDateString();
  }
}

export function calculateDailyPrayerSchedule(
  settings: IslamicSettings,
  date: Date = new Date()
): DailyPrayerSchedule {
  const matchedCity =
    ISLAMIC_CITIES.find((c) => c.id === settings.cityId) || ISLAMIC_CITIES[0];

  const hasCustom =
    settings.cityId === 'gps' &&
    typeof settings.customLat === 'number' &&
    typeof settings.customLng === 'number';

  const lat = hasCustom ? settings.customLat! : matchedCity.lat;
  const lng = hasCustom ? settings.customLng! : matchedCity.lng;
  const tzOffset =
    hasCustom || matchedCity.timezoneOffsetHours === undefined
      ? -date.getTimezoneOffset() / 60
      : matchedCity.timezoneOffsetHours;

  const year = date.getFullYear();
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const jd = julianDate(year, month, day) - lng / (15 * 24);

  // Two-pass iterative calculation (Karachi 18° Fajr & Isha — standard in Bangladesh & South Asia)
  let fajrH = sunAngleTime(jd, lat, 18, 5 / 24, 'ccw');
  let sunriseH = sunAngleTime(jd, lat, 0.833, 6 / 24, 'ccw');
  let dhuhrH = midDay(jd, 12 / 24);
  const asrFactor = settings.asrJuristic === 'standard' ? 1 : 2;
  let asrH = asrTime(jd, lat, asrFactor, 15 / 24);
  let maghribH = sunAngleTime(jd, lat, 0.833, 18 / 24, 'cw');
  let ishaH = sunAngleTime(jd, lat, 18, 19.5 / 24, 'cw');

  // Second refinement pass using first-pass fractions
  fajrH = sunAngleTime(jd, lat, 18, fajrH / 24, 'ccw');
  sunriseH = sunAngleTime(jd, lat, 0.833, sunriseH / 24, 'ccw');
  dhuhrH = midDay(jd, dhuhrH / 24);
  asrH = asrTime(jd, lat, asrFactor, asrH / 24);
  maghribH = sunAngleTime(jd, lat, 0.833, maghribH / 24, 'cw');
  ishaH = sunAngleTime(jd, lat, 18, ishaH / 24, 'cw');

  const shift = tzOffset - lng / 15;
  const toMin = (h: number) => Math.round(fixHour(h + shift) * 60);

  const sunriseMin = toMin(sunriseH);
  const rawMinutes: Record<PrayerKey, number> = {
    fajr: toMin(fajrH),
    dhuhr: toMin(dhuhrH) + 2, // slight post-zenith safety margin
    asr: toMin(asrH),
    maghrib: toMin(maghribH) + 2,
    isha: toMin(ishaH),
  };

  const prayers: ComputedPrayerTime[] = PRAYER_META.map((meta) => {
    const mins = rawMinutes[meta.key];
    const fmt = formatClock(mins);
    return {
      key: meta.key,
      labelEn: meta.labelEn,
      labelBn: meta.labelBn,
      minutesFromMidnight: mins,
      time24: fmt.time24,
      time12: fmt.time12,
    };
  });

  return {
    dateKey: getLocalDateKey(date),
    cityName: hasCustom ? settings.customName || 'Current GPS Location' : matchedCity.name,
    cityBnName: hasCustom ? settings.customName || 'Current GPS Location' : matchedCity.bnName,
    hijriDate: formatHijriDate(date),
    qiblaDegrees: computeQiblaDirection(lat, lng),
    sunriseMinutes: sunriseMin,
    sunrise12: formatClock(sunriseMin).time12,
    prayers,
  };
}
