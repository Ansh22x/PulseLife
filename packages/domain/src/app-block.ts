export interface BlockPreset {
  id: string;
  label: string;
  packages: string[];
  callingWarning?: string;
}

export const APP_BLOCK_PRESETS: BlockPreset[] = [
  { id: 'instagram', label: 'Instagram', packages: ['com.instagram.android'] },
  {
    id: 'whatsapp',
    label: 'WhatsApp',
    packages: ['com.whatsapp', 'com.whatsapp.w4b'],
    callingWarning: 'Blocking WhatsApp also blocks WhatsApp voice and video call screens.',
  },
  {
    id: 'telegram',
    label: 'Telegram',
    packages: ['org.telegram.messenger', 'org.telegram.messenger.web'],
    callingWarning: 'Blocking Telegram also blocks Telegram voice and video call screens.',
  },
  { id: 'twitter', label: 'X / Twitter', packages: ['com.twitter.android'] },
  { id: 'facebook', label: 'Facebook', packages: ['com.facebook.katana', 'com.facebook.orca'] },
  { id: 'snapchat', label: 'Snapchat', packages: ['com.snapchat.android'] },
  { id: 'youtube', label: 'YouTube', packages: ['com.google.android.youtube'] },
  { id: 'reddit', label: 'Reddit', packages: ['com.reddit.frontpage'] },
  { id: 'netflix', label: 'Netflix', packages: ['com.netflix.mediaclient'] },
];

export const NEVER_BLOCK_PACKAGES = new Set<string>([
  'ai.pulselife.app',
  'com.android.systemui',
  'com.android.settings',
  'com.android.dialer',
  'com.google.android.dialer',
  'com.samsung.android.dialer',
  'com.samsung.android.incallui',
  'com.android.incallui',
  'com.android.phone',
  'com.android.server.telecom',
  'com.android.emergency',
  'com.google.android.apps.nexuslauncher',
  'com.sec.android.app.launcher',
  'com.miui.home',
  'com.oppo.launcher',
  'com.oneplus.launcher',
  'com.android.launcher3',
]);

export function isNeverBlockPackage(packageName: string): boolean {
  const pkg = packageName.trim().toLowerCase();
  if (!pkg) return true;
  if (NEVER_BLOCK_PACKAGES.has(pkg)) return true;
  if (pkg.includes('incallui') || pkg.includes('telecom') || pkg.includes('emergency')) return true;
  return false;
}

export function filterBlockablePackages(packages: string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of packages) {
    const pkg = raw.trim();
    if (!pkg || seen.has(pkg) || isNeverBlockPackage(pkg)) continue;
    seen.add(pkg);
    out.push(pkg);
  }
  return out;
}

export const EMERGENCY_WAIT_SECONDS = 30;
export const EMERGENCY_ALLOW_MINUTES = 5;

export function isEmergencyAllowActive(
  allowedPkg: string | null,
  allowedUntilIso: string | null,
  packageName: string,
  nowMs: number = Date.now()
): boolean {
  if (!allowedPkg || !allowedUntilIso) return false;
  if (allowedPkg !== packageName) return false;
  const untilMs = Date.parse(allowedUntilIso);
  return Number.isFinite(untilMs) && nowMs < untilMs;
}
