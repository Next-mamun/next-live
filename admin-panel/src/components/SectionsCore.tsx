import React, { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import {
  FEATURE_LIST,
  KNOWN_APP_ROUTES,
  NAV_TAB_OPTIONS,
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
  ToggleSwitch,
} from './Controls';

interface SectionProps {
  config: RemoteAppConfig;
  update: (mutator: (draft: RemoteAppConfig) => void) => void;
}

export const DomainsSection: React.FC<SectionProps> = ({ config, update }) => (
  <div className="space-y-6">
    <SectionBlock
      title="Primary App Link & Mirror Domains"
      description="Switch the main URL loaded by the Android app without releasing a new APK. Always keep the old domain live briefly until active devices cache the new address."
    >
      <FieldRow
        label="Primary App URL"
        hint="Loaded on launch and used for Google auth bridge fallback."
      >
        <TextInput
          mono
          value={config.startUrl}
          placeholder="https://nextoai.vercel.app/"
          onChange={(val) =>
            update((d) => {
              d.startUrl = val.trim();
            })
          }
        />
      </FieldRow>

      <FieldRow
        label="Backup Mirror URLs"
        hint="Android switches automatically if a SIM operator blocks the main domain."
      >
        <StringListEditor
          items={config.fallbackUrls}
          onChange={(next) =>
            update((d) => {
              d.fallbackUrls = next;
            })
          }
          placeholder="https://backup.yourdomain.com/"
          addLabel="Add mirror"
          emptyText="No backup mirrors configured."
        />
      </FieldRow>

      <FieldRow
        label="Allowed In-App Hosts"
        hint="Domains opened inside the app WebView instead of external browser."
      >
        <StringListEditor
          items={config.allowedInAppHosts}
          onChange={(next) =>
            update((d) => {
              d.allowedInAppHosts = next;
            })
          }
          placeholder="nextoai.vercel.app"
          transform={(raw) =>
            raw
              .trim()
              .replace(/^https?:\/\//, '')
              .replace(/\/.*$/, '')
              .toLowerCase()
          }
          addLabel="Add host"
        />
      </FieldRow>
    </SectionBlock>

    <SectionBlock
      title="API Endpoint Overrides"
      description="Keep backend API paths decoupled from the Android binary so you can swap servers without breaking installed apps."
    >
      <FieldRow label="Quick Reply API">
        <TextInput
          mono
          value={config.endpoints.quickReply}
          onChange={(val) =>
            update((d) => {
              d.endpoints.quickReply = val;
            })
          }
        />
      </FieldRow>
      <FieldRow label="Nexto AI Ask API">
        <TextInput
          mono
          value={config.endpoints.aiAsk}
          onChange={(val) =>
            update((d) => {
              d.endpoints.aiAsk = val;
            })
          }
        />
      </FieldRow>
      <FieldRow label="App Integrity API">
        <TextInput
          mono
          value={config.endpoints.integrity}
          onChange={(val) =>
            update((d) => {
              d.endpoints.integrity = val;
            })
          }
        />
      </FieldRow>
      <FieldRow label="Background Publish API">
        <TextInput
          mono
          value={config.endpoints.publishBackground}
          onChange={(val) =>
            update((d) => {
              d.endpoints.publishBackground = val;
            })
          }
        />
      </FieldRow>
      <FieldRow label="Auth Bridge URL">
        <TextInput
          mono
          value={config.endpoints.authBridge}
          onChange={(val) =>
            update((d) => {
              d.endpoints.authBridge = val;
            })
          }
        />
      </FieldRow>
    </SectionBlock>

    <SectionBlock
      title="App Version & Update Prompts"
      description="Guide users on older APK versions to update from Play Store."
    >
      <FieldRow label="Minimum Version Code" hint="Devices below this code see the update prompt.">
        <NumberInput
          value={config.minSupportedVersionCode}
          min={1}
          max={99999}
          onChange={(val) =>
            update((d) => {
              d.minSupportedVersionCode = val;
            })
          }
        />
      </FieldRow>
      <FieldRow label="Latest Version Code">
        <NumberInput
          value={config.latestVersionCode}
          min={1}
          max={99999}
          onChange={(val) =>
            update((d) => {
              d.latestVersionCode = val;
            })
          }
        />
      </FieldRow>
      <FieldRow label="Play Store URL">
        <TextInput
          mono
          value={config.updateUrl}
          onChange={(val) =>
            update((d) => {
              d.updateUrl = val;
            })
          }
        />
      </FieldRow>
      <FieldRow label="Custom Update Message">
        <TextInput
          value={config.updateMessage}
          placeholder="A newer version of Next is available with improvements."
          onChange={(val) =>
            update((d) => {
              d.updateMessage = val;
            })
          }
        />
      </FieldRow>
      <ToggleRow
        label="Force Update Prompt"
        description="Highlight update requirement when user is below minimum version code."
        checked={config.forceUpdate}
        onChange={(next) =>
          update((d) => {
            d.forceUpdate = next;
          })
        }
      />
    </SectionBlock>

    <SectionBlock
      title="Maintenance Mode"
      description="Temporarily pause normal access on the website and Android app while keeping the offline File Opener available."
    >
      <ToggleRow
        label="Enable Maintenance Screen"
        description="Shows a full-screen maintenance notice across web and Android."
        checked={config.maintenance.enabled}
        onChange={(next) =>
          update((d) => {
            d.maintenance.enabled = next;
          })
        }
      />
      <FieldRow label="Title">
        <TextInput
          value={config.maintenance.title}
          onChange={(val) =>
            update((d) => {
              d.maintenance.title = val;
            })
          }
        />
      </FieldRow>
      <FieldRow label="Message">
        <textarea
          rows={3}
          value={config.maintenance.message}
          onChange={(e) =>
            update((d) => {
              d.maintenance.message = e.target.value;
            })
          }
          className={inputClass}
        />
      </FieldRow>
      <FieldRow label="Estimated Return (Optional)">
        <TextInput
          value={config.maintenance.eta}
          placeholder="Back in ~30 minutes"
          onChange={(val) =>
            update((d) => {
              d.maintenance.eta = val;
            })
          }
        />
      </FieldRow>
      <ToggleRow
        label="Allow Offline File Opener"
        description="Users can still open local files during maintenance."
        checked={config.maintenance.allowFileOpener}
        onChange={(next) =>
          update((d) => {
            d.maintenance.allowFileOpener = next;
          })
        }
      />
    </SectionBlock>

    <SectionBlock
      title="Global Announcement Banner"
      description="Display a live top notice bar across the website and app."
    >
      <ToggleRow
        label="Show Announcement Banner"
        checked={config.announcement.enabled}
        onChange={(next) =>
          update((d) => {
            d.announcement.enabled = next;
          })
        }
      />
      <FieldRow label="Severity Style">
        <select
          value={config.announcement.severity}
          onChange={(e) =>
            update((d) => {
              d.announcement.severity = e.target.value as RemoteAppConfig['announcement']['severity'];
            })
          }
          className={`${inputClass} max-w-[200px]`}
        >
          <option value="info">Info (Blue)</option>
          <option value="promo">Promo (Green)</option>
          <option value="warning">Warning (Amber)</option>
          <option value="critical">Critical (Red)</option>
        </select>
      </FieldRow>
      <FieldRow label="Banner Message">
        <TextInput
          value={config.announcement.message}
          placeholder="Eid Mubarak! New Islamic Companion widgets are now live."
          onChange={(val) =>
            update((d) => {
              d.announcement.message = val;
            })
          }
        />
      </FieldRow>
      <FieldRow label="Button Label (Optional)">
        <TextInput
          value={config.announcement.ctaLabel}
          placeholder="Open"
          onChange={(val) =>
            update((d) => {
              d.announcement.ctaLabel = val;
            })
          }
        />
      </FieldRow>
      <FieldRow label="Button Link (Optional)">
        <TextInput
          mono
          value={config.announcement.ctaUrl}
          placeholder="/lab/islamic or https://nextoai.vercel.app"
          onChange={(val) =>
            update((d) => {
              d.announcement.ctaUrl = val;
            })
          }
        />
      </FieldRow>
      <ToggleRow
        label="Allow Users to Dismiss"
        checked={config.announcement.dismissible}
        onChange={(next) =>
          update((d) => {
            d.announcement.dismissible = next;
          })
        }
      />
    </SectionBlock>
  </div>
);

export const AdsSection: React.FC<SectionProps> = ({ config, update }) => {
  const [newRoute, setNewRoute] = useState('');

  const allRoutes = Array.from(
    new Set([
      ...KNOWN_APP_ROUTES.map((r) => r.route),
      ...config.ads.hiddenBannerRoutes,
      ...config.ads.pausedAdRoutes,
    ])
  );

  const toggleRouteFlag = (listKey: 'hiddenBannerRoutes' | 'pausedAdRoutes', route: string, allowAds: boolean) => {
    update((d) => {
      const current = new Set(d.ads[listKey]);
      if (allowAds) {
        current.delete(route);
      } else {
        current.add(route);
      }
      d.ads[listKey] = Array.from(current);
    });
  };

  const addCustomRoute = () => {
    const clean = newRoute.trim().toLowerCase();
    if (!clean.startsWith('/')) return;
    update((d) => {
      if (!d.ads.hiddenBannerRoutes.includes(clean)) {
        d.ads.hiddenBannerRoutes = [...d.ads.hiddenBannerRoutes, clean];
      }
      if (!d.ads.pausedAdRoutes.includes(clean)) {
        d.ads.pausedAdRoutes = [...d.ads.pausedAdRoutes, clean];
      }
    });
    setNewRoute('');
  };

  return (
    <div className="space-y-6">
      <SectionBlock
        title="AdMob Master Controls & Unit IDs"
        description="Pause all ads instantly or swap AdMob unit IDs without rebuilding the APK."
      >
        <ToggleRow
          label="Master Ads Switch"
          description="Turn off to immediately stop all banner and fullscreen ads everywhere."
          checked={config.ads.enabled}
          onChange={(next) =>
            update((d) => {
              d.ads.enabled = next;
            })
          }
        />
        <ToggleRow
          label="Banner Ads Enabled"
          checked={config.ads.bannerEnabled}
          onChange={(next) =>
            update((d) => {
              d.ads.bannerEnabled = next;
            })
          }
        />
        <ToggleRow
          label="Fullscreen / Rewarded Ads Enabled"
          checked={config.ads.rewardedEnabled}
          onChange={(next) =>
            update((d) => {
              d.ads.rewardedEnabled = next;
            })
          }
        />
        <ToggleRow
          label="Disable Ads in Home-Screen Widgets"
          description="Keeps all Android widgets strictly ad-free."
          checked={config.ads.disableWidgetAds}
          onChange={(next) =>
            update((d) => {
              d.ads.disableWidgetAds = next;
            })
          }
        />
        <FieldRow label="Banner Ad Unit ID">
          <TextInput
            mono
            value={config.ads.bannerAdUnitId}
            onChange={(val) =>
              update((d) => {
                d.ads.bannerAdUnitId = val.trim();
              })
            }
          />
        </FieldRow>
        <FieldRow label="Rewarded Ad Unit ID">
          <TextInput
            mono
            value={config.ads.rewardedAdUnitId}
            onChange={(val) =>
              update((d) => {
                d.ads.rewardedAdUnitId = val.trim();
              })
            }
          />
        </FieldRow>
      </SectionBlock>

      <SectionBlock
        title="Ad Timing, Frequency & UX Safety"
        description="Control exactly how long after launch the first ad appears, cooldown intervals, banner refresh cadence, max ads per session, and duration."
      >
        <FieldRow
          label="Frequency Preset"
          hint="Quick presets automatically adjust initial delay, cooldown, and session cap."
        >
          <div className="inline-flex flex-wrap p-1 rounded-lg bg-slate-100 dark:bg-slate-800 gap-1">
            {(
              [
                { id: 'light', label: 'Light' },
                { id: 'balanced', label: 'Balanced' },
                { id: 'aggressive', label: 'High' },
                { id: 'custom', label: 'Custom' },
              ] as const
            ).map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() =>
                  update((d) => {
                    d.ads.adFrequencyMode = preset.id;
                    if (preset.id === 'light') {
                      d.ads.rewardedInitialDelaySec = 900;
                      d.ads.rewardedCooldownSec = 1500;
                      d.ads.maxRewardedPerSession = 2;
                      d.ads.bannerRefreshSec = 120;
                    } else if (preset.id === 'balanced') {
                      d.ads.rewardedInitialDelaySec = 600;
                      d.ads.rewardedCooldownSec = 900;
                      d.ads.maxRewardedPerSession = 4;
                      d.ads.bannerRefreshSec = 60;
                    } else if (preset.id === 'aggressive') {
                      d.ads.rewardedInitialDelaySec = 180;
                      d.ads.rewardedCooldownSec = 360;
                      d.ads.maxRewardedPerSession = 8;
                      d.ads.bannerRefreshSec = 30;
                    }
                  })
                }
                className={`px-3 py-1.5 text-[12px] font-medium rounded-md transition-colors ${
                  config.ads.adFrequencyMode === preset.id
                    ? 'bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </FieldRow>
        <FieldRow label="Banner Refresh Interval" hint="Seconds between banner refreshes (15–600s).">
          <NumberInput
            value={config.ads.bannerRefreshSec}
            min={15}
            max={600}
            suffix="sec"
            onChange={(val) =>
              update((d) => {
                d.ads.bannerRefreshSec = val;
                d.ads.adFrequencyMode = 'custom';
              })
            }
          />
        </FieldRow>
        <FieldRow label="Initial Delay" hint="Wait time after app launch before first fullscreen ad (30–7200s).">
          <NumberInput
            value={config.ads.rewardedInitialDelaySec}
            min={30}
            max={7200}
            suffix={`sec (${Math.round(config.ads.rewardedInitialDelaySec / 60)} min)`}
            onChange={(val) =>
              update((d) => {
                d.ads.rewardedInitialDelaySec = val;
                d.ads.adFrequencyMode = 'custom';
              })
            }
          />
        </FieldRow>
        <FieldRow label="Cooldown Between Ads" hint="Minimum gap between consecutive fullscreen ads (60–7200s).">
          <NumberInput
            value={config.ads.rewardedCooldownSec}
            min={60}
            max={7200}
            suffix={`sec (${Math.round(config.ads.rewardedCooldownSec / 60)} min)`}
            onChange={(val) =>
              update((d) => {
                d.ads.rewardedCooldownSec = val;
              })
            }
          />
        </FieldRow>
        <FieldRow label="Max Fullscreen Ads / Session" hint="Set to 0 to allow zero fullscreen ads per session.">
          <NumberInput
            value={config.ads.maxRewardedPerSession}
            min={0}
            max={50}
            suffix="ads"
            onChange={(val) =>
              update((d) => {
                d.ads.maxRewardedPerSession = val;
              })
            }
          />
        </FieldRow>
        <FieldRow label="Resume Delay After Typing" hint="Pause after user closes keyboard before showing ads (5–300s).">
          <NumberInput
            value={config.ads.resumeCooldownAfterTypingSec}
            min={5}
            max={300}
            suffix="sec"
            onChange={(val) =>
              update((d) => {
                d.ads.resumeCooldownAfterTypingSec = val;
              })
            }
          />
        </FieldRow>
        <FieldRow label="Target Ad Display Duration" hint="Preferred timer duration for skippable placements (5–120s).">
          <NumberInput
            value={config.ads.adDurationSec}
            min={5}
            max={120}
            suffix="sec"
            onChange={(val) =>
              update((d) => {
                d.ads.adDurationSec = val;
              })
            }
          />
        </FieldRow>
        <div className="pt-2">
          <ToggleRow
            label="Block Ads While Typing"
            checked={config.ads.blockAdsWhileTyping}
            onChange={(next) =>
              update((d) => {
                d.ads.blockAdsWhileTyping = next;
              })
            }
          />
          <ToggleRow
            label="Block Ads During Video / Calls"
            checked={config.ads.blockAdsWhileVideoPlaying}
            onChange={(next) =>
              update((d) => {
                d.ads.blockAdsWhileVideoPlaying = next;
              })
            }
          />
          <ToggleRow
            label="Hide Banner When Keyboard Is Open"
            checked={config.ads.hideBannerWhenKeyboardOpen}
            onChange={(next) =>
              update((d) => {
                d.ads.hideBannerWhenKeyboardOpen = next;
              })
            }
          />
        </div>
      </SectionBlock>

      <SectionBlock
        title="Per-Section Ad Rules"
        description="Toggle Banner and Fullscreen ads independently for each section of the app. Islamic pages are kept off by default."
        rightSlot={
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={newRoute}
              placeholder="/custom-route"
              onChange={(e) => setNewRoute(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addCustomRoute();
                }
              }}
              className={`${inputClass} font-mono text-[12px] w-40`}
            />
            <button
              type="button"
              onClick={addCustomRoute}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-[12px] font-medium whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Add route
            </button>
          </div>
        }
      >
        <div className="overflow-x-auto -mx-2 px-2">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-[12px] text-slate-500 dark:text-slate-400">
                <th className="py-2.5 pr-4 font-medium">Section</th>
                <th className="py-2.5 px-4 font-medium">Route</th>
                <th className="py-2.5 px-4 font-medium text-center">Banner Ads</th>
                <th className="py-2.5 pl-4 font-medium text-center">Fullscreen Ads</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {allRoutes.map((route) => {
                const meta = KNOWN_APP_ROUTES.find((m) => m.route === route);
                const bannerAllowed = !config.ads.hiddenBannerRoutes.includes(route);
                const fullscreenAllowed = !config.ads.pausedAdRoutes.includes(route);
                return (
                  <tr key={route} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                    <td className="py-2.5 pr-4">
                      <div className="text-[13px] font-medium text-slate-800 dark:text-slate-200">
                        {meta?.label || 'Custom Route'}
                      </div>
                      {meta?.note ? (
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {meta.note}
                        </div>
                      ) : null}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[12px] text-slate-600 dark:text-slate-300">
                      {route}
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="flex items-center justify-center gap-2">
                        <ToggleSwitch
                          checked={bannerAllowed}
                          ariaLabel={`Allow banner ads on ${route}`}
                          onChange={(next) => toggleRouteFlag('hiddenBannerRoutes', route, next)}
                        />
                        <span className="text-[11px] text-slate-500 w-7">
                          {bannerAllowed ? 'On' : 'Off'}
                        </span>
                      </div>
                    </td>
                    <td className="py-2.5 pl-4">
                      <div className="flex items-center justify-center gap-2">
                        <ToggleSwitch
                          checked={fullscreenAllowed}
                          ariaLabel={`Allow fullscreen ads on ${route}`}
                          onChange={(next) => toggleRouteFlag('pausedAdRoutes', route, next)}
                        />
                        <span className="text-[11px] text-slate-500 w-7">
                          {fullscreenAllowed ? 'On' : 'Off'}
                        </span>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </SectionBlock>
    </div>
  );
};

export const UiFeaturesSection: React.FC<SectionProps> = ({ config, update }) => (
  <div className="space-y-6">
    <SectionBlock
      title="UI Tuning & Theme Controls"
      description="Tune colors, corner radius, typography scale, status bar appearance, and visible navigation tabs across web and Android."
    >
      <FieldRow label="Android Status Bar Color">
        <ColorField
          value={config.ui.statusBarColor}
          onChange={(val) =>
            update((d) => {
              d.ui.statusBarColor = val;
            })
          }
          placeholder="#0F172A"
        />
      </FieldRow>
      <FieldRow label="Primary Brand Accent">
        <ColorField
          value={config.ui.accentColor}
          onChange={(val) =>
            update((d) => {
              d.ui.accentColor = val;
            })
          }
          placeholder="#1877F2"
        />
      </FieldRow>
      <FieldRow label="Secondary Accent">
        <ColorField
          value={config.ui.secondaryAccentColor}
          onChange={(val) =>
            update((d) => {
              d.ui.secondaryAccentColor = val;
            })
          }
          placeholder="#38BDF8"
        />
      </FieldRow>
      <FieldRow label="Surface Corner Radius">
        <div className="inline-flex p-1 rounded-lg bg-slate-100 dark:bg-slate-800 gap-1">
          {(['sharp', 'balanced', 'rounded'] as const).map((opt) => (
            <button
              key={opt}
              type="button"
              onClick={() =>
                update((d) => {
                  d.ui.surfaceRadius = opt;
                })
              }
              className={`px-3.5 py-1.5 text-[12px] font-medium rounded-md capitalize transition-colors ${
                config.ui.surfaceRadius === opt
                  ? 'bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {opt}
            </button>
          ))}
        </div>
      </FieldRow>
      <FieldRow label="Typography Scale">
        <div className="inline-flex p-1 rounded-lg bg-slate-100 dark:bg-slate-800 gap-1">
          {(['compact', 'normal', 'large'] as const).map((opt) => (
            <button
              key={opt}
              type="button"
              onClick={() =>
                update((d) => {
                  d.ui.fontScale = opt;
                })
              }
              className={`px-3.5 py-1.5 text-[12px] font-medium rounded-md capitalize transition-colors ${
                config.ui.fontScale === opt
                  ? 'bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {opt}
            </button>
          ))}
        </div>
      </FieldRow>
      <FieldRow label="Brand Tagline (Optional)">
        <TextInput
          value={config.ui.brandTagline}
          placeholder="Your daily social & companion app"
          onChange={(val) =>
            update((d) => {
              d.ui.brandTagline = val;
            })
          }
        />
      </FieldRow>
      <FieldRow label="Keep Screen On Routes">
        <StringListEditor
          items={config.ui.keepScreenOnRoutes}
          onChange={(next) =>
            update((d) => {
              d.ui.keepScreenOnRoutes = next;
            })
          }
          placeholder="/meet"
          transform={(v) => v.trim().toLowerCase()}
          addLabel="Add route"
        />
      </FieldRow>
      <FieldRow label="Bottom Navigation Tabs" hint="Toggle off any tab to hide it remotely.">
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {NAV_TAB_OPTIONS.map((tab) => {
            const visible = !config.ui.hiddenNavTabs.includes(tab.id);
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() =>
                  update((d) => {
                    const set = new Set(d.ui.hiddenNavTabs);
                    if (visible) set.add(tab.id);
                    else set.delete(tab.id);
                    d.ui.hiddenNavTabs = Array.from(set);
                  })
                }
                className={`flex items-center justify-between px-3 py-2 rounded-lg border text-[12px] font-medium transition-colors ${
                  visible
                    ? 'border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/40 text-blue-900 dark:text-blue-200'
                    : 'border-slate-200 dark:border-slate-800 text-slate-500 line-through'
                }`}
              >
                <span>{tab.label}</span>
                <span>{visible ? 'Shown' : 'Hidden'}</span>
              </button>
            );
          })}
        </div>
      </FieldRow>
      <ToggleRow
        label="Dark Status Bar Icons"
        description="Use dark icons on light status bars."
        checked={config.ui.darkStatusBarIcons}
        onChange={(next) =>
          update((d) => {
            d.ui.darkStatusBarIcons = next;
          })
        }
      />
      <ToggleRow
        label="Pull to Refresh"
        checked={config.ui.pullToRefreshEnabled}
        onChange={(next) =>
          update((d) => {
            d.ui.pullToRefreshEnabled = next;
          })
        }
      />
      <ToggleRow
        label="Compact Feed Default"
        checked={config.ui.compactFeedDefault}
        onChange={(next) =>
          update((d) => {
            d.ui.compactFeedDefault = next;
          })
        }
      />
    </SectionBlock>

    <SectionBlock
      title="Feature Flags"
      description="Instantly enable or disable major modules across both website and Android."
    >
      <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
        {FEATURE_LIST.map((feat) => (
          <ToggleRow
            key={feat.key}
            label={feat.label}
            description={feat.description}
            checked={Boolean(config.features[feat.key])}
            onChange={(next) =>
              update((d) => {
                d.features[feat.key] = next;
              })
            }
          />
        ))}
      </div>
    </SectionBlock>
  </div>
);

export const WidgetsSection: React.FC<SectionProps> = ({ config, update }) => (
  <div className="space-y-6">
    <SectionBlock title="Quick Reply Chat Widget">
      <ToggleRow
        label="Enabled"
        checked={config.widgets.quickReply.enabled}
        onChange={(next) =>
          update((d) => {
            d.widgets.quickReply.enabled = next;
          })
        }
      />
      <FieldRow label="Title">
        <TextInput
          value={config.widgets.quickReply.title}
          onChange={(v) => update((d) => { d.widgets.quickReply.title = v; })}
        />
      </FieldRow>
      <FieldRow label="Quick Reply Button">
        <TextInput
          value={config.widgets.quickReply.quickReplyButtonLabel}
          onChange={(v) => update((d) => { d.widgets.quickReply.quickReplyButtonLabel = v; })}
        />
      </FieldRow>
      <FieldRow label="Reply Button">
        <TextInput
          value={config.widgets.quickReply.replyButtonLabel}
          onChange={(v) => update((d) => { d.widgets.quickReply.replyButtonLabel = v; })}
        />
      </FieldRow>
      <FieldRow label="Empty Title">
        <TextInput
          value={config.widgets.quickReply.emptyTitle}
          onChange={(v) => update((d) => { d.widgets.quickReply.emptyTitle = v; })}
        />
      </FieldRow>
      <FieldRow label="Empty Subtitle">
        <TextInput
          value={config.widgets.quickReply.emptySubtitle}
          onChange={(v) => update((d) => { d.widgets.quickReply.emptySubtitle = v; })}
        />
      </FieldRow>
      <FieldRow label="Inbox Route">
        <TextInput
          mono
          value={config.widgets.quickReply.inboxRoute}
          onChange={(v) => update((d) => { d.widgets.quickReply.inboxRoute = v; })}
        />
      </FieldRow>
      <FieldRow label="Background Color">
        <ColorField
          value={config.widgets.quickReply.bgColor}
          onChange={(v) => update((d) => { d.widgets.quickReply.bgColor = v; })}
          placeholder="Default"
        />
      </FieldRow>
      <FieldRow label="Title Color">
        <ColorField
          value={config.widgets.quickReply.titleColor}
          onChange={(v) => update((d) => { d.widgets.quickReply.titleColor = v; })}
          placeholder="Default"
        />
      </FieldRow>
      <ToggleRow
        label="Show Second Chat Row"
        checked={config.widgets.quickReply.showSecondRow}
        onChange={(next) =>
          update((d) => {
            d.widgets.quickReply.showSecondRow = next;
          })
        }
      />
    </SectionBlock>

    <SectionBlock title="Reels Mini Widget">
      <ToggleRow
        label="Enabled"
        checked={config.widgets.reels.enabled}
        onChange={(next) => update((d) => { d.widgets.reels.enabled = next; })}
      />
      <FieldRow label="Title">
        <TextInput
          value={config.widgets.reels.title}
          onChange={(v) => update((d) => { d.widgets.reels.title = v; })}
        />
      </FieldRow>
      <FieldRow label="Empty Title">
        <TextInput
          value={config.widgets.reels.emptyTitle}
          onChange={(v) => update((d) => { d.widgets.reels.emptyTitle = v; })}
        />
      </FieldRow>
      <FieldRow label="Empty Subtitle">
        <TextInput
          value={config.widgets.reels.emptySubtitle}
          onChange={(v) => update((d) => { d.widgets.reels.emptySubtitle = v; })}
        />
      </FieldRow>
      <FieldRow label="Reels Route">
        <TextInput
          mono
          value={config.widgets.reels.reelsRoute}
          onChange={(v) => update((d) => { d.widgets.reels.reelsRoute = v; })}
        />
      </FieldRow>
      <FieldRow label="Background Color">
        <ColorField
          value={config.widgets.reels.bgColor}
          onChange={(v) => update((d) => { d.widgets.reels.bgColor = v; })}
          placeholder="Default"
        />
      </FieldRow>
      <FieldRow label="Author Color">
        <ColorField
          value={config.widgets.reels.authorColor}
          onChange={(v) => update((d) => { d.widgets.reels.authorColor = v; })}
          placeholder="Default"
        />
      </FieldRow>
      <ToggleRow
        label="Show Prev / Next Buttons"
        checked={config.widgets.reels.showNavButtons}
        onChange={(next) => update((d) => { d.widgets.reels.showNavButtons = next; })}
      />
    </SectionBlock>

    <SectionBlock title="Profile & Shortcuts Widget">
      <ToggleRow
        label="Enabled"
        checked={config.widgets.profile.enabled}
        onChange={(next) => update((d) => { d.widgets.profile.enabled = next; })}
      />
      <FieldRow label="Signed-Out Title">
        <TextInput
          value={config.widgets.profile.signedOutTitle}
          onChange={(v) => update((d) => { d.widgets.profile.signedOutTitle = v; })}
        />
      </FieldRow>
      <FieldRow label="Signed-Out Subtitle">
        <TextInput
          value={config.widgets.profile.signedOutSubtitle}
          onChange={(v) => update((d) => { d.widgets.profile.signedOutSubtitle = v; })}
        />
      </FieldRow>
      <FieldRow label="Signed-Out Bio">
        <TextInput
          value={config.widgets.profile.signedOutBio}
          onChange={(v) => update((d) => { d.widgets.profile.signedOutBio = v; })}
        />
      </FieldRow>
      <FieldRow label="Background Color">
        <ColorField
          value={config.widgets.profile.bgColor}
          onChange={(v) => update((d) => { d.widgets.profile.bgColor = v; })}
          placeholder="Default"
        />
      </FieldRow>
      <FieldRow label="4 Shortcut Buttons">
        <div className="space-y-2">
          {config.widgets.profile.shortcuts.map((sc, idx) => (
            <div key={idx} className="grid grid-cols-2 gap-2">
              <TextInput
                value={sc.label}
                placeholder="Label"
                onChange={(val) =>
                  update((d) => {
                    d.widgets.profile.shortcuts[idx].label = val;
                  })
                }
              />
              <TextInput
                mono
                value={sc.route}
                placeholder="/route"
                onChange={(val) =>
                  update((d) => {
                    d.widgets.profile.shortcuts[idx].route = val;
                  })
                }
              />
            </div>
          ))}
        </div>
      </FieldRow>
    </SectionBlock>

    <SectionBlock title="Islamic Home-Screen Widget">
      <ToggleRow
        label="Enabled"
        checked={config.widgets.islamic.enabled}
        onChange={(next) => update((d) => { d.widgets.islamic.enabled = next; })}
      />
      <FieldRow label="Launch Route">
        <TextInput
          mono
          value={config.widgets.islamic.route}
          onChange={(v) => update((d) => { d.widgets.islamic.route = v; })}
        />
      </FieldRow>
      <FieldRow label="Background Color">
        <ColorField
          value={config.widgets.islamic.bgColor}
          onChange={(v) => update((d) => { d.widgets.islamic.bgColor = v; })}
          placeholder="Default"
        />
      </FieldRow>
      <FieldRow label="Accent Color">
        <ColorField
          value={config.widgets.islamic.accentColor}
          onChange={(v) => update((d) => { d.widgets.islamic.accentColor = v; })}
          placeholder="Default"
        />
      </FieldRow>
      <div className="flex justify-end pt-1">
        <button
          type="button"
          onClick={() =>
            update((d) => {
              if (!d.ads.hiddenBannerRoutes.includes('/islamic')) {
                d.ads.hiddenBannerRoutes = [...d.ads.hiddenBannerRoutes, '/islamic'];
              }
              if (!d.ads.pausedAdRoutes.includes('/islamic')) {
                d.ads.pausedAdRoutes = [...d.ads.pausedAdRoutes, '/islamic'];
              }
              d.ads.disableWidgetAds = true;
            })
          }
          className="inline-flex items-center gap-1.5 text-[12px] font-medium text-emerald-700 dark:text-emerald-400 hover:underline"
        >
          Ensure Islamic page & widgets stay ad-free
        </button>
      </div>
    </SectionBlock>
  </div>
);
