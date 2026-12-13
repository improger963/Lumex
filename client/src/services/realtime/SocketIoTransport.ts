import { io, type Socket } from 'socket.io-client';
import { isBackendAuthMode } from '../http/client';
import {
  MAX_REALTIME_MESSAGE_BYTES,
  type RealtimeEvent,
  type RealtimeStatus,
  type RealtimeStatusObservable,
  type RealtimeTopic,
  type RealtimeTransport,
} from './types';

/**
 * Socket.IO transport for the LUMEX backend realtime gateway
 * (`server/src/modules/realtime/realtime.gateway.ts`).
 *
 * Wire differences from the storefront's own raw-WebSocket relay are absorbed
 * here, so `RealtimeClient` keeps working unchanged:
 *
 * - server → client: `event` carries `RealtimeEnvelope { id, topic, type, at,
 *   payload, actor? }`. It is converted into the storefront `RealtimeEvent`
 *   (`ts` from `at`, monotonic `serverSeq` per topic, `entityIds` /
 *   `changedFields` / `version` lifted out of `payload`).
 * - client → server: `subscribe { topics: [topic] }` instead of one topic per
 *   frame; the server answers with `subscribed { topics, denied }`.
 * - publish: the gateway has no client-authored broadcast op (domain events are
 *   produced server-side), so `publish` is delegated to the cross-tab channel.
 *   That keeps local mock mutations syncing between tabs while a socket is open.
 */

interface ServerEnvelope {
  id?: string;
  topic?: string;
  type?: string;
  at?: string;
  payload?: Record<string, unknown>;
  actor?: { id?: string; role?: string; name?: string };
}

export interface SocketIoTransportOptions {
  /** Origin of the backend, e.g. `http://localhost:4000`. */
  url: string;
  /** Socket.IO namespace. The NestJS gateway mounts `/realtime`. */
  namespace?: string;
  /** Bearer session token obtained from `POST /api/v1/auth/login`. */
  getToken: () => string | null;
  /** Called when the stream may have missed events (mirrors `resync_required`). */
  onResyncRequired?: (topic: RealtimeTopic | null) => void;
  /** Cross-tab channel used for client-published (mock) events. */
  crossTab?: RealtimeTransport;
  reconnectionDelayMs?: number;
  reconnectionDelayMaxMs?: number;
}

export function createSocketIoTransport(options: SocketIoTransportOptions): RealtimeTransport {
  return new SocketIoTransport(options);
}

export class SocketIoTransport implements RealtimeTransport {
  readonly mode = 'websocket' as const;

  private readonly url: string;
  private readonly namespace: string;
  private readonly getToken: () => string | null;
  private readonly onResyncRequired?: (topic: RealtimeTopic | null) => void;
  private readonly crossTab?: RealtimeTransport;
  private readonly reconnectionDelayMs: number;
  private readonly reconnectionDelayMaxMs: number;

  private socket: Socket | null = null;
  private status: RealtimeStatus = 'offline';
  private readonly statusListeners = new Set<(status: RealtimeStatus) => void>();
  private readonly topicHandlers = new Map<RealtimeTopic, Set<(event: RealtimeEvent) => void>>();
  private readonly crossTabUnsubs = new Map<RealtimeTopic, () => void>();
  private readonly serverSeqByTopic = new Map<string, number>();

  private shouldStayConnected = false;

  constructor(options: SocketIoTransportOptions) {
    this.url = options.url.replace(/\/+$/, '');
    this.namespace = options.namespace ?? '/realtime';
    this.getToken = options.getToken;
    this.onResyncRequired = options.onResyncRequired;
    this.crossTab = options.crossTab;
    this.reconnectionDelayMs = options.reconnectionDelayMs ?? 500;
    this.reconnectionDelayMaxMs = options.reconnectionDelayMaxMs ?? 30_000;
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

  private setStatus(next: RealtimeStatus): void {
    if (this.status === next) return;
    this.status = next;
    for (const listener of this.statusListeners) {
      listener(next);
    }
  }

  async connect(): Promise<void> {
    if (this.shouldStayConnected && this.socket?.connected) return;

    if (this.crossTab) {
      await this.crossTab.connect().catch(() => undefined);
    }

    // The namespace handshake rejects anonymous sockets (`UNAUTHORIZED`) and
    // disconnects them, which would turn the status pill into a permanent
    // reconnect loop on a visitor page. Stay offline until a backend session
    // exists: local mock mutations keep flowing through the cross-tab channel,
    // and `RealtimeClient` calls `connect()` again after a sign-in. In backend
    // auth mode the session is an HttpOnly cookie, so there is no token to test
    // for — the handshake itself answers whether the socket is authenticated.
    if (this.getToken() === null && !isBackendAuthMode()) {
      this.shouldStayConnected = false;
      this.setStatus('offline');
      return;
    }

    this.shouldStayConnected = true;
    this.setStatus(this.socket === null ? 'connecting' : 'reconnecting');

    if (this.socket === null) {
      this.socket = this.createSocket();
    } else if (!this.socket.connected) {
      this.socket.connect();
    }
  }

  disconnect(): void {
    this.shouldStayConnected = false;
    if (this.socket) {
      this.socket.removeAllListeners();
      this.socket.disconnect();
      this.socket = null;
    }
    for (const unsub of this.crossTabUnsubs.values()) {
      unsub();
    }
    this.crossTabUnsubs.clear();
    this.crossTab?.disconnect();
    this.setStatus('offline');
  }

  async publish(event: RealtimeEvent): Promise<void> {
    // The gateway does not accept client-authored domain events.
    if (this.crossTab) {
      await this.crossTab.publish(event).catch(() => undefined);
    }
  }

  subscribe(topic: RealtimeTopic, handler: (event: RealtimeEvent) => void): () => void {
    let set = this.topicHandlers.get(topic);
    const isFirstForTopic = !set || set.size === 0;
    if (!set) {
      set = new Set();
      this.topicHandlers.set(topic, set);
    }
    set.add(handler);

    if (isFirstForTopic) {
      // Same-tab mock sync keeps flowing through the broadcast channel even while
      // the socket is open (the two streams are deduplicated by event id).
      if (this.crossTab) {
        this.crossTabUnsubs.set(
          topic,
          this.crossTab.subscribe(topic, (event) => this.deliver(topic, event)),
        );
      }
      this.requestSubscription(topic);
    }

    return () => {
      const current = this.topicHandlers.get(topic);
      if (!current) return;
      current.delete(handler);
      if (current.size === 0) {
        this.topicHandlers.delete(topic);
        this.crossTabUnsubs.get(topic)?.();
        this.crossTabUnsubs.delete(topic);
        this.emitUnsubscribe(topic);
      }
    };
  }

  async resync(topic: RealtimeTopic, _lastEventId: string | null): Promise<void> {
    // No replay buffer on the server yet: ask the client to refetch instead,
    // which is what `WebSocketTransport` does on `resync_required`.
    if (this.socket?.connected && topic) {
      this.requestSubscription(topic);
    }
    this.onResyncRequired?.(topic ?? null);
  }

  // ---------------------------------------------------------------------------
  // Internals
  // ---------------------------------------------------------------------------

  private createSocket(): Socket {
    const socket = io(`${this.url}${this.namespace}`, {
      autoConnect: true,
      transports: ['websocket', 'polling'],
      // Backend sessions are cookies; the browser only sends them cross-origin
      // when the Socket.IO client opts in.
      withCredentials: true,
      reconnection: true,
      reconnectionDelay: this.reconnectionDelayMs,
      reconnectionDelayMax: this.reconnectionDelayMaxMs,
      randomizationFactor: 0.4,
      timeout: 10_000,
      // Re-evaluated on every (re)connect so a refreshed session token is used.
      auth: (cb: (data: Record<string, unknown>) => void) => {
        cb({ token: this.getToken() ?? '' });
      },
    });

    socket.on('connect', () => {
      this.setStatus('online');
    });

    // The gateway resolves the bearer session asynchronously in `handleConnection`
    // and only then emits `connected`. Subscribing on the transport `connect`
    // event races that resolution and is answered with `error: UNAUTHORIZED`,
    // so topic rooms are joined from `connected` instead (re-emitted on every
    // successful reconnect).
    socket.on('connected', () => {
      this.setStatus('online');
      for (const topic of this.topicHandlers.keys()) {
        this.requestSubscription(topic);
      }
    });

    socket.on('disconnect', () => {
      this.setStatus(this.shouldStayConnected ? 'reconnecting' : 'offline');
    });

    socket.on('connect_error', () => {
      this.setStatus(this.shouldStayConnected ? 'reconnecting' : 'offline');
    });

    // Emitted right before the gateway drops a socket with a bad/expired session.
    socket.on('error', () => {
      this.setStatus(this.shouldStayConnected ? 'reconnecting' : 'offline');
    });

    socket.on('event', (envelope: ServerEnvelope) => {
      this.handleEnvelope(envelope);
    });

    return socket;
  }

  private requestSubscription(topic: RealtimeTopic): void {
    if (!this.socket?.connected) return;
    this.socket.emit('subscribe', { topics: [topic] });
  }

  private emitUnsubscribe(topic: RealtimeTopic): void {
    if (!this.socket?.connected) return;
    this.socket.emit('unsubscribe', { topics: [topic] });
  }

  private handleEnvelope(envelope: ServerEnvelope): void {
    if (!envelope || typeof envelope !== 'object') return;
    const topic = typeof envelope.topic === 'string' ? (envelope.topic as RealtimeTopic) : null;
    const type = typeof envelope.type === 'string' ? envelope.type : null;
    if (!topic || !type) return;

    const handlers = this.topicHandlers.get(topic);
    if (!handlers || handlers.size === 0) return;

    const event = toRealtimeEvent(envelope, topic, type, this.nextServerSeq(topic));
    if (estimateBytes(event) > MAX_REALTIME_MESSAGE_BYTES) return;
    this.deliver(topic, event);
  }

  private deliver(topic: RealtimeTopic, event: RealtimeEvent): void {
    const handlers = this.topicHandlers.get(topic);
    if (!handlers) return;
    for (const handler of handlers) {
      handler(event);
    }
  }

  private nextServerSeq(topic: string): number {
    const next = (this.serverSeqByTopic.get(topic) ?? 0) + 1;
    this.serverSeqByTopic.set(topic, next);
    return next;
  }
}

function toRealtimeEvent(
  envelope: ServerEnvelope,
  topic: RealtimeTopic,
  type: string,
  serverSeq: number,
): RealtimeEvent {
  const payload = (envelope.payload ?? {}) as Record<string, unknown>;
  const entityIds = Array.isArray(payload.entityIds)
    ? payload.entityIds.filter((value): value is string => typeof value === 'string')
    : [];
  const changedFields = Array.isArray(payload.changedFields)
    ? payload.changedFields.filter((value): value is string => typeof value === 'string')
    : undefined;
  const version = typeof payload.version === 'number' ? payload.version : undefined;
  const hint = payload.hint && typeof payload.hint === 'object' ? payload.hint : undefined;

  const at = typeof envelope.at === 'string' ? Date.parse(envelope.at) : Number.NaN;
  const actorRole = envelope.actor?.role;

  return {
    id: typeof envelope.id === 'string' && envelope.id !== '' ? envelope.id : `srv-${serverSeq}`,
    type,
    topic,
    ts: Number.isFinite(at) ? at : Date.now(),
    actor: {
      id: envelope.actor?.id ?? 'system',
      role: (actorRole as RealtimeEvent['actor']['role']) ?? 'system',
      ...(envelope.actor?.name ? { name: envelope.actor.name } : {}),
    },
    // `RealtimeClient` orders strictly on `serverSeq` for websocket streams.
    seq: serverSeq,
    serverSeq,
    entityIds,
    ...(changedFields ? { changedFields } : {}),
    ...(version !== undefined ? { version } : {}),
    ...(hint ? { hint } : {}),
  } as unknown as RealtimeEvent;
}

function estimateBytes(value: unknown): number {
  try {
    return JSON.stringify(value).length;
  } catch {
    return 0;
  }
}
