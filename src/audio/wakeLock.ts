/**
 * Wraps Screen Wake Lock API so the display stays awake while playing guitar.
 * Gracefully degrades to a no-op in browsers/webviews that lack wakeLock support.
 */
interface WakeLockSentinelLike {
  released: boolean;
  release: () => Promise<void>;
  addEventListener?: (type: 'release', listener: () => void) => void;
}

interface NavigatorWithWakeLock {
  wakeLock?: {
    request: (type: 'screen') => Promise<WakeLockSentinelLike>;
  };
}

export class ScreenWakeLockController {
  private sentinel: WakeLockSentinelLike | null = null;
  private wanted = false;
  private boundVisibilityHandler: (() => void) | null = null;

  private ensureVisibilityListener(): void {
    if (this.boundVisibilityHandler || typeof document === 'undefined') return;
    this.boundVisibilityHandler = () => {
      if (this.wanted && document.visibilityState === 'visible') {
        void this.acquireInternal();
      }
    };
    document.addEventListener('visibilitychange', this.boundVisibilityHandler);
  }

  private removeVisibilityListener(): void {
    if (!this.boundVisibilityHandler || typeof document === 'undefined') return;
    document.removeEventListener('visibilitychange', this.boundVisibilityHandler);
    this.boundVisibilityHandler = null;
  }

  private async acquireInternal(): Promise<void> {
    if (typeof navigator === 'undefined') return;
    const nav = navigator as unknown as NavigatorWithWakeLock;
    if (!nav.wakeLock?.request) return;
    if (this.sentinel && !this.sentinel.released) return;

    try {
      const sentinel = await nav.wakeLock.request('screen');
      this.sentinel = sentinel;
      sentinel.addEventListener?.('release', () => {
        if (this.sentinel === sentinel) {
          this.sentinel = null;
        }
      });
    } catch {
      // Ignore permission or power-saver denials cleanly.
    }
  }

  async acquire(): Promise<void> {
    this.wanted = true;
    this.ensureVisibilityListener();
    await this.acquireInternal();
  }

  async release(): Promise<void> {
    this.wanted = false;
    this.removeVisibilityListener();
    if (this.sentinel) {
      const s = this.sentinel;
      this.sentinel = null;
      await s.release().catch(() => undefined);
    }
  }

  isHeld(): boolean {
    return Boolean(this.sentinel && !this.sentinel.released);
  }
}
