import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ReverbTransport,
  reverbChannelForTopic,
  reverbTopicForChannel,
  type ReverbAuthResponse,
} from '../ReverbTransport';
import type { RealtimeEvent, RealtimeEventByType, RealtimeTopic, RealtimeTransport } from '../types';
import type { WebSocketLike } from '../ReverbTransport';

/**
 * V9 §3 — the browser half of "realtime updates through Reverb".
 *
 * Every assertion here is about the Pusher/Reverb wire contract that
 * `server/vendor/laravel/reverb` actually implements, because a mismatch is
 * silent: the socket connects, the status pill goes green, and no domain event
 * ever reaches a query invalidation.
 */

class FakeSocket implements WebSocketLike {
  readyState = 0; // CONNECTING
  readonly sent: unknown[] = [];
  readonly closedWith: Array<{ code?: number; reason?: string }> = [];
  private readonly listeners: Record<
    'open' | 'close' | 'error' | 'message',
    Set<(ev: { data?: unknown }) => void>
  > = { open: new Set(), close: new Set(), error: new Set(), message: new Set() };

  addEventListener(
    type: 'open' | 'close' | 'error' | 'message',
    listener: (ev: { data?: unknown }) => void,
  ): void {
    this.listeners[type].add(listener);
  }

  removeEventListener(
    type: 'open' | 'close' | 'error' | 'message',
    listener: (ev: { data?: unknown }) => void,
  ): void {
    this.listeners[type].delete(listener);
  }

  send(data: string): void {
    this.sent.push(JSON.parse(data) as unknown);
  }

  close(code?: number, reason?: string): void {
    this.readyState = 3; // CLOSED
    this.closedWith.push({ code, reason });
    this.emit('close', {});
  }

  triggerOpen(): void {
    this.readyState = 1; // OPEN
    this.emit('open', {});
  }

  /** Laravel/Reverb send the envelope as a JSON *string* inside `data`. */
  triggerServerEvent(event: string, channel: string, envelope: Record<string, unknown>): void {
    this.emit('message', {
      data: JSON.stringify({ event, channel, data: JSON.stringify(envelope) }),
    });
  }

  triggerFrame(frame: unknown): void {
    this.emit('message', { data: JSON.stringify(frame) });
  }

  private emit(type: 'open' | 'close' | 'error' | 'message', ev: { data?: unknown }): void {
    for (const listener of Array.from(this.listeners[type])) {
      listener(ev);
    }
  }
}

class MemoryCrossTab implements RealtimeTransport {
  readonly mode = 'broadcast' as const;
  readonly published: RealtimeEvent[] = [];
  private status: 'offline' | 'online' = 'offline';

  readonly status$ = {
    get: () => this.status,
    subscribe: () => () => undefined,
  };

  async connect(): Promise<void> {
    this.status = 'online';
  }

  disconnect(): void {
    this.status = 'offline';
  }

  async publish(event: RealtimeEvent): Promise<void> {
    this.published.push(event);
  }

  subscribe(): () => void {
    return () => undefined;
  }
}

const APP_KEY = 'de18cd4acc51d574933d23ae7772b3a8';
const SOCKET_ID = '1936071855.12345.6789';

interface Harness {
  transport: ReverbTransport;
  socket: FakeSocket;
  crossTab: MemoryCrossTab;
  authCalls: Array<{ channel: string; socketId: string }>;
  resyncs: Array<RealtimeTopic | null>;
  received: RealtimeEvent[];
}

function createHarness(options: {
  authorize?: (channel: string, socketId: string) => Promise<ReverbAuthResponse>;
  scheme?: 'http' | 'https';
} = {}): Harness {
  const socket = new FakeSocket();
  const crossTab = new MemoryCrossTab();
  const authCalls: Array<{ channel: string; socketId: string }> = [];
  const resyncs: Array<RealtimeTopic | null> = [];
  const received: RealtimeEvent[] = [];

  const transport = new ReverbTransport({
    appKey: APP_KEY,
    host: 'localhost:8080',
    scheme: options.scheme,
    authOrigin: 'http://localhost:8000',
    createSocket: () => socket,
    crossTab,
    authorize:
      options.authorize ??
      (async (channel: string, socketId: string) => {
        authCalls.push({ channel, socketId });
        return { auth: `${APP_KEY}:signature-for-${socketId}-${channel}` };
      }),
    onResyncRequired: (topic) => {
      resyncs.push(topic);
    },
  });

  return { transport, socket, crossTab, authCalls, resyncs, received };
}

/**
 * Drains the microtask queue.
 *
 * Two things in the transport are promise-based and cannot be observed
 * synchronously: `connect()` awaits the cross-tab transport before it dials the
 * socket (so frames sent earlier hit no listeners at all), and channel
 * authorization is an async round trip before the subscribe frame goes out.
 */
async function settle(): Promise<void> {
  for (let i = 0; i < 25; i += 1) {
    await Promise.resolve();
  }
}

/** Opens the socket and completes the Pusher handshake. */
async function handshake(h: Harness): Promise<FakeSocket> {
  const connect = h.transport.connect();
  await settle();
  h.socket.triggerOpen();
  h.socket.triggerFrame({
    event: 'pusher:connection_established',
    data: JSON.stringify({ socket_id: SOCKET_ID, activity_timeout: 120 }),
  });
  await connect;
  return h.socket;
}

function contentEnvelope(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'c0ffee00-0000-4000-8000-000000000001',
    type: 'content.changed',
    topic: 'public',
    // Reverb envelopes carry `ts` from `Carbon::now()->format('v')` — a
    // sub-second fragment, not an epoch — so the transport must not trust it.
    ts: 482,
    actor: { id: '7', role: 'admin', name: 'Store Manager' },
    seq: 0,
    version: 3,
    entityIds: ['home.hero'],
    changedFields: ['home'],
    hint: { slug: 'home' },
    ...overrides,
  };
}

describe('reverb channel mapping', () => {
  it('mirrors the client topics onto the channels routes/channels.php authorizes', () => {
    expect(reverbChannelForTopic('public')).toBe('public');
    expect(reverbChannelForTopic('admin')).toBe('private-admin');
    // Audit F09: confidential staff traffic rides its own capability-gated channels.
    expect(reverbChannelForTopic('admin.chats')).toBe('private-admin.chats');
    expect(reverbChannelForTopic('admin.commerce')).toBe('private-admin.commerce');
    expect(reverbChannelForTopic('customer:42')).toBe('private-customer.42');
    expect(reverbChannelForTopic('chat:9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d')).toBe(
      'private-chat.9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d',
    );
  });

  it('has no server channel for a visitor-scoped topic', () => {
    // `Broadcast::channel('customer.{userId}')` resolves an authenticated user,
    // so a guest topic can only ever be a local, cross-tab concern.
    expect(reverbChannelForTopic('customer:visitor:v-1')).toBeNull();
  });

  it('inverts the mapping for inbound channels', () => {
    expect(reverbTopicForChannel('public')).toBe('public');
    expect(reverbTopicForChannel('private-admin')).toBe('admin');
    expect(reverbTopicForChannel('private-admin.chats')).toBe('admin.chats');
    expect(reverbTopicForChannel('private-admin.commerce')).toBe('admin.commerce');
    expect(reverbTopicForChannel('private-customer.42')).toBe('customer:42');
    expect(reverbTopicForChannel('private-chat.abc')).toBe('chat:abc');
    expect(reverbTopicForChannel('private-unknown')).toBeNull();
  });
});

describe('ReverbTransport handshake', () => {
  it('dials the app key path and stays offline until the server names the socket', async () => {
    const h = createHarness();
    const urls: string[] = [];
    const socket = new FakeSocket();

    const transport = new ReverbTransport({
      appKey: APP_KEY,
      host: 'localhost:8080',
      authOrigin: 'http://localhost:8000',
      createSocket: (url) => {
        urls.push(url);
        return socket;
      },
      authorize: async () => ({ auth: 'key:sig' }),
    });

    expect(transport.status$.get()).toBe('offline');
    const connect = transport.connect();
    expect(transport.status$.get()).toBe('connecting');
    socket.triggerOpen();
    await connect;

    // The socket is open but the connection id is unknown, so no private channel
    // can be authorized yet — claiming 'online' here would be a lie.
    expect(transport.status$.get()).toBe('connecting');
    expect(urls).toEqual([`ws://localhost:8080/app/${APP_KEY}`]);

    socket.triggerFrame({
      event: 'pusher:connection_established',
      data: JSON.stringify({ socket_id: SOCKET_ID, activity_timeout: 120 }),
    });
    expect(transport.status$.get()).toBe('online');
  });

  it('uses wss and https when the deployment terminates TLS', async () => {
    const socket = new FakeSocket();
    const urls: string[] = [];
    const transport = new ReverbTransport({
      appKey: APP_KEY,
      host: 'reverb.lumex.am',
      scheme: 'https',
      authOrigin: 'https://lumex.am',
      createSocket: (url) => {
        urls.push(url);
        return socket;
      },
      authorize: async () => ({ auth: 'key:sig' }),
    });

    const connect = transport.connect();
    socket.triggerOpen();
    await connect;
    expect(urls).toEqual([`wss://reverb.lumex.am/app/${APP_KEY}`]);
  });
});

describe('ReverbTransport subscriptions', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('subscribes to a public channel without asking for authorization', async () => {
    const h = createHarness();
    const socket = await handshake(h);

    h.transport.subscribe('public', (event) => h.received.push(event));
    await settle();

    expect(h.authCalls).toEqual([]);
    // No `auth` key at all: Reverb does not verify a public channel, and sending
    // an empty signature would be a request for one that cannot be granted.
    expect(h.socket.sent).toContainEqual({
      event: 'pusher:subscribe',
      data: { channel: 'public' },
    });
    expect(socket.readyState).toBe(1);
  });

  it('authorizes a private channel against the socket id Reverb assigned', async () => {
    const h = createHarness();
    await handshake(h);

    h.transport.subscribe('admin', (event) => h.received.push(event));
    await settle();

    expect(h.authCalls).toEqual([{ channel: 'private-admin', socketId: SOCKET_ID }]);
    expect(h.socket.sent).toContainEqual({
      event: 'pusher:subscribe',
      data: { channel: 'private-admin', auth: `${APP_KEY}:signature-for-${SOCKET_ID}-private-admin` },
    });
  });

  it('refetches authorization on reconnect because the signature is bound to the old socket', async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0.5); // deterministic 150ms jitter

    const sockets: FakeSocket[] = [];
    const authCalls: Array<{ channel: string; socketId: string }> = [];
    const transport = new ReverbTransport({
      appKey: APP_KEY,
      host: 'localhost:8080',
      authOrigin: 'http://localhost:8000',
      baseBackoffMs: 100,
      createSocket: () => {
        const socket = new FakeSocket();
        sockets.push(socket);
        return socket;
      },
      authorize: async (channel, socketId) => {
        authCalls.push({ channel, socketId });
        return { auth: `${APP_KEY}:sig-${socketId}` };
      },
    });

    const connect = transport.connect();
    await vi.advanceTimersByTimeAsync(0);
    sockets[0].triggerOpen();
    sockets[0].triggerFrame({
      event: 'pusher:connection_established',
      data: JSON.stringify({ socket_id: '1111.1', activity_timeout: 120 }),
    });
    await connect;

    transport.subscribe('admin', () => undefined);
    await vi.advanceTimersByTimeAsync(0);
    expect(authCalls).toEqual([{ channel: 'private-admin', socketId: '1111.1' }]);

    // Reverb prunes a connection that stops answering `pusher:ping` (4201).
    sockets[0].close(4201, 'Pong reply not received in time');
    expect(sockets[0].closedWith).toEqual([{ code: 4201, reason: 'Pong reply not received in time' }]);
    expect(transport.status$.get()).toBe('reconnecting');

    // First reconnect delay: 100 * 2^0 + 150 = 250ms.
    await vi.advanceTimersByTimeAsync(240);
    expect(sockets).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(20);
    expect(sockets).toHaveLength(2);

    sockets[1].triggerOpen();
    sockets[1].triggerFrame({
      event: 'pusher:connection_established',
      data: JSON.stringify({ socket_id: '2222.2', activity_timeout: 120 }),
    });
    await vi.advanceTimersByTimeAsync(0);

    // The auth string is `hmac(secret, "<socket_id>:<channel>")`, so the previous
    // signature is worthless on the new connection and must be minted again.
    expect(authCalls).toEqual([
      { channel: 'private-admin', socketId: '1111.1' },
      { channel: 'private-admin', socketId: '2222.2' },
    ]);
    expect(sockets[1].sent).toContainEqual({
      event: 'pusher:subscribe',
      data: { channel: 'private-admin', auth: `${APP_KEY}:sig-2222.2` },
    });

    transport.disconnect();
  });

  it('answers a server ping so Reverb does not prune the connection', async () => {
    const h = createHarness();
    const socket = await handshake(h);

    h.socket.triggerFrame({ event: 'pusher:ping' });
    expect(h.socket.sent).toContainEqual({ event: 'pusher:pong' });
  });

  it('never sends a client-authored domain event to Reverb', async () => {
    const h = createHarness();
    const socket = await handshake(h);

    const event = {
      id: 'evt-1',
      type: 'content.changed',
      topic: 'public',
      ts: Date.now(),
      actor: { id: '7', role: 'admin' },
      seq: 1,
      entityIds: ['home.hero'],
    } as unknown as RealtimeEvent;

    await h.transport.publish(event);

    // Reverb rebroadcasts only `client-` events and answers anything else with a
    // protocol error, so a domain event must ride the cross-tab channel instead.
    expect(h.crossTab.published).toEqual([event]);
    expect(socket.sent.every((frame) => (frame as { event?: string }).event !== event.type)).toBe(true);
  });

  it('reports a refused authorization as a refetch instead of retrying', async () => {
    const h = createHarness({
      authorize: async () => {
        throw new Error('403');
      },
    });
    await handshake(h);

    h.transport.subscribe('chat:thread-1', () => undefined);
    await settle();

    // A 403 is a decision (no session, or not a participant), not a transient
    // failure: one refetch, no subscribe frame, no retry loop.
    expect(h.socket.sent.some((frame) => JSON.stringify(frame).includes('pusher:subscribe'))).toBe(false);

    // BUG-009: the refusal is recorded, so the bounded HTTP fallback keeps
    // polling this topic instead of trusting a channel that can never deliver.
    expect(h.transport.isTopicLive('chat:thread-1')).toBe(false);
  });

  it('refetches when Reverb refuses authorization without naming a channel', async () => {
    const h = createHarness();
    await handshake(h);
    h.transport.subscribe('admin', (event) => h.received.push(event));
    await settle();
    expect(h.authCalls).toHaveLength(1);

    // `PrivateChannel::subscribe` throws `ConnectionUnauthorized` (4009) and
    // `Server::error` answers with a channel-less `pusher:error`, keeping the
    // socket open. Nothing else about this frame identifies the refused topic,
    // so the only honest response is a broad refetch.
    h.socket.triggerFrame({
      event: 'pusher:error',
      data: JSON.stringify({ code: 4009, message: 'Connection is unauthorized' }),
    });

    expect(h.resyncs).toEqual([null]);
    expect(h.transport.status$.get()).toBe('online');
  });

  it('refetches the mapped topic when a subscription is refused by name', async () => {
    const h = createHarness();
    await handshake(h);
    h.transport.subscribe('chat:thread-4', (event) => h.received.push(event));
    await settle();

    h.socket.triggerFrame({
      event: 'pusher:subscription_error',
      channel: 'private-chat.thread-4',
      data: JSON.stringify({ type: 'LimitReached', error: 'quota', status: 4300 }),
    });

    expect(h.resyncs).toEqual(['chat:thread-4']);
    expect(h.transport.status$.get()).toBe('online');

    // BUG-009: a named refusal on the current socket makes the topic not live.
    expect(h.transport.isTopicLive('chat:thread-4')).toBe(false);
  });

  it('leaves a visitor-scoped topic entirely to the cross-tab channel', async () => {
    const h = createHarness();
    await handshake(h);

    h.transport.subscribe('customer:visitor:v-1', (event) => h.received.push(event));
    await settle();

    expect(h.authCalls).toEqual([]);
    expect(h.socket.sent).toEqual([]);
  });
});

describe('ReverbTransport event conversion', () => {
  it('converts a content.changed envelope into a storefront event', async () => {
    const h = createHarness();
    await handshake(h);
    h.transport.subscribe('public', (event) => h.received.push(event));
    await settle();

    h.socket.triggerServerEvent('content.changed', 'public', contentEnvelope());

    expect(h.received).toHaveLength(1);
    const event = h.received[0] as RealtimeEventByType<'content.changed'>;
    expect(event.type).toBe('content.changed');
    expect(event.topic).toBe('public');
    expect(event.id).toBe('c0ffee00-0000-4000-8000-000000000001');
    expect(event.entityIds).toEqual(['home.hero']);
    expect(event.changedFields).toEqual(['home']);
    expect(event.hint).toEqual({ slug: 'home' });
    expect(event.version).toBe(3);
    expect(event.actor).toEqual({ id: '7', role: 'admin', name: 'Store Manager' });
    // Reverb assigns no sequence, so ordering rides a local monotonic counter.
    expect(event.serverSeq).toBe(1);
    // `ts: 482` is a millisecond fragment, not an epoch — replaced, not trusted.
    expect(event.ts).toBeGreaterThan(1e12);
  });

  it('routes a chat message to the thread topic and keeps its typed payload', async () => {
    const h = createHarness();
    await handshake(h);
    h.transport.subscribe('chat:thread-9', (event) => h.received.push(event));
    await settle();

    h.socket.triggerServerEvent('chat.message', 'private-chat.thread-9', {
      id: 'evt-chat-1',
      type: 'chat.message',
      topic: 'chat:thread-9',
      ts: 1_700_000_000_000,
      actor: { id: 'v-1', role: 'visitor', name: 'Guest' },
      seq: 0,
      payload: {
        conversationId: 'thread-9',
        visitorId: 'v-1',
        message: { id: 'm-1', body: 'Hello' },
        unreadByAdmin: 1,
      },
    });

    expect(h.received).toHaveLength(1);
    expect(h.received[0].topic).toBe('chat:thread-9');
    const chatEvent = h.received[0] as RealtimeEventByType<'chat.message'>;
    expect(chatEvent.payload).toEqual({
      conversationId: 'thread-9',
      visitorId: 'v-1',
      message: { id: 'm-1', body: 'Hello' },
      unreadByAdmin: 1,
    });
  });

  it('takes the topic from the channel, not from the payload', async () => {
    const h = createHarness();
    await handshake(h);
    h.transport.subscribe('admin', (event) => h.received.push(event));
    await settle();

    // A payload cannot widen what this browser was authorized to act on.
    h.socket.triggerServerEvent('notification.new', 'private-admin', {
      id: 'evt-2',
      type: 'notification.new',
      topic: 'customer:999',
      ts: 1_700_000_000_000,
      actor: { id: 'system', role: 'system' },
      seq: 0,
      payload: { notification: { id: 'n-1' } },
    });

    expect(h.received).toHaveLength(1);
    expect(h.received[0].topic).toBe('admin');
  });

  it('drops a malformed or unknown frame without touching the handlers', async () => {
    const h = createHarness();
    await handshake(h);
    h.transport.subscribe('public', (event) => h.received.push(event));
    await settle();

    h.socket.triggerFrame({ event: 'pusher:error', data: JSON.stringify({ code: 4001 }) });
    h.socket.triggerFrame('not json');
    h.socket.triggerFrame({ event: 'pusher:heartbeat' });
    // No `type`: the domain event cannot be classified, so it is not delivered.
    h.socket.triggerServerEvent('content.changed', 'public', { id: 'x' });
    // A channel this client has no topic for cannot be routed to a handler.
    h.socket.triggerServerEvent('content.changed', 'private-unknown', { type: 'content.changed' });

    expect(h.received).toHaveLength(0);
  });

  it('synthesizes a dedupe id when an envelope carries none', async () => {
    const h = createHarness();
    await handshake(h);
    h.transport.subscribe('public', (event) => h.received.push(event));
    await settle();

    h.socket.triggerServerEvent('content.changed', 'public', { type: 'content.changed', ts: 1 });

    // `RealtimeClient` dedupes by `id`, so a synthesized key is what keeps two
    // deliveries of the same frame from being applied twice.
    expect(h.received).toHaveLength(1);
    expect((h.received[0] as RealtimeEventByType<'content.changed'>).id).toBe('reverb-public-1');
  });

  it('unsubscribes a channel once its last handler leaves', async () => {
    const h = createHarness();
    await handshake(h);

    const unsubscribe = h.transport.subscribe('public', () => undefined);
    await settle();
    unsubscribe();
    await settle();
    expect(h.socket.sent).toContainEqual({
      event: 'pusher:unsubscribe',
      data: { channel: 'public' },
    });
  });
});

describe('ReverbTransport BUG-015 lifecycle regressions', () => {
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  it('deduplicates simultaneous connects while the cross-tab startup is pending', async () => {
    const crossTab = new MemoryCrossTab();
    let finish!: () => void;
    vi.spyOn(crossTab, 'connect').mockImplementation(() => new Promise<void>((resolve) => { finish = resolve; }));
    const createSocket = vi.fn(() => new FakeSocket());
    const transport = new ReverbTransport({ appKey: APP_KEY, host: 'localhost:8080', crossTab, createSocket });
    const first = transport.connect();
    const second = transport.connect();
    expect(first).toBe(second);
    finish();
    await Promise.all([first, second]);
    expect(createSocket).toHaveBeenCalledTimes(1);
    transport.disconnect();
  });

  it('cancels a pending socket startup after disconnect', async () => {
    const crossTab = new MemoryCrossTab();
    let finish!: () => void;
    vi.spyOn(crossTab, 'connect').mockImplementation(() => new Promise<void>((resolve) => { finish = resolve; }));
    const createSocket = vi.fn(() => new FakeSocket());
    const transport = new ReverbTransport({ appKey: APP_KEY, host: 'localhost:8080', crossTab, createSocket });
    const pending = transport.connect();
    transport.disconnect();
    finish();
    await pending;
    expect(createSocket).not.toHaveBeenCalled();
    expect(transport.status$.get()).toBe('offline');
  });

  it('keeps acknowledged topics live and blocks unacknowledged private topics after anonymous refusal', async () => {
    const h = createHarness();
    await handshake(h);
    h.transport.subscribe('public', () => undefined);
    h.transport.subscribe('admin', () => undefined);
    await settle();
    h.socket.triggerFrame({ event: 'pusher_internal:subscription_succeeded', channel: 'public', data: '{}' });
    h.socket.triggerFrame({ event: 'pusher:error', data: JSON.stringify({ code: 4009, message: 'Unauthorized' }) });
    expect(h.transport.isTopicLive('public')).toBe(true);
    expect(h.transport.isTopicLive('admin')).toBe(false);
    h.socket.triggerFrame({ event: 'pusher_internal:subscription_succeeded', channel: 'private-admin', data: '{}' });
    expect(h.transport.isTopicLive('admin')).toBe(false);
    h.transport.disconnect();
  });

  it('ignores authorization completion after the topic has been released', async () => {
    let finish!: (value: ReverbAuthResponse) => void;
    const h = createHarness({ authorize: () => new Promise((resolve) => { finish = resolve; }) });
    await handshake(h);
    const release = h.transport.subscribe('admin', () => undefined);
    release();
    finish({ auth: 'signed' });
    await settle();
    expect(h.socket.sent).not.toContainEqual({ event: 'pusher:subscribe', data: { channel: 'private-admin', auth: 'signed' } });
    h.transport.disconnect();
  });
});

describe('ReverbTransport topic liveness (BUG-009 bounded fallback)', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('is live only for a subscribed channel on an open socket', async () => {
    const h = createHarness();
    await handshake(h);

    // Local-only topics have no server channel: never live, so a guest's
    // `customer:visitor:*` topic keeps its HTTP fallback forever.
    expect(h.transport.isTopicLive('customer:visitor:v-1')).toBe(false);
    // Subscribed-and-authorized is the only live state.
    expect(h.transport.isTopicLive('admin')).toBe(false);

    h.transport.subscribe('admin', () => undefined);
    await settle();
    expect(h.transport.isTopicLive('admin')).toBe(false);
    h.socket.triggerFrame({ event: 'pusher_internal:subscription_succeeded', channel: 'private-admin', data: '{}' });
    expect(h.transport.isTopicLive('admin')).toBe(true);
    h.transport.disconnect();
  });

  it('goes dark on a refusal or a dropped socket and comes back on the fresh one', async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0.5); // deterministic 150ms jitter

    const sockets: FakeSocket[] = [];
    // The guest refusal sticks only until the socket is replaced: the same
    // browser may sign in and the new connection can authorize.
    let refuseAuth = true;
    const transport = new ReverbTransport({
      appKey: APP_KEY,
      host: 'localhost:8080',
      authOrigin: 'http://localhost:8000',
      baseBackoffMs: 100,
      createSocket: () => {
        const socket = new FakeSocket();
        sockets.push(socket);
        return socket;
      },
      authorize: async (channel: string, socketId: string) => {
        if (refuseAuth) throw new Error('4009 unauthorized');
        return { auth: `${APP_KEY}:sig-${socketId}-${channel}` };
      },
    });

    const connect = transport.connect();
    await vi.advanceTimersByTimeAsync(0);
    sockets[0].triggerOpen();
    sockets[0].triggerFrame({
      event: 'pusher:connection_established',
      data: JSON.stringify({ socket_id: '1111.1', activity_timeout: 120 }),
    });
    await connect;

    transport.subscribe('chat:conv-1', () => undefined);
    await vi.advanceTimersByTimeAsync(0);
    // Authorization refused: not live — the bounded fallback must take over.
    expect(transport.isTopicLive('chat:conv-1')).toBe(false);

    // A dropped socket delivers nothing either, and clears the recorded refusal.
    sockets[0].close(4201, 'Pong reply not received in time');
    expect(transport.isTopicLive('chat:conv-1')).toBe(false);

    // Reconnect delay: 100 * 2^0 + 150 = 250ms, then the fresh socket re-mints
    // authorization — now granted — and the topic is live again.
    await vi.advanceTimersByTimeAsync(260);
    expect(sockets).toHaveLength(2);
    refuseAuth = false;
    sockets[1].triggerOpen();
    sockets[1].triggerFrame({
      event: 'pusher:connection_established',
      data: JSON.stringify({ socket_id: '2222.2', activity_timeout: 120 }),
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(transport.isTopicLive('chat:conv-1')).toBe(false);
    sockets[1].triggerFrame({ event: 'pusher_internal:subscription_succeeded', channel: 'private-chat.conv-1', data: '{}' });
    expect(transport.isTopicLive('chat:conv-1')).toBe(true);

    transport.disconnect();
    expect(transport.isTopicLive('chat:conv-1')).toBe(false);
  });

  it('re-authorizes a refused channel on the same socket when asked (BUG-009)', async () => {
    // A guest's private-chat refusal sticks on the socket, and signing in does
    // not replace the connection — so the client must explicitly re-ask. Once
    // the account is bound to the thread the same round-trip succeeds.
    let refuseAuth = true;
    const socket = new FakeSocket();
    const authCalls: string[] = [];
    const transport = new ReverbTransport({
      appKey: APP_KEY,
      host: 'localhost:8080',
      authOrigin: 'http://localhost:8000',
      createSocket: () => socket,
      authorize: async (channel: string, socketId: string) => {
        authCalls.push(channel);
        if (refuseAuth) throw new Error('403');
        return { auth: `${APP_KEY}:sig-${socketId}-${channel}` };
      },
    });

    const connect = transport.connect();
    await settle();
    socket.triggerOpen();
    socket.triggerFrame({
      event: 'pusher:connection_established',
      data: JSON.stringify({ socket_id: SOCKET_ID, activity_timeout: 120 }),
    });
    await connect;

    transport.subscribe('chat:conv-1', () => undefined);
    await settle();
    expect(transport.isTopicLive('chat:conv-1')).toBe(false);
    expect(authCalls).toEqual(['private-chat.conv-1']);

    // Sign-in and the binding write land; the client re-asks the refused channel
    // on the SAME socket — no reconnect required — and it goes live.
    refuseAuth = false;
    transport.refreshAuthorization(['chat:conv-1']);
    await settle();
    expect(authCalls).toEqual(['private-chat.conv-1', 'private-chat.conv-1']);
    expect(transport.isTopicLive('chat:conv-1')).toBe(false);
    socket.triggerFrame({ event: 'pusher_internal:subscription_succeeded', channel: 'private-chat.conv-1', data: '{}' });
    expect(transport.isTopicLive('chat:conv-1')).toBe(true);

    transport.disconnect();
  });
});