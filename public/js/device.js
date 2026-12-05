// Lightweight client-side device mode detector (zero dependencies)
// Sets document.documentElement.dataset.device = 'mobile' | 'desktop'
// Supports ?view=mobile or ?view=desktop override for easy testing on any screen.

const MOBILE_BREAKPOINT = 820;
const MOBILE_UA_RE = /Android|iPhone|iPod|BlackBerry|IEMobile|Opera Mini|Mobile/i;

function computeDeviceMode() {
  try {
    const forced = new URLSearchParams(window.location.search).get('view');
    if (forced === 'mobile' || forced === 'desktop') return forced;
  } catch {
    // ignore URL parse errors
  }
  const narrow = window.innerWidth <= MOBILE_BREAKPOINT;
  const coarseTouch =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches &&
    window.innerWidth <= 960;
  const mobileUa = MOBILE_UA_RE.test(navigator.userAgent || '') && window.innerWidth <= 1024;
  return narrow || coarseTouch || mobileUa ? 'mobile' : 'desktop';
}

const listeners = new Set();
let currentMode = computeDeviceMode();
document.documentElement.dataset.device = currentMode;

function applyMode() {
  const next = computeDeviceMode();
  if (next !== currentMode) {
    currentMode = next;
    document.documentElement.dataset.device = currentMode;
    for (const cb of listeners) {
      try { cb(currentMode); } catch {}
    }
  }
}

window.addEventListener('resize', applyMode, { passive: true });
window.addEventListener('orientationchange', applyMode, { passive: true });

export function getDeviceMode() {
  return currentMode;
}

export function isMobileDevice() {
  return currentMode === 'mobile';
}

export function onDeviceModeChange(callback) {
  listeners.add(callback);
  return () => listeners.delete(callback);
}
