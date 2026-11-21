import React, { useMemo, useState } from 'react';
import {
  Check,
  Compass,
  Copy,
  Crosshair,
  Globe2,
  MapPin,
  Navigation,
  Play,
  Plus,
  Power,
  Radar,
  Route,
  Terminal,
  Trash2,
} from 'lucide-react';
import { pickLang } from '../i18n/translations';
import {
  AppLanguage,
  FakeGpsConfig,
  ProjectWorkspace,
  SavedGpsLocation,
} from '../types/flowguard';
import {
  isChromeExtensionContext,
  probeActiveTabGeolocation,
} from '../utils/extensionBridge';

interface FakeGpsViewProps {
  project: ProjectWorkspace;
  lang: AppLanguage;
  config: FakeGpsConfig;
  onUpdateConfig: (next: FakeGpsConfig) => void;
  onUpdateProject: (next: ProjectWorkspace) => void;
  onNotify?: (message: string) => void;
}

interface PresetLocation {
  label: string;
  tag: string;
  lat: number;
  lng: number;
  accuracy: number;
  altitude: number;
}

const SQA_PRESETS: PresetLocation[] = [
  { label: 'Dhaka — Motijheel', tag: 'BD', lat: 23.733, lng: 90.4172, accuracy: 12, altitude: 14 },
  { label: 'Dhaka — Uttara', tag: 'BD', lat: 23.8759, lng: 90.3795, accuracy: 15, altitude: 12 },
  { label: 'Chattogram — Agrabad', tag: 'BD', lat: 22.3237, lng: 91.8114, accuracy: 18, altitude: 9 },
  { label: 'Sylhet — Zindabazar', tag: 'BD', lat: 24.8949, lng: 91.8687, accuracy: 15, altitude: 24 },
  { label: 'London — Canary Wharf', tag: 'UK', lat: 51.5054, lng: -0.0235, accuracy: 10, altitude: 8 },
  { label: 'New York — Midtown', tag: 'US', lat: 40.7549, lng: -73.984, accuracy: 10, altitude: 18 },
  { label: 'Tokyo — Shibuya', tag: 'JP', lat: 35.6595, lng: 139.7004, accuracy: 12, altitude: 32 },
  { label: 'Null Island (Edge Case)', tag: '0,0', lat: 0, lng: 0, accuracy: 50, altitude: 0 },
];

// Simplified offline continent polygon silhouettes (Equirectangular 0..360 x 0..180)
const WORLD_SILHOUETTES = [
  // North America
  'M 32,26 L 88,20 L 116,38 L 96,62 L 82,78 L 76,66 L 56,56 L 40,42 Z',
  // South America
  'M 96,86 L 122,94 L 136,112 L 120,144 L 106,156 L 98,128 L 92,102 Z',
  // Europe
  'M 166,24 L 208,22 L 214,42 L 194,50 L 172,48 L 164,38 Z',
  // Africa
  'M 168,56 L 208,56 L 226,78 L 214,116 L 198,136 L 184,118 L 174,88 L 160,74 Z',
  // Asia
  'M 212,24 L 308,26 L 326,48 L 304,76 L 274,88 L 246,84 L 222,70 L 212,48 Z',
  // Australia
  'M 288,116 L 326,114 L 332,140 L 300,144 L 284,132 Z',
];

function clampLat(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.max(-90, Math.min(90, Number(val.toFixed(6))));
}

function clampLng(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.max(-180, Math.min(180, Number(val.toFixed(6))));
}

function parseCoordinateInput(raw: string): { lat: number; lng: number } | null {
  const txt = raw.trim();
  if (!txt) return null;

  // Match Google Maps @lat,lng
  const atMatch = txt.match(/@(-?\d{1,3}(?:\.\d+)?),\s*(-?\d{1,3}(?:\.\d+)?)/);
  if (atMatch) {
    const lat = Number(atMatch[1]);
    const lng = Number(atMatch[2]);
    if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) return { lat, lng };
  }

  // Match ?q=lat,lng or !3dlat!4dlng
  const dMatch = txt.match(/!3d(-?\d{1,3}(?:\.\d+)?)!4d(-?\d{1,3}(?:\.\d+)?)/);
  if (dMatch) {
    const lat = Number(dMatch[1]);
    const lng = Number(dMatch[2]);
    if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) return { lat, lng };
  }

  // Generic "lat, lng" or "lat lng"
  const pairMatch = txt.match(/(-?\d{1,3}(?:\.\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)/);
  if (pairMatch) {
    const lat = Number(pairMatch[1]);
    const lng = Number(pairMatch[2]);
    if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) return { lat, lng };
  }

  return null;
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export const FakeGpsView: React.FC<FakeGpsViewProps> = ({
  project,
  lang,
  config,
  onUpdateConfig,
  onUpdateProject,
  onNotify,
}) => {
  const [pasteText, setPasteText] = useState('');
  const [profileName, setProfileName] = useState('');
  const [profileNote, setProfileNote] = useState('');
  const [pickTarget, setPickTarget] = useState<'start' | 'end'>('start');
  const [codegenLang, setCodegenLang] = useState<'playwright_ts' | 'playwright_py'>(
    'playwright_ts'
  );
  const [copiedCode, setCopiedCode] = useState(false);
  const [probing, setProbing] = useState(false);
  const [probeResult, setProbeResult] = useState<{
    ok: boolean;
    source?: 'active_tab' | 'studio_preview';
    latitude?: number;
    longitude?: number;
    accuracy?: number;
    spoofed?: boolean;
    error?: string;
    checkedAt: string;
  } | null>(null);

  const savedLocations = project.savedGpsLocations || [];
  const extActive = isChromeExtensionContext();

  const handleToggleEnabled = () => {
    const nextEnabled = !config.enabled;
    onUpdateConfig({
      ...config,
      enabled: nextEnabled,
      updatedAt: new Date().toISOString(),
    });
    onNotify?.(
      nextEnabled
        ? pickLang(
            lang,
            `Fake GPS activated (${config.latitude.toFixed(4)}, ${config.longitude.toFixed(4)}).`,
            `ফেইক জিপিএস চালু হয়েছে (${config.latitude.toFixed(4)}, ${config.longitude.toFixed(4)})।`
          )
        : pickLang(
            lang,
            'Fake GPS disabled — real browser location restored.',
            'ফেইক জিপিএস বন্ধ করা হয়েছে — আসল লোকেশন চালু আছে।'
          )
    );
  };

  const handleApplyPreset = (preset: PresetLocation) => {
    onUpdateConfig({
      ...config,
      latitude: preset.lat,
      longitude: preset.lng,
      accuracy: preset.accuracy,
      altitude: preset.altitude,
      locationLabel: preset.label,
      updatedAt: new Date().toISOString(),
    });
    onNotify?.(
      pickLang(
        lang,
        `Coordinates set to ${preset.label}.`,
        `কো-অর্ডিনেট সেট করা হয়েছে: ${preset.label}`
      )
    );
  };

  const handleSmartPaste = () => {
    const parsed = parseCoordinateInput(pasteText);
    if (!parsed) {
      onNotify?.(
        pickLang(
          lang,
          'Could not detect coordinates. Try "23.8103, 90.4125" or a Google Maps URL.',
          'সঠিক কো-অর্ডিনেট পাওয়া যায়নি। "23.8103, 90.4125" অথবা Google Maps লিংক দিন।'
        )
      );
      return;
    }
    if (pickTarget === 'end' && config.simulateMovement) {
      onUpdateConfig({
        ...config,
        routeEndLat: clampLat(parsed.lat),
        routeEndLng: clampLng(parsed.lng),
        updatedAt: new Date().toISOString(),
      });
    } else {
      onUpdateConfig({
        ...config,
        latitude: clampLat(parsed.lat),
        longitude: clampLng(parsed.lng),
        locationLabel: `Custom (${parsed.lat.toFixed(4)}, ${parsed.lng.toFixed(4)})`,
        updatedAt: new Date().toISOString(),
      });
    }
    setPasteText('');
    onNotify?.(
      pickLang(
        lang,
        `Extracted coordinates: ${parsed.lat.toFixed(5)}, ${parsed.lng.toFixed(5)}.`,
        `কো-অর্ডিনেট বসানো হয়েছে: ${parsed.lat.toFixed(5)}, ${parsed.lng.toFixed(5)}`
      )
    );
  };

  const handleMapClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const xRatio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const yRatio = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    const lng = clampLng(xRatio * 360 - 180);
    const lat = clampLat(90 - yRatio * 180);

    if (pickTarget === 'end' && config.simulateMovement) {
      onUpdateConfig({
        ...config,
        routeEndLat: lat,
        routeEndLng: lng,
        updatedAt: new Date().toISOString(),
      });
    } else {
      onUpdateConfig({
        ...config,
        latitude: lat,
        longitude: lng,
        locationLabel: `Map Pin (${lat.toFixed(2)}, ${lng.toFixed(2)})`,
        updatedAt: new Date().toISOString(),
      });
    }
  };

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    const name =
      profileName.trim() ||
      config.locationLabel.trim() ||
      `GPS ${config.latitude.toFixed(3)}, ${config.longitude.toFixed(3)}`;

    const item: SavedGpsLocation = {
      id: `gps_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name,
      latitude: Number(config.latitude) || 0,
      longitude: Number(config.longitude) || 0,
      accuracy: Math.max(1, Number(config.accuracy) || 15),
      altitude: config.altitude,
      heading: config.heading,
      speed: config.speed,
      note: profileNote.trim() || undefined,
      createdAt: new Date().toISOString(),
    };

    onUpdateProject({
      ...project,
      savedGpsLocations: [item, ...savedLocations],
    });
    setProfileName('');
    setProfileNote('');
    onNotify?.(
      pickLang(
        lang,
        `Saved GPS profile "${item.name}".`,
        `"${item.name}" জিপিএস প্রোফাইল সেভ হয়েছে।`
      )
    );
  };

  const handleApplySavedProfile = (item: SavedGpsLocation) => {
    onUpdateConfig({
      ...config,
      enabled: true,
      latitude: item.latitude,
      longitude: item.longitude,
      accuracy: item.accuracy,
      altitude: item.altitude ?? null,
      heading: item.heading ?? null,
      speed: item.speed ?? null,
      locationLabel: item.name,
      updatedAt: new Date().toISOString(),
    });
    onNotify?.(
      pickLang(
        lang,
        `Applied & activated "${item.name}".`,
        `"${item.name}" লোকেশন চালু করা হয়েছে।`
      )
    );
  };

  const handleDeleteSavedProfile = (id: string) => {
    onUpdateProject({
      ...project,
      savedGpsLocations: savedLocations.filter((x) => x.id !== id),
    });
    // Deletion confirmation + 3-day Recycle Bin toast handled centrally by App.tsx
  };

  const handleProbeGeolocation = async () => {
    setProbing(true);
    const res = await probeActiveTabGeolocation();
    setProbeResult({
      ...res,
      checkedAt: new Date().toLocaleTimeString(),
    });
    setProbing(false);
  };

  const routeDistanceKm = useMemo(() => {
    return haversineKm(
      config.latitude,
      config.longitude,
      config.routeEndLat,
      config.routeEndLng
    );
  }, [config.latitude, config.longitude, config.routeEndLat, config.routeEndLng]);

  const codegenSnippet = useMemo(() => {
    const lat = Number(config.latitude).toFixed(6);
    const lng = Number(config.longitude).toFixed(6);
    const acc = Math.max(1, Number(config.accuracy) || 15);
    if (codegenLang === 'playwright_py') {
      return `import pytest
from playwright.sync_api import sync_playwright

def test_geolocation_${project.activeEnvironment}():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        context = browser.new_context(
            geolocation={"latitude": ${lat}, "longitude": ${lng}, "accuracy": ${acc}},
            permissions=["geolocation"],
        )
        page = context.new_page()
        page.goto("https://${project.domain}/")
        # Verify geo-dependent UI updates
        browser.close()`;
    }
    return `import { test, expect } from '@playwright/test';

test.use({
  geolocation: { latitude: ${lat}, longitude: ${lng}, accuracy: ${acc} },
  permissions: ['geolocation'],
});

test('verify location behavior on ${project.activeEnvironment}', async ({ page }) => {
  await page.goto('https://${project.domain}/');
  // Assert delivery zone / nearby store / currency detection
});`;
  }, [codegenLang, config.latitude, config.longitude, config.accuracy, project.activeEnvironment, project.domain]);

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(codegenSnippet);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
      onNotify?.(
        pickLang(lang, 'Copied automation snippet.', 'অটোমেশন কোড কপি হয়েছে।')
      );
    } catch {
      // Ignore clipboard failure
    }
  };

  const pinStartX = ((clampLng(config.longitude) + 180) / 360) * 360;
  const pinStartY = ((90 - clampLat(config.latitude)) / 180) * 180;
  const pinEndX = ((clampLng(config.routeEndLng) + 180) / 360) * 360;
  const pinEndY = ((90 - clampLat(config.routeEndLat)) / 180) * 180;

  return (
    <div className="space-y-5">
      {/* Header & Live Master Override Switch */}
      <div
        className={`rounded-xl border p-5 shadow-xs flex flex-wrap items-center justify-between gap-4 transition-colors ${
          config.enabled
            ? 'border-cyan-300 dark:border-cyan-800 bg-gradient-to-r from-cyan-50/90 to-teal-50/70 dark:from-cyan-950/50 dark:to-teal-950/30'
            : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
        }`}
      >
        <div className="flex items-start gap-3.5">
          <div
            className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
              config.enabled
                ? 'bg-cyan-600 text-white shadow-sm'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            <Navigation className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {pickLang(
                  lang,
                  'Fake GPS & Geolocation Spoofer',
                  'ফেইক জিপিএস ও লোকেশন স্পুফার'
                )}
              </h2>
              <span
                className={`px-2 py-0.5 rounded-md text-[11px] font-bold uppercase tracking-wide ${
                  config.enabled
                    ? 'bg-cyan-600 text-white'
                    : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                {config.enabled
                  ? pickLang(lang, 'Spoofing Active', 'স্পুফিং চালু আছে')
                  : pickLang(lang, 'Real GPS (OFF)', 'বন্ধ (আসল লোকেশন)')}
              </span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 max-w-2xl">
              {extActive
                ? pickLang(
                    lang,
                    'Intercepts navigator.geolocation & permissions across all open Chrome tabs in MAIN world — zero Chrome debugger warning bars.',
                    'Chrome এক্সটেনশনের সব ট্যাবে সরাসরি navigator.geolocation পরিবর্তন করে — রাইড, ডেলিভারি জোন, ম্যাপ ও লোকেশন-ভিত্তিক ফিচার টেস্ট করুন।'
                  )
                : pickLang(
                    lang,
                    'Configure custom coordinates, simulate moving routes (Point A → B), test browser geolocation response, or load in Chrome Extension to spoof all websites.',
                    'যেকোনো কাস্টম Lat/Lng সেট করুন, Point A থেকে Point B রুট মুভমেন্ট চালান এবং Chrome এক্সটেনশনে লোড করে লাইভ ওয়েবসাইটে ফেইক জিপিএস টেস্ট করুন।'
                  )}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white/80 dark:bg-slate-900/80 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={config.showFloatingBadge}
              onChange={(e) =>
                onUpdateConfig({
                  ...config,
                  showFloatingBadge: e.target.checked,
                  updatedAt: new Date().toISOString(),
                })
              }
              className="rounded border-slate-300 text-cyan-600 focus:ring-cyan-500"
            />
            {pickLang(lang, 'Show page badge', 'পেজে ব্যাজ দেখান')}
          </label>

          <button
            type="button"
            onClick={handleToggleEnabled}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-bold cursor-pointer transition-all shadow-xs ${
              config.enabled
                ? 'bg-rose-600 hover:bg-rose-700 text-white'
                : 'bg-cyan-600 hover:bg-cyan-700 text-white'
            }`}
          >
            <Power className="w-4 h-4" />
            {config.enabled
              ? pickLang(lang, 'Disable Fake GPS', 'ফেইক জিপিএস বন্ধ করুন')
              : pickLang(lang, 'Enable Fake GPS', 'ফেইক জিপিএস চালু করুন')}
          </button>
        </div>
      </div>

      {/* Main 2-Column Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Coordinates, Smart Paste, Presets & Movement Simulator */}
        <div className="lg:col-span-7 space-y-5">
          {/* Coordinate Editor & Smart Paste */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xs space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
                <Crosshair className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
                <span>
                  {pickLang(
                    lang,
                    'Target GPS Coordinates',
                    'টার্গেট জিপিএস কো-অর্ডিনেট'
                  )}
                </span>
              </div>
              <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                {config.latitude.toFixed(5)}, {config.longitude.toFixed(5)}
              </span>
            </div>

            {/* Smart Paste Bar */}
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={pasteText}
                onChange={(e) => setPasteText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleSmartPaste();
                  }
                }}
                placeholder={pickLang(
                  lang,
                  'Paste "23.8103, 90.4125" or Google Maps URL...',
                  '"23.8103, 90.4125" অথবা Google Maps লিংক পেস্ট করুন...'
                )}
                className="flex-1 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-mono text-slate-900 dark:text-slate-100"
              />
              <button
                type="button"
                onClick={handleSmartPaste}
                className="px-3.5 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold cursor-pointer whitespace-nowrap hover:opacity-90"
              >
                {pickLang(lang, 'Extract Lat/Lng', 'বসিয়ে নিন')}
              </button>
            </div>

            {/* Numeric Inputs Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
              <label className="space-y-1">
                <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                  {pickLang(lang, 'Latitude (-90 to 90)', 'অক্ষাংশ (Latitude)')}
                </span>
                <input
                  type="number"
                  step="0.0001"
                  min={-90}
                  max={90}
                  value={config.latitude}
                  onChange={(e) =>
                    onUpdateConfig({
                      ...config,
                      latitude: clampLat(Number(e.target.value)),
                      updatedAt: new Date().toISOString(),
                    })
                  }
                  className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                  {pickLang(lang, 'Longitude (-180 to 180)', 'দ্রাঘিমাংশ (Longitude)')}
                </span>
                <input
                  type="number"
                  step="0.0001"
                  min={-180}
                  max={180}
                  value={config.longitude}
                  onChange={(e) =>
                    onUpdateConfig({
                      ...config,
                      longitude: clampLng(Number(e.target.value)),
                      updatedAt: new Date().toISOString(),
                    })
                  }
                  className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                  {pickLang(lang, 'Accuracy (meters)', 'অ্যাকুরেসি (মিটার)')}
                </span>
                <input
                  type="number"
                  min={1}
                  max={50000}
                  value={config.accuracy}
                  onChange={(e) =>
                    onUpdateConfig({
                      ...config,
                      accuracy: Math.max(1, Number(e.target.value) || 1),
                      updatedAt: new Date().toISOString(),
                    })
                  }
                  className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                  {pickLang(lang, 'Altitude (m)', 'উচ্চতা (মিটার)')}
                </span>
                <input
                  type="number"
                  value={config.altitude ?? ''}
                  placeholder="null"
                  onChange={(e) =>
                    onUpdateConfig({
                      ...config,
                      altitude: e.target.value === '' ? null : Number(e.target.value),
                      updatedAt: new Date().toISOString(),
                    })
                  }
                  className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                  {pickLang(lang, 'Heading (0-360°)', 'হেডিং (ডিগ্রি)')}
                </span>
                <input
                  type="number"
                  min={0}
                  max={360}
                  value={config.heading ?? ''}
                  placeholder="null"
                  onChange={(e) =>
                    onUpdateConfig({
                      ...config,
                      heading: e.target.value === '' ? null : Number(e.target.value),
                      updatedAt: new Date().toISOString(),
                    })
                  }
                  className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                  {pickLang(lang, 'Speed (m/s)', 'গতি (মি/সে)')}
                </span>
                <input
                  type="number"
                  min={0}
                  step="0.5"
                  value={config.speed ?? ''}
                  placeholder="0"
                  onChange={(e) =>
                    onUpdateConfig({
                      ...config,
                      speed: e.target.value === '' ? null : Number(e.target.value),
                      updatedAt: new Date().toISOString(),
                    })
                  }
                  className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                />
              </label>
            </div>

            <label className="block space-y-1 text-xs">
              <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                {pickLang(lang, 'Location Label', 'লোকেশনের নাম / লেবেল')}
              </span>
              <input
                type="text"
                value={config.locationLabel}
                onChange={(e) =>
                  onUpdateConfig({
                    ...config,
                    locationLabel: e.target.value,
                    updatedAt: new Date().toISOString(),
                  })
                }
                placeholder="e.g. Dhaka — Gulshan 2"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            </label>

            {/* Quick SQA Presets */}
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
              <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                {pickLang(
                  lang,
                  'Quick SQA Location Presets (click to fill)',
                  'দ্রুত লোকেশন প্রিসেট (ক্লিক করে সেট করুন)'
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {SQA_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => handleApplyPreset(preset)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 hover:border-cyan-400 dark:hover:border-cyan-700 text-[11px] font-medium text-slate-700 dark:text-slate-200 cursor-pointer transition-colors"
                  >
                    <span className="px-1 py-0.5 rounded bg-cyan-100 dark:bg-cyan-950 text-cyan-700 dark:text-cyan-300 font-mono text-[10px] font-bold">
                      {preset.tag}
                    </span>
                    <span>{preset.label}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Interactive Offline Coordinate Map Grid */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
                <Globe2 className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
                <span>
                  {pickLang(
                    lang,
                    'Offline Global Coordinate Picker',
                    'অফলাইন গ্লোবাল কো-অর্ডিনেট ম্যাপ'
                  )}
                </span>
              </div>
              {config.simulateMovement && (
                <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setPickTarget('start')}
                    className={`px-2 py-1 rounded-md font-semibold cursor-pointer ${
                      pickTarget === 'start'
                        ? 'bg-cyan-600 text-white'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {pickLang(lang, 'Pick Point A', 'Point A বাছুন')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPickTarget('end')}
                    className={`px-2 py-1 rounded-md font-semibold cursor-pointer ${
                      pickTarget === 'end'
                        ? 'bg-emerald-600 text-white'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {pickLang(lang, 'Pick Point B', 'Point B বাছুন')}
                  </button>
                </div>
              )}
            </div>

            <div className="relative rounded-xl border border-slate-200 dark:border-slate-800 bg-[#0b1324] overflow-hidden">
              <svg
                viewBox="0 0 360 180"
                onClick={handleMapClick}
                className="w-full h-56 cursor-crosshair select-none block"
                role="img"
                aria-label="Global latitude and longitude picker"
              >
                {/* Grid lines */}
                {[-60, -30, 0, 30, 60].map((latLine) => {
                  const y = ((90 - latLine) / 180) * 180;
                  return (
                    <line
                      key={`lat_${latLine}`}
                      x1={0}
                      y1={y}
                      x2={360}
                      y2={y}
                      stroke={latLine === 0 ? '#1e3a5f' : '#16243d'}
                      strokeWidth={latLine === 0 ? 0.9 : 0.5}
                      strokeDasharray={latLine === 0 ? undefined : '2 2'}
                    />
                  );
                })}
                {[-120, -60, 0, 60, 120].map((lngLine) => {
                  const x = ((lngLine + 180) / 360) * 360;
                  return (
                    <line
                      key={`lng_${lngLine}`}
                      x1={x}
                      y1={0}
                      x2={x}
                      y2={180}
                      stroke={lngLine === 0 ? '#1e3a5f' : '#16243d'}
                      strokeWidth={lngLine === 0 ? 0.9 : 0.5}
                      strokeDasharray={lngLine === 0 ? undefined : '2 2'}
                    />
                  );
                })}

                {/* Stylized Landmass Outlines */}
                {WORLD_SILHOUETTES.map((d, idx) => (
                  <path
                    key={idx}
                    d={d}
                    fill="#162944"
                    stroke="#28466e"
                    strokeWidth={0.7}
                  />
                ))}

                {/* Route line when simulating movement */}
                {config.simulateMovement && (
                  <>
                    <line
                      x1={pinStartX}
                      y1={pinStartY}
                      x2={pinEndX}
                      y2={pinEndY}
                      stroke="#10b981"
                      strokeWidth={1.3}
                      strokeDasharray="3 2"
                    />
                    <circle cx={pinEndX} cy={pinEndY} r={3.5} fill="#10b981" />
                    <text
                      x={pinEndX + 5}
                      y={pinEndY + 3}
                      fill="#6ee7b7"
                      fontSize="6"
                      fontFamily="monospace"
                    >
                      B
                    </text>
                  </>
                )}

                {/* Active Start Pin */}
                <circle
                  cx={pinStartX}
                  cy={pinStartY}
                  r={7}
                  fill="rgba(6, 182, 212, 0.25)"
                />
                <circle
                  cx={pinStartX}
                  cy={pinStartY}
                  r={3.2}
                  fill="#22d3ee"
                  stroke="#083344"
                  strokeWidth={0.8}
                />
                <text
                  x={pinStartX + 6}
                  y={pinStartY - 3}
                  fill="#67e8f9"
                  fontSize="6"
                  fontFamily="monospace"
                >
                  {config.simulateMovement ? 'A' : `${config.latitude.toFixed(1)}, ${config.longitude.toFixed(1)}`}
                </text>
              </svg>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {pickLang(
                lang,
                'Click anywhere on the grid to place your GPS pin offline (no external map API keys needed).',
                'ম্যাপ গ্রিডের যেকোনো জায়গায় ক্লিক করে অফলাইনেই কো-অর্ডিনেট সেট করুন (কোনো এক্সটার্নাল ম্যাপ কী ছাড়াই)।'
              )}
            </p>
          </div>

          {/* Moving Rider / Route Simulation */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xs space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
                <Route className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <span>
                  {pickLang(
                    lang,
                    'Route Movement Simulator (watchPosition)',
                    'মুভিং রুট সিমুলেটর (Point A → Point B)'
                  )}
                </span>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.simulateMovement}
                  onChange={(e) =>
                    onUpdateConfig({
                      ...config,
                      simulateMovement: e.target.checked,
                      updatedAt: new Date().toISOString(),
                    })
                  }
                  className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                />
                {pickLang(lang, 'Simulate Route Movement', 'রুট মুভমেন্ট চালু করুন')}
              </label>
            </div>

            <p className="text-xs text-slate-500 dark:text-slate-400">
              {pickLang(
                lang,
                'Continuously moves GPS coordinates between Point A and Point B for apps using navigator.geolocation.watchPosition (ride tracking, courier ETA, geofencing).',
                'ডেলিভারি রাইডার বা লাইভ ট্র্যাকিং (watchPosition) টেস্ট করার জন্য Point A থেকে Point B পর্যন্ত স্বয়ংক্রিয়ভাবে অবস্থান পরিবর্তন করে।'
              )}
            </p>

            {config.simulateMovement && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1 text-xs">
                <label className="space-y-1">
                  <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                    {pickLang(lang, 'Point B Latitude', 'Point B Latitude')}
                  </span>
                  <input
                    type="number"
                    step="0.0001"
                    value={config.routeEndLat}
                    onChange={(e) =>
                      onUpdateConfig({
                        ...config,
                        routeEndLat: clampLat(Number(e.target.value)),
                        updatedAt: new Date().toISOString(),
                      })
                    }
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                    {pickLang(lang, 'Point B Longitude', 'Point B Longitude')}
                  </span>
                  <input
                    type="number"
                    step="0.0001"
                    value={config.routeEndLng}
                    onChange={(e) =>
                      onUpdateConfig({
                        ...config,
                        routeEndLng: clampLng(Number(e.target.value)),
                        updatedAt: new Date().toISOString(),
                      })
                    }
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                    {pickLang(lang, 'Update Every (sec)', 'আপডেট ইন্টারভ্যাল (সেকেন্ড)')}
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={60}
                    value={config.routeIntervalSec}
                    onChange={(e) =>
                      onUpdateConfig({
                        ...config,
                        routeIntervalSec: Math.max(1, Number(e.target.value) || 2),
                        updatedAt: new Date().toISOString(),
                      })
                    }
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
                  />
                </label>
                <div className="sm:col-span-3 flex items-center gap-2 text-[11px] font-mono text-emerald-700 dark:text-emerald-400">
                  <Compass className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {pickLang(
                      lang,
                      `Route span: ${routeDistanceKm.toFixed(2)} km`,
                      `মোট দূরত্ব: ${routeDistanceKm.toFixed(2)} কিমি`
                    )}
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right: Verification Probe, Saved GPS Profiles & Automation Codegen */}
        <div className="lg:col-span-5 space-y-5">
          {/* Live Geolocation Verification Probe */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xs space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
                <Radar className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
                <span>
                  {pickLang(
                    lang,
                    'Live Geolocation Probe',
                    'লাইভ জিপিএস যাচাই প্রোব'
                  )}
                </span>
              </div>
              <button
                type="button"
                onClick={handleProbeGeolocation}
                disabled={probing}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-700 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                {probing
                  ? pickLang(lang, 'Checking...', 'চেক হচ্ছে...')
                  : pickLang(lang, 'Test GPS Reading', 'GPS রিডিং চেক করুন')}
              </button>
            </div>

            {probeResult ? (
              probeResult.ok ? (
                <div className="rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 p-3.5 text-xs space-y-1.5">
                  <div className="flex items-center justify-between font-semibold text-emerald-800 dark:text-emerald-300">
                    <span>
                      {probeResult.spoofed
                        ? pickLang(lang, 'Spoofed GPS Verified', 'ফেইক জিপিএস কাজ করছে!')
                        : pickLang(lang, 'Real Browser GPS', 'আসল ব্রাউজার জিপিএস')}
                    </span>
                    <span className="font-mono text-[10px]">
                      {probeResult.source === 'active_tab' ? 'Active Tab' : 'Studio'} ·{' '}
                      {probeResult.checkedAt}
                    </span>
                  </div>
                  <div className="font-mono text-slate-800 dark:text-slate-200">
                    Lat: {Number(probeResult.latitude).toFixed(6)} | Lng:{' '}
                    {Number(probeResult.longitude).toFixed(6)}
                  </div>
                  <div className="text-[11px] font-mono text-slate-600 dark:text-slate-400">
                    Accuracy: ±{Math.round(Number(probeResult.accuracy || 0))}m
                  </div>
                </div>
              ) : (
                <div className="rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 p-3 text-xs text-amber-800 dark:text-amber-300">
                  {probeResult.error}
                </div>
              )
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {pickLang(
                  lang,
                  'Click "Test GPS Reading" to call navigator.geolocation.getCurrentPosition and verify what coordinates your browser or active tab sees.',
                  'ব্রাউজার বা অ্যাক্টিভ ট্যাব এখন কোন লোকেশন রিড করছে তা যাচাই করতে "GPS রিডিং চেক করুন" বাটনে ক্লিক করুন।'
                )}
              </p>
            )}
          </div>

          {/* Save & Manage GPS Profiles (Protected by 3-Day Recycle Bin) */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xs space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
                <MapPin className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
                <span>
                  {pickLang(lang, 'Saved GPS Profiles', 'সেভ করা জিপিএস প্রোফাইল')}
                </span>
              </div>
              <span className="text-[11px] font-mono text-slate-400">
                {savedLocations.length}
              </span>
            </div>

            <form onSubmit={handleSaveProfile} className="space-y-2.5">
              <input
                type="text"
                value={profileName}
                onChange={(e) => setProfileName(e.target.value)}
                placeholder={pickLang(
                  lang,
                  'Profile name (e.g. Dhaka Zone A Hub)',
                  'প্রোফাইলের নাম (যেমন: ঢাকা জোন এ হাব)'
                )}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
              />
              <div className="flex gap-2">
                <input
                  type="text"
                  value={profileNote}
                  onChange={(e) => setProfileNote(e.target.value)}
                  placeholder={pickLang(lang, 'Optional QA note', 'নোট (ঐচ্ছিক)')}
                  className="flex-1 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {pickLang(lang, 'Save Pin', 'সেভ করুন')}
                </button>
              </div>
            </form>

            {savedLocations.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-200 dark:border-slate-800 p-4 text-center text-xs text-slate-500 dark:text-slate-400">
                {pickLang(
                  lang,
                  'No saved GPS profiles yet. Set any coordinate and click "Save Pin".',
                  'কোনো জিপিএস প্রোফাইল সেভ করা নেই। উপরের কো-অর্ডিনেট সেট করে "সেভ করুন" চাপুন।'
                )}
              </div>
            ) : (
              <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                {savedLocations.map((loc) => (
                  <div
                    key={loc.id}
                    className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-3 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                        {loc.name}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        {loc.latitude.toFixed(5)}, {loc.longitude.toFixed(5)} (±{loc.accuracy}m)
                      </div>
                      {loc.note && (
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {loc.note}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleApplySavedProfile(loc)}
                        className="px-2.5 py-1.5 rounded-md bg-cyan-600 hover:bg-cyan-700 text-white text-[11px] font-semibold cursor-pointer"
                      >
                        {pickLang(lang, 'Apply', 'চালু করুন')}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteSavedProfile(loc.id)}
                        aria-label={`Delete ${loc.name}`}
                        className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-rose-600 hover:border-rose-300 dark:hover:border-rose-800 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Playwright / Pytest Geolocation Automation Codegen */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
                <Terminal className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
                <span>
                  {pickLang(lang, 'Playwright GPS Codegen', 'Playwright GPS কোড')}
                </span>
              </div>
              <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px]">
                <button
                  type="button"
                  onClick={() => setCodegenLang('playwright_ts')}
                  className={`px-2 py-1 rounded-md font-semibold cursor-pointer ${
                    codegenLang === 'playwright_ts'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-500'
                  }`}
                >
                  TS
                </button>
                <button
                  type="button"
                  onClick={() => setCodegenLang('playwright_py')}
                  className={`px-2 py-1 rounded-md font-semibold cursor-pointer ${
                    codegenLang === 'playwright_py'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-500'
                  }`}
                >
                  Python
                </button>
              </div>
            </div>

            <div className="rounded-lg border border-slate-800 bg-slate-950 overflow-hidden">
              <div className="flex items-center justify-between px-3 py-1.5 border-b border-slate-800 text-[11px] text-slate-400">
                <span className="font-mono">
                  {codegenLang === 'playwright_py' ? 'test_geo.py' : 'geo.spec.ts'}
                </span>
                <button
                  type="button"
                  onClick={handleCopyCode}
                  className="inline-flex items-center gap-1 text-slate-200 hover:text-white cursor-pointer"
                >
                  {copiedCode ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  {copiedCode ? 'Copied' : 'Copy'}
                </button>
              </div>
              <pre className="p-3 text-[11px] font-mono text-slate-200 overflow-x-auto leading-relaxed">
                {codegenSnippet}
              </pre>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
