// PWA auto-update: register the service worker, detect a waiting new
// version, and let the user apply it from the in-app banner.
//
// Flow: a newly deployed sw.js installs but stays *waiting* (sw.js no
// longer calls skipWaiting() on install) while the old version controls
// the page. We surface that as "update available". Tapping "Update now"
// posts SKIP_WAITING to the waiting worker; it activates, claims clients,
// `controllerchange` fires, and we reload exactly once onto the new
// version — no reinstall, local data and offline maps untouched.
//
// Reload-loop safety: we only reload after the user tapped Update now
// (never on first install or when another tab applied the update), and a
// one-shot guard makes repeat controllerchange events no-ops.

export interface PwaUpdateHandle {
  /** Post SKIP_WAITING to the waiting worker; reloads once it controls. */
  applyUpdate: () => void;
  /** Remove listeners/timers (component unmount). */
  dispose: () => void;
}

export interface PwaUpdateOptions {
  onUpdateAvailable: () => void;
  /** Injectable for tests; defaults to window.location.reload(). */
  reload?: () => void;
  /** Injectable for tests; defaults to navigator.serviceWorker. */
  serviceWorker?: ServiceWorkerContainer;
  /** Registration only happens in production builds (dev has no SW). */
  isProd?: boolean;
  /** How often to ask the browser to check for a new sw.js. 0 disables. */
  checkIntervalMs?: number;
}

const DEFAULT_CHECK_INTERVAL_MS = 60 * 60 * 1000; // hourly while open
// If controllerchange somehow never arrives after SKIP_WAITING (e.g. the
// waiting worker was already replaced), reload anyway so the user is not
// stuck on "Updating…". The one-shot guard still prevents any loop; if
// the update is still waiting after that reload, the banner reappears
// and the user can tap again.
const RELOAD_FALLBACK_MS = 4000;

export function registerPwaUpdate(options: PwaUpdateOptions): PwaUpdateHandle {
  const noop: PwaUpdateHandle = { applyUpdate: () => {}, dispose: () => {} };
  const isProd = options.isProd ?? import.meta.env.PROD;
  const sw =
    options.serviceWorker ??
    (typeof navigator !== 'undefined' && 'serviceWorker' in navigator
      ? navigator.serviceWorker
      : undefined);
  if (!isProd || !sw) return noop;

  const reload =
    options.reload ??
    (() => {
      if (typeof window !== 'undefined') window.location.reload();
    });

  let disposed = false;
  let registration: ServiceWorkerRegistration | null = null;
  let waitingWorker: ServiceWorker | null = null;
  let updateRequested = false;
  let reloading = false;
  let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
  let checkTimer: ReturnType<typeof setInterval> | null = null;

  const reloadOnce = () => {
    if (reloading || disposed) return;
    reloading = true;
    if (fallbackTimer !== null) clearTimeout(fallbackTimer);
    reload();
  };

  const onControllerChange = () => {
    // Only the tab where the user tapped "Update now" reloads. First
    // install (clients.claim) and updates applied in another tab must
    // not yank this page — e.g. mid-incident — out from under the user.
    if (updateRequested) reloadOnce();
  };

  const notifyUpdateAvailable = (worker: ServiceWorker) => {
    if (disposed) return;
    waitingWorker = worker;
    options.onUpdateAvailable();
  };

  const onUpdateFound = () => {
    const installing = registration?.installing;
    if (!installing) return;
    installing.addEventListener('statechange', () => {
      // 'installed' + an existing controller = a new version is waiting
      // behind the current one. Without a controller this is the first
      // install, which activates on its own — no banner.
      if (installing.state === 'installed' && sw.controller) {
        notifyUpdateAvailable(registration?.waiting ?? installing);
      }
    });
  };

  const checkForUpdate = () => {
    // Offline / transient failures are fine: the next check retries.
    registration?.update().catch(() => {});
  };

  const onVisibilityChange = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      checkForUpdate();
    }
  };

  sw.addEventListener('controllerchange', onControllerChange);
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibilityChange);
  }

  // updateViaCache:'none' so update checks always fetch sw.js fresh
  // instead of trusting an HTTP-cached copy.
  sw.register('/sw.js', { updateViaCache: 'none' })
    .then((reg) => {
      if (disposed) return;
      registration = reg;
      // An update downloaded on a previous visit may already be waiting.
      if (reg.waiting && sw.controller) notifyUpdateAvailable(reg.waiting);
      reg.addEventListener('updatefound', onUpdateFound);
      checkForUpdate();
      const interval = options.checkIntervalMs ?? DEFAULT_CHECK_INTERVAL_MS;
      if (interval > 0) checkTimer = setInterval(checkForUpdate, interval);
    })
    .catch(() => {
      /* SW unsupported/blocked: app still works online, just no offline/update UX */
    });

  return {
    applyUpdate: () => {
      if (disposed || reloading) return;
      updateRequested = true;
      const worker = waitingWorker ?? registration?.waiting ?? null;
      if (worker && worker.state !== 'activated' && worker.state !== 'redundant') {
        worker.postMessage({ type: 'SKIP_WAITING' });
        // controllerchange normally reloads us; this is only a fallback.
        fallbackTimer = setTimeout(reloadOnce, RELOAD_FALLBACK_MS);
      } else {
        // Nothing waiting (already activated, e.g. from another tab):
        // a plain reload lands on the new version.
        reloadOnce();
      }
    },
    dispose: () => {
      disposed = true;
      sw.removeEventListener('controllerchange', onControllerChange);
      registration?.removeEventListener('updatefound', onUpdateFound);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
      if (checkTimer !== null) clearInterval(checkTimer);
      if (fallbackTimer !== null) clearTimeout(fallbackTimer);
    },
  };
}
