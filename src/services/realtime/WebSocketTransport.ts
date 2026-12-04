import { isWithinMessageSizeLimit } from './permissions';
import {
  MAX_REALTIME_MESSAGE_BYTES,
  type RealtimeEvent,
  type RealtimeStatus,
  type RealtimeStatusObservable,
  type RealtimeTopic,
  type RealtimeTransport,
} from './types';

export interface WebSocketLike {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  addEventListener(type: 'open' | 'close' | 'error' | 'message', listener: (ev: { data?: unknown }) => void): void;
  removeEventListener(type: 'open' | 'close' | 'error' | 'message', listener: (ev: { data?: unknown }) => void): void;
}

export interface WebSocketTransportOptions {
  url: string;
  getAuthToken: () => Promise<string>;
  createSocket?: (url: string) => WebSocketLike;
  baseBackoffMs?: number;
  maxBackoffMs?: number;
  pingIntervalMs?: number;
  pongTimeoutMs?: number;
  maxOfflineQueue?: number;
  onResyncRequired?: (topic: RealtimeTopic | null) => void;
}

const WS_OPEN = 1;

export class WebSocketTransport implements RealtimeTransport {
  readonly mode = 'websocket' as const;
  private readonly url: string;
  private readonly getAuthToken: () => Promise<string>;
  private readonly createSocket: (url: string) => WebSocketLike;
  private readonly baseBackoffMs: number;
  private readonly maxBackoffMs: number;
  private readonly pingIntervalMs: number;
  private readonly pongTimeoutMs: number;
  private readonly maxOfflineQueue: number;
  private readonly onResyncRequired?: (topic: RealtimeTopic | null) => void;

  private ws: WebSocketLike | null = null;
  private status: RealtimeStatus = 'offline';
  private readonly statusListeners = new Set<(status: RealtimeStatus) => void>();
  private readonly topicHandlers = new Map<
    RealtimeTopic,
    Set<(event: RealtimeEvent) => void>
  >();
  private readonly lastEventIdByTopic = new Map<RealtimeTopic, string>();
  private readonly offlineQueue: RealtimeEvent[] = [];

  private shouldStayConnected = false;
  private authenticated = false;
  private reconnectAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private pongTimer: ReturnType<typeof setTimeout> | null = null;
  private onOnlineBound: (() => void) | null = null;
  private onOfflineBound: (() => void) | null = null;

  constructor(options: WebSocketTransportOptions) {
    this.url = options.url;
    this.getAuthToken = options.getAuthToken;
    this.createSocket =
      options.createSocket ??
      ((wsUrl: string) => new WebSocket(wsUrl) as unknown as WebSocketLike);
    this.baseBackoffMs = options.baseBackoffMs ?? 500;
    this.maxBackoffMs = options.maxBackoffMs ?? 30_000;
    this.pingIntervalMs = options.pingIntervalMs ?? 25_000;
    this.pongTimeoutMs = options.pongTimeoutMs ?? 10_000;
    this.maxOfflineQueue = options.maxOfflineQueue ?? 200;
    this.onResyncRequired = options.onResyncRequired;
  }

  readonly status$: RealtimeStatusObservable = {
    get: () => this.status,
    subscribe: (listener) => {
      this.statusListeners.add(listener);
      return () => {
        this.statusListeners.delete(listener);
      };
    },
  };

  getOfflineQueueLength(): number {
    return this.offlineQueue.length;
  }

  private setStatus(next: RealtimeStatus): void {
    if (this.status === next) return;
    this.status = next;
    for (const listener of this.statusListeners) {
      listener(next);
    }
  }

  private clearTimers(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.pongTimer) {
      clearTimeout(this.pongTimer);
      this.pongTimer = null;
    }
  }

  private sendFrame(frame: unknown): boolean {
    if (!this.ws || this.ws.readyState !== WS_OPEN) {
      return false;
    }
    const serialized = JSON.stringify(frame);
    if (!isWithinMessageSizeLimit(serialized, MAX_REALTIME_MESSAGE_BYTES)) {
      throw new Error(
        `Realtime WebSocket payload exceeds ${MAX_REALTIME_MESSAGE_BYTES} bytes`,
      );
    }
    this.ws.send(serialized);
    return true;
  }

  private startHeartbeat(): void {
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = setInterval(() => {
      if (!this.ws || this.ws.readyState !== WS_OPEN) return;
      try {
        this.sendFrame({ op: 'ping', ts: Date.now() });
      } catch {
        return;
      }
      if (this.pongTimer) clearTimeout(this.pongTimer);
      this.pongTimer = setTimeout(() => {
        // Server heartbeat timed out -> close socket to trigger reconnect
        if (this.ws) {
          try {
            this.ws.close(4000, 'Heartbeat timeout');
          } catch {
            // ignore close errors
          }
        }
      }, this.pongTimeoutMs);
    }, this.pingIntervalMs);
  }

  private flushOfflineQueue(): void {
    if (!this.authenticated || this.status !== 'online') return;
    while (this.offlineQueue.length > 0) {
      const nextEvent = this.offlineQueue[0];
      try {
        const sent = this.sendFrame({ op: 'publish', event: nextEvent });
        if (!sent) break;
        this.offlineQueue.shift();
      } catch {
        // Drop malformed/oversize queued frame so queue does not wedge
        this.offlineQueue.shift();
      }
    }
  }

  private syncSubscribedTopics(): void {
    if (!this.authenticated) return;
    for (const topic of this.topicHandlers.keys()) {
      const lastEventId = this.lastEventIdByTopic.get(topic) ?? null;
      try {
        this.sendFrame({
          op: 'subscribe',
          topic,
          ...(lastEventId ? { lastEventId } : {}),
        });
      } catch {
        // ignore send errors on closed socket
      }
    }
  }

  private scheduleReconnect(): void {
    if (!this.shouldStayConnected) return;
    if (this.reconnectTimer) return;
    const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
    this.setStatus(isOnline ? 'reconnecting' : 'offline');

    const expDelay = Math.min(
      this.maxBackoffMs,
      this.baseBackoffMs * 2 ** Math.min(this.reconnectAttempt, 10),
    );
    const jitter = Math.floor(Math.random() * 300);
    this.reconnectAttempt += 1;

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.shouldStayConnected) {
        void this.openSocket();
      }
    }, expDelay + jitter);
  }

  private async openSocket(): Promise<void> {
    if (!this.shouldStayConnected) return;
    if (this.ws && this.ws.readyState === WS_OPEN) return;

    this.authenticated = false;
    this.setStatus(this.reconnectAttempt > 0 ? 'reconnecting' : 'connecting');

    let token = '';
    try {
      token = await this.getAuthToken();
    } catch {
      token = '';
    }

    if (!this.shouldStayConnected) return;

    let socket: WebSocketLike;
    try {
      const sep = this.url.includes('?') ? '&' : '?';
      const targetUrl = token
        ? `${this.url}${sep}token=${encodeURIComponent(token)}`
        : this.url;
      socket = this.createSocket(targetUrl);
    } catch {
      this.scheduleReconnect();
      return;
    }

    this.ws = socket;

    const handleOpen = () => {
      if (this.ws !== socket) return;
      try {
        this.sendFrame({ op: 'auth', token });
      } catch {
        // ignore auth frame failure
      }
      this.startHeartbeat();
    };

    const handleMessage = (ev: { data?: unknown }) => {
      if (this.ws !== socket || typeof ev.data !== 'string') return;
      if (!isWithinMessageSizeLimit(ev.data, MAX_REALTIME_MESSAGE_BYTES)) {
        return;
      }
      let frame: Record<string, unknown>;
      try {
        frame = JSON.parse(ev.data) as Record<string, unknown>;
      } catch {
        return;
      }

      const op = frame.op;
      if (op === 'pong') {
        if (this.pongTimer) {
          clearTimeout(this.pongTimer);
          this.pongTimer = null;
        }
        return;
      }

      if (op === 'auth_ok') {
        this.authenticated = true;
        this.reconnectAttempt = 0;
        this.setStatus('online');
        this.syncSubscribedTopics();
        this.flushOfflineQueue();
        return;
      }

      if (op === 'resync_required') {
        const topic =
          typeof frame.topic === 'string'
            ? (frame.topic as RealtimeTopic)
            : null;
        this.onResyncRequired?.(topic);
        return;
      }

      if (op === 'event' && frame.event && typeof frame.event === 'object') {
        const event = frame.event as RealtimeEvent;
        this.lastEventIdByTopic.set(event.topic, event.id);
        const handlers = this.topicHandlers.get(event.topic);
        if (handlers) {
          for (const handler of handlers) {
            handler(event);
          }
        }
      }
    };

    const handleClose = () => {
      if (this.ws !== socket) return;
      this.ws = null;
      this.authenticated = false;
      if (this.pingTimer) {
        clearInterval(this.pingTimer);
        this.pingTimer = null;
      }
      if (this.pongTimer) {
        clearTimeout(this.pongTimer);
        this.pongTimer = null;
      }
      if (this.shouldStayConnected) {
        this.scheduleReconnect();
      } else {
        this.setStatus('offline');
      }
    };

    socket.addEventListener('open', handleOpen);
    socket.addEventListener('message', handleMessage);
    socket.addEventListener('close', handleClose);
    socket.addEventListener('error', handleClose);
  }

  async connect(): Promise<void> {
    if (this.shouldStayConnected) return;
    this.shouldStayConnected = true;

    if (typeof window !== 'undefined') {
      this.onOnlineBound = () => {
        if (this.shouldStayConnected && this.status !== 'online') {
          this.reconnectAttempt = 0;
          this.clearTimers();
          void this.openSocket();
        }
      };
      this.onOfflineBound = () => {
        this.setStatus('offline');
      };
      window.addEventListener('online', this.onOnlineBound);
      window.addEventListener('offline', this.onOfflineBound);
    }

    await this.openSocket();
  }

  disconnect(): void {
    this.shouldStayConnected = false;
    this.authenticated = false;
    this.clearTimers();

    if (typeof window !== 'undefined') {
      if (this.onOnlineBound) {
        window.removeEventListener('online', this.onOnlineBound);
        this.onOnlineBound = null;
      }
      if (this.onOfflineBound) {
        window.removeEventListener('offline', this.onOfflineBound);
        this.onOfflineBound = null;
      }
    }

    if (this.ws) {
      const target = this.ws;
      this.ws = null;
      try {
        target.close(1000, 'Client disconnect');
      } catch {
        // ignore close failure
      }
    }
    this.setStatus('offline');
  }

  async publish(event: RealtimeEvent): Promise<void> {
    if (!isWithinMessageSizeLimit(event, MAX_REALTIME_MESSAGE_BYTES)) {
      throw new Error(
        `Realtime message exceeds ${MAX_REALTIME_MESSAGE_BYTES} byte limit`,
      );
    }

    if (this.authenticated && this.status === 'online') {
      try {
        if (this.sendFrame({ op: 'publish', event })) {
          return;
        }
      } catch {
        // Fall through to queue when send fails
      }
    }

    if (this.offlineQueue.length >= this.maxOfflineQueue) {
      this.offlineQueue.shift();
    }
    this.offlineQueue.push(event);
  }

  subscribe(
    topic: RealtimeTopic,
    handler: (event: RealtimeEvent) => void,
  ): () => void {
    let set = this.topicHandlers.get(topic);
    const isFirstForTopic = !set || set.size === 0;
    if (!set) {
      set = new Set();
      this.topicHandlers.set(topic, set);
    }
    set.add(handler);

    if (isFirstForTopic && this.authenticated && this.status === 'online') {
      try {
        const lastEventId = this.lastEventIdByTopic.get(topic) ?? null;
        this.sendFrame({
          op: 'subscribe',
          topic,
          ...(lastEventId ? { lastEventId } : {}),
        });
      } catch {
        // ignore send errors
      }
    }

    return () => {
      const current = this.topicHandlers.get(topic);
      if (!current) return;
      current.delete(handler);
      if (current.size === 0) {
        this.topicHandlers.delete(topic);
        if (this.authenticated && this.status === 'online') {
          try {
            this.sendFrame({ op: 'unsubscribe', topic });
          } catch {
            // ignore send errors
          }
        }
      }
    };
  }

  async resync(
    topic: RealtimeTopic,
    lastEventId: string | null,
  ): Promise<void> {
    if (!this.authenticated || this.status !== 'online') return;
    try {
      this.sendFrame({
        op: 'resync',
        topic,
        ...(lastEventId ? { lastEventId } : {}),
      });
    } catch {
      this.onResyncRequired?.(topic);
    }
  }
}
