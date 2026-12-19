import { describe, it, expect, vi } from 'vitest';
import { registerPwaUpdate } from './pwaUpdate';
import { APP_VERSION } from './version';

// Minimal fakes for the ServiceWorker APIs registerPwaUpdate touches.
class FakeWorker extends EventTarget {
  state = 'installed';
  postMessage = vi.fn();
}
class FakeRegistration extends EventTarget {
  waiting: FakeWorker | null = null;
  installing: FakeWorker | null = null;
  update = vi.fn(() => Promise.resolve());
}
class FakeContainer extends EventTarget {
  controller: FakeWorker | null = null;
  registration: FakeRegistration;
  register = vi.fn((_url: string, _opts?: unknown) =>
    Promise.resolve(this.registration),
  );
  constructor(registration: FakeRegistration) {
    super();
    this.registration = registration;
  }
}

const tick = () => new Promise((r) => setTimeout(r, 0));

function setup({ controlled = true } = {}) {
  const registration = new FakeRegistration();
  const container = new FakeContainer(registration);
  if (controlled) container.controller = new FakeWorker();
  const onUpdateAvailable = vi.fn();
  const reload = vi.fn();
  const handle = registerPwaUpdate({
    onUpdateAvailable,
    reload,
    serviceWorker: container as unknown as ServiceWorkerContainer,
    isProd: true,
    checkIntervalMs: 0,
  });
  return { registration, container, onUpdateAvailable, reload, handle };
}

describe('registerPwaUpdate', () => {
  it('exports the current app version', () => {
    expect(APP_VERSION).toBe('1.1.1');
  });

  it('registers /sw.js bypassing the HTTP cache', async () => {
    const { container, handle } = setup();
    await tick();
    expect(container.register).toHaveBeenCalledWith('/sw.js', {
      updateViaCache: 'none',
    });
    handle.dispose();
  });

  it('surfaces an already-waiting worker, posts SKIP_WAITING, reloads once', async () => {
    const { registration, container, onUpdateAvailable, reload, handle } =
      setup();
    const waiting = new FakeWorker();
    registration.waiting = waiting;
    await tick();
    expect(onUpdateAvailable).toHaveBeenCalledTimes(1);

    // controllerchange before the user taps must not reload (no loop,
    // no surprise reload mid-incident).
    container.dispatchEvent(new Event('controllerchange'));
    expect(reload).not.toHaveBeenCalled();

    handle.applyUpdate();
    expect(waiting.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
    expect(reload).not.toHaveBeenCalled(); // waits for the new controller

    container.dispatchEvent(new Event('controllerchange'));
    container.dispatchEvent(new Event('controllerchange'));
    expect(reload).toHaveBeenCalledTimes(1); // exactly once
    handle.dispose();
  });

  it('detects an update via updatefound + statechange to installed', async () => {
    const { registration, onUpdateAvailable, reload, handle } = setup();
    await tick();
    expect(onUpdateAvailable).not.toHaveBeenCalled();

    const installing = new FakeWorker();
    installing.state = 'installing';
    registration.installing = installing;
    registration.dispatchEvent(new Event('updatefound'));
    installing.state = 'installed';
    registration.waiting = installing;
    installing.dispatchEvent(new Event('statechange'));

    expect(onUpdateAvailable).toHaveBeenCalledTimes(1);
    handle.applyUpdate();
    expect(installing.postMessage).toHaveBeenCalledWith({
      type: 'SKIP_WAITING',
    });
    expect(reload).not.toHaveBeenCalled();
    handle.dispose();
  });

  it('does not show the banner on first install (no controller yet)', async () => {
    const { registration, onUpdateAvailable, handle } = setup({
      controlled: false,
    });
    registration.waiting = new FakeWorker();
    await tick();
    const installing = new FakeWorker();
    registration.installing = installing;
    registration.dispatchEvent(new Event('updatefound'));
    installing.dispatchEvent(new Event('statechange'));
    expect(onUpdateAvailable).not.toHaveBeenCalled();
    handle.dispose();
  });

  it('reloads directly when nothing is waiting (already activated)', async () => {
    const { reload, handle } = setup();
    await tick();
    handle.applyUpdate();
    handle.applyUpdate();
    expect(reload).toHaveBeenCalledTimes(1);
    handle.dispose();
  });

  it('does not register outside production', async () => {
    const registration = new FakeRegistration();
    const container = new FakeContainer(registration);
    const handle = registerPwaUpdate({
      onUpdateAvailable: vi.fn(),
      serviceWorker: container as unknown as ServiceWorkerContainer,
      isProd: false,
      checkIntervalMs: 0,
    });
    await tick();
    expect(container.register).not.toHaveBeenCalled();
    handle.dispose();
  });
});
