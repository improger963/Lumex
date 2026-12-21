import { getApiBaseUrl, getCsrfHeaderName, getCsrfToken } from '../http/client';
import { ApiError } from '../types';
import { isWithinMessageSizeLimit } from './permissions';
import {
  MAX_REALTIME_MESSAGE_BYTES,
  type RealtimeActor,
  type RealtimeEvent,
  type RealtimeStatus,
  type RealtimeStatusObservable,
  type RealtimeTopic,
  type RealtimeTransport,
} from './types';

/** The minimal socket surface this transport needs (injected for tests). */
export interface WebSocketLike {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  addEventListener(type: 'open' | 'close' | 'error' | 'message', listener: (ev: { data?: unknown }) => void): void;
  removeEventListener(type: 'open' | 'close' | 'error' | 'message', listener: (ev: { data?: unknown }) => void): void;
}

/**
 * Laravel Reverb transport (V9 §3 — "Realtime updates through Reverb").
 *
 * Reverb speaks the Pusher wire protocol, which is *not* what the
 * BroadcastChannel fallback speaks, so the framing is absorbed here and
 * `RealtimeClient` keeps working unchanged:
 *
 * - handshake: `GET ws://host:port/app/{key}` → `pusher:connection_established`
 *   carrying the server's own `socket_id`. That id is mandatory: Reverb verifies
 *   a private-channel subscription against `hmac(secret, "<socket_id>:<channel>")`
 *   (`InteractsWithPrivateChannels::verify`), so an auth string minted for any
 *   other socket is rejected.
 * - subscribe: `pusher:subscribe { channel, auth }`. Public channels need no
 *   `auth`; `private-admin`, `private-admin.chats`, `private-admin.commerce`,
 *   `private-customer.{id}` and `private-chat.{uuid}` are answered by
 *   `POST /broadcasting/auth` on the Laravel app
 *   (`routes/channels.php`), which authorizes against the *session cookie* —
 *   the default guard is `web`. A guest has no session, so those topics stay
 *   unsubscribed here by design and the screens refetch over HTTP.
 * - inbound: `{ event, channel, data }` where `data` is a JSON *string* holding
 *   the server envelope (`RealtimeEnvelope::broadcastWith` /
 *   `ChatEvent::broadcastWith` / `NotificationEvent::broadcastWith`). It is
 *   converted into the storefront `RealtimeEvent`: `entityIds`, `changedFields`,
 *   `hint` and `payload` ride at the top level (not nested under `payload` the
 *   way the NestJS gateway nests them), and `ts` is replaced when it is not a
 *   plausible epoch-ms value.
 * - publish: Reverb only rebroadcasts `client-` prefixed events and answers
 *   anything else with a protocol error, so client-authored domain events are
 *   delegated to the cross-tab channel — exactly what `SocketIoTransport` does.
 *   Local demo mutations keep syncing between tabs while Reverb is up.
 */

/** Laravel's `validAuthenticationResponse` shape. */
export interface ReverbAuthResponse {
  /** `"<app key>:<hmac hex>"`, passed to Reverb verbatim. */
  auth: string;
  /** Presence-style channel data; absent for the private channels LUMEX uses. */
  channel_data?: string;
}

export interface ReverbTransportOptions {
  /** `REVERB_APP_KEY` — the only credential the socket handshake needs. */
  appKey: string;
  /** Reverb host, e.g. `localhost:8080` (`REVERB_HOST`:`REVERB_PORT`). */
  host: string;
  /** `REVERB_SCHEME`; `http` maps to `ws`, `https` to `wss`. */
  scheme?: 'http' | 'https';
  /**
   * Origin of the Laravel app that answers `POST /broadcasting/auth`. It is a
   * different origin from Reverb (8000 vs 8080), so it cannot be derived from
   * `host`; the API base URL is the authoritative default.
   */
  authOrigin?: string;
  /** Channel-auth path Laravel registers (`broadcasting/auth`). */
  authPath?: string;
  /** Override the authorization round-trip (tests, a same-origin proxy). */
  authorize?: (channelName: string, socketId: string) => Promise<ReverbAuthResponse>;
  createSocket?: (url: string) => WebSocketLike;
  /** Cross-tab channel that keeps client-authored events flowing. */
  crossTab?: RealtimeTransport;
  baseBackoffMs?: number;
  maxBackoffMs?: number;
  /** Called when a topic cannot be delivered and the client must refetch. */
  onResyncRequired?: (topic: RealtimeTopic | null) => void;
}

const WS_OPEN = 1;
const DEFAULT_AUTH_PATH = '/broadcasting/auth';

/**
 * Client topic → Reverb channel. `null` means "no server channel exists":
 * `routes/channels.php` authorizes `customer.{userId}` against an authenticated
 * user only, so the visitor-scoped topic (`customer:visitor:<id>`) has nothing
 * to subscribe to and stays a local, cross-tab concern.
 */
export function reverbChannelForTopic(topic: RealtimeTopic): string | null {
  if (topic === 'public') return 'public';
  if (topic === 'admin') return 'private-admin';
  if (topic === 'admin.chats') return 'private-admin.chats';
  if (topic === 'admin.commerce') return 'private-admin.commerce';
  if (topic.startsWith('customer:')) {
    const target = topic.slice('customer:'.length);
    if (target.startsWith('visitor:')) return null;
    return `private-customer.${target}`;
  }
  if (topic.startsWith('chat:')) {
    return `private-chat.${topic.slice('chat:'.length)}`;
  }
  return null;
}

/** Reverb channel → client topic. The inverse of the mapping above. */
export function reverbTopicForChannel(channel: string): RealtimeTopic | null {
  if (channel === 'public') return 'public';
  if (channel === 'private-admin') return 'admin';
  if (channel === 'private-admin.chats') return 'admin.chats';
  if (channel === 'private-admin.commerce') return 'admin.commerce';
  if (channel.startsWith('private-customer.')) {
    return `customer:${channel.slice('private-customer.'.length)}`;
  }
  if (channel.startsWith('private-chat.')) {
    return `chat:${channel.slice('private-chat.'.length)}`;
  }
  return null;
}

/**
 * Asks the Laravel app whether this socket may join a private channel.
 *
 * The session cookie is the credential and the readable `lumex_csrf` cookie is
 * echoed as the framework's `X-CSRF-TOKEN` header, because `broadcasting/auth`
 * sits in the `web` middleware group and `ValidateCsrfToken` only reads that
 * header (or `_token`) — never the SPA's `x-csrf-token` double-submit name.
 */
export async function authorizeReverbChannel(
  endpoint: string,
  channelName: string,
  socketId: string,
): Promise<ReverbAuthResponse> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
  };
  const csrf = getCsrfToken();
  if (csrf) headers[getCsrfHeaderName()] = csrf;

  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({ channel_name: channelName, socket_id: socketId }),
      mode: 'cors',
      credentials: 'include',
    });
  } catch {
    throw new ApiError(
      0,
      'NETWORK_ERROR',
      `Cannot reach the channel authorization endpoint at ${endpoint}`,
    );
  }

  if (!response.ok) {
    // 403 here is a decision, not a transient failure: the session is missing,
    // expired, or the user is not permitted on this thread. The transport must
    // not retry it in a loop, so the caller turns it into a single refetch.
    throw new ApiError(
      response.status,
      response.status === 401 ? 'UNAUTHENTICATED' : 'CHANNEL_AUTH_FAILED',
      `Channel ${channelName} was not authorized`,
    );
  }

  return (await response.json()) as ReverbAuthResponse;
}

export function createReverbTransport(options: ReverbTransportOptions): RealtimeTransport {
  return new ReverbTransport(options);
}

interface PusherFrame {
  event?: string;
  channel?: string;
  data?: unknown;
}

export class ReverbTransport implements RealtimeTransport {
  readonly mode = 'websocket' as const;

  private readonly appKey: string;
  private readonly host: string;
  private readonly scheme: 'http' | 'https';
  private readonly authEndpoint: string;
  private readonly authorize: (channelName: string, socketId: string) => Promise<ReverbAuthResponse>;
  private readonly createSocket: (url: string) => WebSocketLike;
  private readonly crossTab?: RealtimeTransport;
  private readonly onResyncRequired?: (topic: RealtimeTopic | null) => void;
  private readonly baseBackoffMs: number;
  private readonly maxBackoffMs: number;

  private socket: WebSocketLike | null = null;
  /** Reverb's own connection id; private-channel auth is bound to it. */
  private socketId: string | null = null;
  private status: RealtimeStatus = 'offline';
  private readonly statusListeners = new Set<(status: RealtimeStatus) => void>();
  private readonly topicHandlers = new Map<RealtimeTopic, Set<(event: RealtimeEvent) => void>>();
  private readonly crossTabUnsubs = new Map<RealtimeTopic, () => void>();
  private readonly serverSeqByChannel = new Map<string, number>();

  /** Only acknowledged subscriptions can deliver server changes. */
  private readonly subscribedChannels = new Set<string>();
  private readonly pendingChannels = new Set<string>();
  private connectionGeneration = 0;
  private connectPromise: Promise<void> | null = null;
  /** Channels whose authorization was refused on the current socket (BUG-009). */
  private readonly failedChannels = new Set<string>();
  /** Channels whose authorization request is in flight (one per socket id). */
  private readonly authorizingChannels = new Set<string>();

  private shouldStayConnected = false;
  private reconnectAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(options: ReverbTransportOptions) {
    this.appKey = options.appKey;
    this.host = options.host.replace(/^wss?:\/\//, '').replace(/\/+$/, '');
    this.scheme = options.scheme ?? 'http';
    const origin = (options.authOrigin ?? getApiBaseUrl()).replace(/\/+$/, '');
    this.authEndpoint = `${origin}${options.authPath ?? DEFAULT_AUTH_PATH}`;
    this.authorize =
      options.authorize ?? ((channel, socketId) => authorizeReverbChannel(this.authEndpoint, channel, socketId));
    this.createSocket =
      options.createSocket ??
      ((url: string) => new WebSocket(url) as unknown as WebSocketLike);
    this.crossTab = options.crossTab;
    this.onResyncRequired = options.onResyncRequired;
    this.baseBackoffMs = options.baseBackoffMs ?? 500;
    this.maxBackoffMs = options.maxBackoffMs ?? 30_000;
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

  connect(): Promise<void> {
    if (this.connectPromise) return this.connectPromise;
    if (this.shouldStayConnected && this.socket && this.socket.readyState <= WS_OPEN) return Promise.resolve();
    this.shouldStayConnected = true;
    const generation = ++this.connectionGeneration;
    const pending = (async () => {
      if (this.crossTab) await this.crossTab.connect().catch(() => undefined);
      if (generation !== this.connectionGeneration || !this.shouldStayConnected) return;
      await this.openSocket();
    })();
    this.connectPromise = pending;
    const clearPending = () => { if (this.connectPromise === pending) this.connectPromise = null; };
    void pending.then(clearPending, clearPending);
    return pending;
  }

  disconnect(): void {
    this.shouldStayConnected = false;
    this.connectionGeneration += 1;
    this.connectPromise = null;
    this.clearReconnectTimer();
    this.socketId = null;
    this.subscribedChannels.clear();
    this.pendingChannels.clear();
    this.failedChannels.clear();
    this.authorizingChannels.clear();

    if (this.socket) {
      const target = this.socket;
      this.socket = null;
      try {
        target.close(1000, 'Client disconnect');
      } catch {
        // ignore close failure
      }
    }
    for (const unsub of this.crossTabUnsubs.values()) {
      unsub();
    }
    this.crossTabUnsubs.clear();
    this.crossTab?.disconnect();
    this.setStatus('offline');
  }

  async publish(event: RealtimeEvent): Promise<void> {
    // Reverb rebroadcasts only `client-` events and answers anything else with a
    // protocol error, so a domain event never goes to the socket.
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
      // Same-tab and cross-tab demo sync keeps flowing while Reverb is open; the
      // two streams are deduplicated by event id inside `RealtimeClient`.
      if (this.crossTab) {
        this.crossTabUnsubs.set(
          topic,
          this.crossTab.subscribe(topic, (event) => this.deliver(topic, event)),
        );
      }
      this.ensureChannel(topic);
    }

    return () => {
      const current = this.topicHandlers.get(topic);
      if (!current) return;
      current.delete(handler);
      if (current.size === 0) {
        this.topicHandlers.delete(topic);
        this.crossTabUnsubs.get(topic)?.();
        this.crossTabUnsubs.delete(topic);
        this.releaseChannel(topic);
      }
    };
  }

  async resync(topic: RealtimeTopic, _lastEventId: string | null): Promise<void> {
    // Reverb has no server-side replay buffer. Ask the client to refetch, which
    // is what the other non-replaying transports do.
    if (this.socket?.readyState === WS_OPEN) {
      this.ensureChannel(topic);
    }
    this.onResyncRequired?.(topic ?? null);
  }

  /**
   * BUG-009: can this transport actually deliver the topic right now?
   *
   * The guest's `private-chat.{uuid}` can never authorize (no session), a
   * refused channel stays refused until the socket is replaced, and a dropped
   * socket delivers nothing — all three answer `false`, which is exactly when
   * the screens are allowed to run their bounded HTTP fallback. Optimistic
   * subscriptions are deliberately not live until the server acknowledges them.
   */
  isTopicLive(topic: RealtimeTopic): boolean {
    const channel = reverbChannelForTopic(topic);
    if (!channel) return false; // local-only topic (e.g. a visitor customer topic)
    if (!this.socket || this.socket.readyState !== WS_OPEN) return false;
    if (this.failedChannels.has(channel)) return false;
    return this.subscribedChannels.has(channel);
  }

  /**
   * BUG-009: drop a refusal and ask again. A private-chat channel refused while
   * the visitor was a guest may authorize now that they are signed in and the
   * thread is bound to their account. Only channels actually on the refusal
   * list are re-asked, so a live channel is never disturbed and repeated calls
   * are cheap. `ensureChannel` re-runs the authorization round-trip with the
   * current session cookie.
   */
  refreshAuthorization(topics: readonly RealtimeTopic[]): void {
    for (const topic of topics) {
      const channel = reverbChannelForTopic(topic);
      if (!channel || channel === 'public') continue;
      if (!this.failedChannels.has(channel)) continue;
      this.failedChannels.delete(channel);
      this.ensureChannel(topic);
    }
  }

  // ---------------------------------------------------------------------------
  // Internals
  // ---------------------------------------------------------------------------

  private setStatus(next: RealtimeStatus): void {
    if (this.status === next) return;
    this.status = next;
    for (const listener of this.statusListeners) {
      listener(next);
    }
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private scheduleReconnect(): void {
    if (!this.shouldStayConnected || this.reconnectTimer) return;
    const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
    this.setStatus(isOnline ? 'reconnecting' : 'offline');

    const delay = Math.min(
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
    }, delay + jitter);
  }

  private async openSocket(): Promise<void> {
    if (!this.shouldStayConnected) return;
    if (this.socket && this.socket.readyState <= WS_OPEN) return;

    // A new socket means a new Reverb connection id, which invalidates every
    // authorization already minted for the previous one — and every refusal
    // recorded against it (BUG-009: a guest refused on the old socket may be
    // an authenticated customer on the new one, so the refusal must not stick).
    this.socketId = null;
    this.subscribedChannels.clear();
    this.pendingChannels.clear();
    this.failedChannels.clear();
    this.authorizingChannels.clear();
    this.setStatus(this.reconnectAttempt > 0 ? 'reconnecting' : 'connecting');

    const wsScheme = this.scheme === 'https' ? 'wss' : 'ws';
    let socket: WebSocketLike;
    try {
      socket = this.createSocket(`${wsScheme}://${this.host}/app/${encodeURIComponent(this.appKey)}`);
    } catch {
      this.scheduleReconnect();
      return;
    }

    this.socket = socket;

    const handleOpen = () => {
      if (this.socket !== socket) return;
      // 'online' waits for `connection_established`: until the server names the
      // socket, no private channel can be authorized and the status pill would
      // claim a connection that cannot receive anything.
    };

    const handleMessage = (ev: { data?: unknown }) => {
      if (this.socket !== socket) return;
      this.handleFrame(ev);
    };

    const handleClose = () => {
      if (this.socket !== socket) return;
      this.socket = null;
      this.socketId = null;
      this.subscribedChannels.clear();
      this.pendingChannels.clear();
      this.failedChannels.clear();
      this.authorizingChannels.clear();
      if (this.shouldStayConnected) {
        this.scheduleReconnect();
      } else {
        this.setStatus('offline');
      }
    };

    socket.addEventListener('open', handleOpen);
    socket.addEventListener('message', handleMessage);
    socket.addEventListener('close', handleClose);
    socket.addEventListener('error', () => {
      handleClose();
      try { socket.close(); } catch { /* already closed */ }
    });
  }

  private handleFrame(ev: { data?: unknown }): void {
    if (typeof ev.data !== 'string') return;
    if (!isWithinMessageSizeLimit(ev.data, MAX_REALTIME_MESSAGE_BYTES)) return;

    let frame: PusherFrame;
    try {
      frame = JSON.parse(ev.data) as PusherFrame;
    } catch {
      return;
    }

    const event = typeof frame.event === 'string' ? frame.event : null;
    if (!event) return;
    const channel = typeof frame.channel === 'string' ? frame.channel : null;

    switch (event) {
      case 'pusher:connection_established': {
        const data = asRecord(frame.data);
        const id = typeof data?.socket_id === 'string' ? data.socket_id : null;
        if (!id) return;
        this.socketId = id;
        this.reconnectAttempt = 0;
        this.setStatus('online');
        for (const topic of this.topicHandlers.keys()) {
          this.ensureChannel(topic);
        }
        return;
      }
      case 'pusher:ping':
        // Reverb drops a connection that stops answering (`PruneStaleConnections`,
        // error 4201), so the reply is what keeps the stream alive.
        this.send({ event: 'pusher:pong' });
        return;
      case 'pusher:error':
      case 'pusher:subscription_error': {
        // Two refusal shapes, and only one of them names a channel:
        //  - `pusher:subscription_error` (4300) comes from `EventHandler` and
        //    carries the channel (name too long, connection quota exceeded).
        //  - an authorization refusal does NOT: `PrivateChannel::subscribe`
        //    throws `ConnectionUnauthorized` (4009) and `Server::error` answers
        //    with a channel-less `pusher:error`, leaving the socket open.
        // Either way the topic will never be delivered, so the client refetches
        // over HTTP rather than waiting. The status is deliberately untouched:
        // the connection is still up, and a 'reconnecting' pill that never
        // reconnects would be a lie. A genuine drop arrives as `close`.
        if (channel) {
          this.subscribedChannels.delete(channel);
          this.pendingChannels.delete(channel);
          // A named refusal is a decision about this channel on this socket
          // (quota, name too long, authorization): remember it so `isTopicLive`
          // reports the truth until the socket is replaced.
          this.failedChannels.add(channel);
          this.onResyncRequired?.(reverbTopicForChannel(channel));
          return;
        }
        // A channel-less refusal cannot be attributed safely. Fail pending private
        // subscriptions conservatively while keeping acknowledged topics intact.
        for (const pending of this.pendingChannels) {
          if (pending !== 'public') {
            this.failedChannels.add(pending);
            this.pendingChannels.delete(pending);
          }
        }
        this.onResyncRequired?.(null);
        return;
      }
      case 'pusher_internal:subscription_succeeded':
        if (channel && this.pendingChannels.has(channel)) {
          this.pendingChannels.delete(channel);
          this.subscribedChannels.add(channel);
        }
        return;
      default:
        break;
    }

    if (!channel || event.startsWith('pusher')) return;
    this.handleDomainEvent(channel, frame);
  }

  private handleDomainEvent(channel: string, frame: PusherFrame): void {
    const topic = reverbTopicForChannel(channel);
    if (!topic) return;

    const envelope = asRecord(frame.data);
    const type = typeof envelope?.type === 'string' ? envelope.type : null;
    if (!type) return;

    const handlers = this.topicHandlers.get(topic);
    if (!handlers || handlers.size === 0) return;

    const serverSeq = this.nextServerSeq(channel);
    const event = toRealtimeEvent(envelope, topic, type, serverSeq, channel);
    if (!event) return;

    for (const handler of handlers) {
      handler(event);
    }
  }

  private deliver(topic: RealtimeTopic, event: RealtimeEvent): void {
    const handlers = this.topicHandlers.get(topic);
    if (!handlers) return;
    for (const handler of handlers) {
      handler(event);
    }
  }

  private nextServerSeq(channel: string): number {
    const next = (this.serverSeqByChannel.get(channel) ?? 0) + 1;
    this.serverSeqByChannel.set(channel, next);
    return next;
  }

  // ---------------------------------------------------------------------------
  // Channel subscriptions
  // ---------------------------------------------------------------------------

  private ensureChannel(topic: RealtimeTopic): void {
    const channel = reverbChannelForTopic(topic);
    if (!channel) return;
    if (this.subscribedChannels.has(channel) || this.pendingChannels.has(channel) || this.failedChannels.has(channel)) return;
    if (!this.socket || this.socket.readyState !== WS_OPEN) return;

    if (channel === 'public') {
      // A public channel needs no authorization — and asking for one would fail:
      // `routes/channels.php` registers no `public` callback, so
      // `Broadcaster::verifyUserCanAccessChannel` finds no pattern and answers 403.
      this.sendSubscribe(channel, '');
      return;
    }

    if (!this.socketId) return; // retried from `connection_established`
    void this.authorizeChannel(channel, topic);
  }

  private releaseChannel(topic: RealtimeTopic): void {
    const channel = reverbChannelForTopic(topic);
    if (!channel) return;
    if (this.topicHandlers.has(topic)) return;
    this.subscribedChannels.delete(channel);
    this.pendingChannels.delete(channel);
    // Uniform for public and private: `pusher:unsubscribe` is valid on both, and
    // leaving the branch out keeps one code path for the last handler leaving.
    if (this.socket?.readyState === WS_OPEN) {
      this.send({ event: 'pusher:unsubscribe', data: { channel } });
    }
  }

  private async authorizeChannel(channel: string, topic: RealtimeTopic): Promise<void> {
    const socketId = this.socketId;
    if (!socketId || this.authorizingChannels.has(channel)) return;
    this.authorizingChannels.add(channel);

    try {
      const result = await this.authorize(channel, socketId);
      // The socket may have been replaced while the request was in flight; its
      // auth would name a connection id Reverb no longer knows.
      if (this.socketId !== socketId || this.socket?.readyState !== WS_OPEN || !this.topicHandlers.has(topic)) return;
      const auth = typeof result?.auth === 'string' ? result.auth : '';
      if (!auth) {
        this.failedChannels.add(channel);
        this.onResyncRequired?.(topic);
        return;
      }
      this.sendSubscribe(channel, auth, result.channel_data);
      this.failedChannels.delete(channel);
    } catch {
      if (this.socketId !== socketId || !this.topicHandlers.has(topic)) return;
      // A refusal is a decision, not a transient failure (BUG-009): record it
      // so the liveness query stops claiming this topic can deliver, and let
      // the caller refetch over HTTP once.
      this.failedChannels.add(channel);
      this.onResyncRequired?.(topic);
    } finally {
      if (this.socketId === socketId) this.authorizingChannels.delete(channel);
    }
  }

  private sendSubscribe(channel: string, auth: string, channelData?: string): void {
    this.pendingChannels.add(channel);
    this.send({
      event: 'pusher:subscribe',
      data: {
        channel,
        ...(auth ? { auth } : {}),
        ...(channelData ? { channel_data: channelData } : {}),
      },
    });
  }

  private send(frame: PusherFrame): void {
    if (!this.socket || this.socket.readyState !== WS_OPEN) return;
    try {
      this.socket.send(JSON.stringify(frame));
    } catch {
      // A closed socket surfaces through the close handler, which reconnects.
    }
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value === 'string') {
    // Laravel sends the envelope as a JSON string inside `data`.
    try {
      const parsed = JSON.parse(value) as unknown;
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  }
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

/**
 * Server envelope → storefront `RealtimeEvent`.
 *
 * `topic` is taken from the *channel*, not from the payload: the channel is the
 * boundary Reverb actually authorized, so a payload cannot widen what this
 * browser is allowed to act on. `serverSeq` is a local monotonic counter because
 * Reverb assigns no sequence — `RealtimeClient` orders on it and refetches on a
 * gap instead of applying events out of order.
 */
function toRealtimeEvent(
  envelope: Record<string, unknown> | null,
  topic: RealtimeTopic,
  type: string,
  serverSeq: number,
  channel: string,
): RealtimeEvent | null {
  if (!envelope) return null;

  const rawTs = typeof envelope.ts === 'number' ? envelope.ts : Number(envelope.ts);
  const ts = Number.isFinite(rawTs) && rawTs > 1e12 ? rawTs : Date.now();

  const actorRecord = asRecord(envelope.actor);
  const actor: RealtimeActor = {
    id: typeof actorRecord?.id === 'string' ? actorRecord.id : 'system',
    role: (typeof actorRecord?.role === 'string'
      ? actorRecord.role
      : 'system') as RealtimeActor['role'],
    ...(typeof actorRecord?.name === 'string' ? { name: actorRecord.name } : {}),
  };

  const id =
    typeof envelope.id === 'string' && envelope.id !== ''
      ? envelope.id
      : `reverb-${channel}-${serverSeq}`;

  const event: Record<string, unknown> = {
    id,
    type,
    topic,
    ts,
    actor,
    seq: typeof envelope.seq === 'number' ? envelope.seq : 0,
    serverSeq,
  };

  if (typeof envelope.version === 'number') event.version = envelope.version;
  if (Array.isArray(envelope.entityIds)) event.entityIds = envelope.entityIds;
  if (Array.isArray(envelope.changedFields)) event.changedFields = envelope.changedFields;
  if (envelope.hint && typeof envelope.hint === 'object') event.hint = envelope.hint;
  if (envelope.payload && typeof envelope.payload === 'object') event.payload = envelope.payload;

  // The event type is a discriminated union chosen by `type`, which only the
  // server knows; the shape above is validated field by field, so the union
  // member cannot be named statically.
  return event as unknown as RealtimeEvent;
}