export const PWA_INSTALL_STORAGE_KEYS = {
  completed: 'calflow_pwa_install_completed',
  dismissedAt: 'calflow_pwa_install_dismissed_at',
} as const;

export const PWA_INSTALL_DISMISS_COOLDOWN_MS = 24 * 60 * 60 * 1000; // 24 hours
export const PWA_INSTALL_DEFAULT_DELAY_MS = 5_000;
export const PWA_INSTALL_REQUEST_EVENT = 'calflow:pwa-install-prompt:request';

export type IosBrowserKind = 'safari' | 'chrome' | 'edge' | 'firefox';

export interface PwaEnvironmentSnapshot {
  userAgent: string;
  platform: string;
  maxTouchPoints: number;
  hasTouch: boolean;
  innerWidth: number;
  matchMediaStandalone: boolean;
  navigatorStandalone: boolean;
}

export interface PwaPlatformInfo {
  isStandalone: boolean;
  isMobile: boolean;
  isIos: boolean;
  iosBrowser: IosBrowserKind;
}

const MOBILE_UA_RE = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i;
const IOS_UA_RE = /iPad|iPhone|iPod/;

const DASHBOARD_NAV_PREFIXES = [
  '/dashboard',
  '/meals',
  '/insights',
  '/connect',
  '/profile',
  '/settings',
  '/weight',
] as const;

const HIDDEN_INSTALL_PREFIXES = [
  '/chat',
  '/offline',
  '/onboarding',
  '/mcp',
] as const;

export function isIosUserAgent(
  userAgent: string,
  platform = '',
  maxTouchPoints = 0,
): boolean {
  return (
    IOS_UA_RE.test(userAgent) ||
    (platform === 'MacIntel' && maxTouchPoints > 1)
  );
}

export function detectPwaPlatform(env: PwaEnvironmentSnapshot): PwaPlatformInfo {
  const isStandalone = Boolean(env.matchMediaStandalone || env.navigatorStandalone);
  const isIos = isIosUserAgent(env.userAgent, env.platform, env.maxTouchPoints);
  const isMobile =
    isIos ||
    MOBILE_UA_RE.test(env.userAgent) ||
    (env.hasTouch && env.innerWidth <= 1024);

  let iosBrowser: IosBrowserKind = 'safari';
  if (isIos) {
    if (/CriOS/i.test(env.userAgent)) {
      iosBrowser = 'chrome';
    } else if (/EdgiOS/i.test(env.userAgent)) {
      iosBrowser = 'edge';
    } else if (/FxiOS/i.test(env.userAgent)) {
      iosBrowser = 'firefox';
    }
  }

  return { isStandalone, isMobile, isIos, iosBrowser };
}

export function readBrowserPwaEnvironment(): PwaEnvironmentSnapshot {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      userAgent: '',
      platform: '',
      maxTouchPoints: 0,
      hasTouch: false,
      innerWidth: 0,
      matchMediaStandalone: false,
      navigatorStandalone: false,
    };
  }

  return {
    userAgent: navigator.userAgent || '',
    platform: navigator.platform || '',
    maxTouchPoints: navigator.maxTouchPoints || 0,
    hasTouch: 'ontouchstart' in window || (navigator.maxTouchPoints || 0) > 0,
    innerWidth: window.innerWidth || 0,
    matchMediaStandalone:
      window.matchMedia?.('(display-mode: standalone)').matches === true,
    navigatorStandalone:
      (navigator as Navigator & { standalone?: boolean }).standalone === true,
  };
}

export function isRouteHiddenForPwaInstall(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  return HIDDEN_INSTALL_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

export function hasDashboardBottomNav(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  return DASHBOARD_NAV_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

export function isPwaDismissCooldownActive(
  dismissedAtRaw: string | null | undefined,
  nowMs: number,
  cooldownMs: number = PWA_INSTALL_DISMISS_COOLDOWN_MS,
): boolean {
  if (!dismissedAtRaw) return false;
  const dismissedAt = Number(dismissedAtRaw);
  if (!Number.isFinite(dismissedAt) || dismissedAt <= 0) return false;
  const elapsed = nowMs - dismissedAt;
  return elapsed >= 0 && elapsed < cooldownMs;
}

export function shouldSchedulePwaInstallPrompt(params: {
  platform: PwaPlatformInfo;
  hasNativePrompt: boolean;
  completedValue: string | null | undefined;
  dismissedAtRaw: string | null | undefined;
  nowMs: number;
  pathname: string | null | undefined;
  ignoreCooldown?: boolean;
}): boolean {
  const {
    platform,
    hasNativePrompt,
    completedValue,
    dismissedAtRaw,
    nowMs,
    pathname,
    ignoreCooldown = false,
  } = params;

  if (platform.isStandalone) return false;
  if (!platform.isMobile) return false;
  if (completedValue === 'true') return false;
  if (isRouteHiddenForPwaInstall(pathname)) return false;
  if (!ignoreCooldown && isPwaDismissCooldownActive(dismissedAtRaw, nowMs)) {
    return false;
  }

  return platform.isIos || hasNativePrompt;
}

export function requestPwaInstallPrompt(delayMs = 0): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent(PWA_INSTALL_REQUEST_EVENT, { detail: { delayMs } }),
  );
}
