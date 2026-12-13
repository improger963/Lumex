import type {
  RealtimeEvent,
  RealtimeStatus,
  RealtimeStatusObservable,
  RealtimeTopic,
  RealtimeTransport,
} from './types';

/**
 * Defers loading `socket.io-client` until the socket transport is actually used.
 *
 * `RealtimeClient` is constructed eagerly during app boot, but the storefront's
 * default realtime path is the in-browser `BroadcastChannel`. Wrapping the
 * Socket.IO adapter in a lazily loaded chunk keeps that library out of the
 * initial bundle for every session that does not opt in via
 * `VITE_REALTIME_TRANSPORT=socketio`.
 */

export interface LazySocketIoOptions {
  /** Backend origin, e.g. `http://localhost:4000`. */
  url: string;
  getToken: () => string | null;
  onResyncRequired?: (topic: RealtimeTopic | null) => void;
  crossTab?: RealtimeTransport;
}

const MAX_QUEUED_PUBLISHES = 100;

export class LazySocketIoTransport implements RealtimeTransport {
  readonly mode = 'websocket' as const;

  private inner: RealtimeTransport | null = null;
  private connecting: Promise<void> | null = null;
  private status: RealtimeStatus = 'offline';

  private readonly statusListeners = new Set<(status: RealtimeStatus) => void>();
  private readonly handlers = new Map<RealtimeTopic, Set<(event: RealtimeEvent) => void>>();
  private readonly queuedPublishes: RealtimeEvent[] = [];

  constructor(private readonly options: LazySocketIoOptions) {}

  readonly status$: RealtimeStatusObservable = {
    get: () => this.status,
    subscribe: (listener) => {
      this.statusListeners.add(listener);
      return () => {
        this.statusListeners.delete(listener);
      };
    },
  };

  async connect(): Promise<void> {
    if (this.inner) {
      await this.inner.connect();
      return;
    }
    if (this.connecting) {
      return this.connecting;
    }
    this.setStatus('connecting');
    this.connecting = this.load();
    await this.connecting;
  }

  disconnect(): void {
    if (this.inner) {
      this.inner.disconnect();
      return;
    }
    this.setStatus('offline');
  }

  async publish(event: RealtimeEvent): Promise<void> {
    if (this.inner) {
      await this.inner.publish(event);
      return;
    }
    if (this.queuedPublishes.length >= MAX_QUEUED_PUBLISHES) {
      this.queuedPublishes.shift();
    }
    this.queuedPublishes.push(event);
  }

  subscribe(topic: RealtimeTopic, handler: (event: RealtimeEvent) => void): () => void {
    if (this.inner) {
      return this.inner.subscribe(topic, handler);
    }

    let set = this.handlers.get(topic);
    if (!set) {
      set = new Set();
      this.handlers.set(topic, set);
    }
    set.add(handler);

    return () => {
      const current = this.handlers.get(topic);
      if (!current) return;
      current.delete(handler);
      if (current.size === 0) {
        this.handlers.delete(topic);
      }
      this.inner?.subscribe(topic, handler)();
    };
  }

  async resync(topic: RealtimeTopic, lastEventId: string | null): Promise<void> {
    if (this.inner) {
      await this.inner.resync?.(topic, lastEventId);
      return;
    }
    this.options.onResyncRequired?.(topic ?? null);
  }

  private async load(): Promise<void> {
    try {
      const { createSocketIoTransport } = await import('./SocketIoTransport');
      const transport = createSocketIoTransport({
        url: this.options.url,
        getToken: this.options.getToken,
        onResyncRequired: this.options.onResyncRequired,
        crossTab: this.options.crossTab,
      });

      // The wrapper mirrors the inner transport's status for its own subscribers.
      transport.status$.subscribe((next) => this.setStatus(next));
      this.inner = transport;

      for (const [topic, set] of this.handlers) {
        for (const handler of set) {
          transport.subscribe(topic, handler);
        }
      }
      for (const event of this.queuedPublishes.splice(0, this.queuedPublishes.length)) {
        void transport.publish(event);
      }

      await transport.connect();
    } catch (error) {
      this.connecting = null;
      this.setStatus('offline');
      console.warn('[lumex] Socket.IO realtime transport unavailable', error);
    }
  }

  private setStatus(next: RealtimeStatus): void {
    if (this.status === next) return;
    this.status = next;
    for (const listener of this.statusListeners) {
      listener(next);
    }
  }
}
