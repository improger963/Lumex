import {
  isWithinMessageSizeLimit,
} from './permissions';
import {
  MAX_REALTIME_MESSAGE_BYTES,
  type RealtimeEvent,
  type RealtimeStatus,
  type RealtimeStatusObservable,
  type RealtimeTopic,
  type RealtimeTransport,
} from './types';

const DEFAULT_CHANNEL_NAME = 'lumex_realtime_v1';
const DEFAULT_STORAGE_KEY = 'lumex_realtime_v1_msg';
const MAX_REPLAY_PER_TOPIC = 200;

interface BroadcastEnvelope {
  kind: 'event';
  event: RealtimeEvent;
  nonce: string;
}

export class BroadcastChannelTransport implements RealtimeTransport {
  readonly mode = 'broadcast' as const;
  private readonly channelName: string;
  private readonly storageKey: string;
  private channel: BroadcastChannel | null = null;
  private status: RealtimeStatus = 'offline';
  private readonly statusListeners = new Set<(status: RealtimeStatus) => void>();
  private readonly topicHandlers = new Map<
    RealtimeTopic,
    Set<(event: RealtimeEvent) => void>
  >();
  private readonly replayBuffer = new Map<RealtimeTopic, RealtimeEvent[]>();
  private readonly recentNonces = new Set<string>();
  private connected = false;
  private onStorageBound: ((ev: StorageEvent) => void) | null = null;
  private onOnlineBound: (() => void) | null = null;
  private onOfflineBound: (() => void) | null = null;

  constructor(options?: { channelName?: string; storageKey?: string }) {
    this.channelName = options?.channelName ?? DEFAULT_CHANNEL_NAME;
    this.storageKey = options?.storageKey ?? DEFAULT_STORAGE_KEY;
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

  private recordReplay(event: RealtimeEvent): void {
    const list = this.replayBuffer.get(event.topic) ?? [];
    list.push(event);
    if (list.length > MAX_REPLAY_PER_TOPIC) {
      list.splice(0, list.length - MAX_REPLAY_PER_TOPIC);
    }
    this.replayBuffer.set(event.topic, list);
  }

  private dispatchIncoming(raw: unknown): void {
    if (!this.connected) return;
    if (!raw || typeof raw !== 'object') return;
    const envelope = raw as Partial<BroadcastEnvelope>;
    if (envelope.kind !== 'event' || !envelope.event || !envelope.nonce) return;

    // Deduplicate when both BroadcastChannel and localStorage storage event fire
    if (this.recentNonces.has(envelope.nonce)) return;
    this.recentNonces.add(envelope.nonce);
    if (this.recentNonces.size > 500) {
      const oldest = this.recentNonces.values().next().value;
      if (oldest) this.recentNonces.delete(oldest);
    }

    if (!isWithinMessageSizeLimit(envelope.event, MAX_REALTIME_MESSAGE_BYTES)) {
      return;
    }

    const event = envelope.event;
    this.recordReplay(event);
    const handlers = this.topicHandlers.get(event.topic);
    if (!handlers || handlers.size === 0) return;
    for (const handler of handlers) {
      handler(event);
    }
  }

  async connect(): Promise<void> {
    if (this.connected) return;
    this.connected = true;
    this.setStatus('connecting');

    if (typeof BroadcastChannel !== 'undefined') {
      try {
        this.channel = new BroadcastChannel(this.channelName);
        this.channel.addEventListener('message', (msg: MessageEvent) => {
          this.dispatchIncoming(msg.data);
        });
      } catch {
        this.channel = null;
      }
    }

    if (typeof window !== 'undefined') {
      this.onStorageBound = (ev: StorageEvent) => {
        if (ev.key !== this.storageKey || !ev.newValue) return;
        try {
          const parsed = JSON.parse(ev.newValue) as unknown;
          this.dispatchIncoming(parsed);
        } catch {
          // ignore malformed localStorage frame
        }
      };
      window.addEventListener('storage', this.onStorageBound);

      this.onOnlineBound = () => {
        if (this.connected) this.setStatus('online');
      };
      this.onOfflineBound = () => {
        if (this.connected) this.setStatus('offline');
      };
      window.addEventListener('online', this.onOnlineBound);
      window.addEventListener('offline', this.onOfflineBound);
    }

    const isBrowserOnline =
      typeof navigator !== 'undefined' ? navigator.onLine : true;
    this.setStatus(isBrowserOnline ? 'online' : 'offline');
  }

  disconnect(): void {
    if (!this.connected && !this.channel) return;
    this.connected = false;
    if (this.channel) {
      try {
        this.channel.close();
      } catch {
        // ignore close failure
      }
      this.channel = null;
    }
    if (typeof window !== 'undefined') {
      if (this.onStorageBound) {
        window.removeEventListener('storage', this.onStorageBound);
        this.onStorageBound = null;
      }
      if (this.onOnlineBound) {
        window.removeEventListener('online', this.onOnlineBound);
        this.onOnlineBound = null;
      }
      if (this.onOfflineBound) {
        window.removeEventListener('offline', this.onOfflineBound);
        this.onOfflineBound = null;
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

    this.recordReplay(event);
    const envelope: BroadcastEnvelope = {
      kind: 'event',
      event,
      nonce: `${event.id}:${Date.now()}`,
    };

    if (this.channel) {
      try {
        this.channel.postMessage(envelope);
      } catch {
        // Ignore BroadcastChannel post failure and rely on localStorage fallback
      }
    }

    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        window.localStorage.setItem(this.storageKey, JSON.stringify(envelope));
      } catch {
        // Ignore storage quota / restricted context errors
      }
    }
  }

  subscribe(
    topic: RealtimeTopic,
    handler: (event: RealtimeEvent) => void,
  ): () => void {
    let set = this.topicHandlers.get(topic);
    if (!set) {
      set = new Set();
      this.topicHandlers.set(topic, set);
    }
    set.add(handler);

    return () => {
      const current = this.topicHandlers.get(topic);
      if (!current) return;
      current.delete(handler);
      if (current.size === 0) {
        this.topicHandlers.delete(topic);
      }
    };
  }

  async resync(
    topic: RealtimeTopic,
    lastEventId: string | null,
  ): Promise<void> {
    if (!lastEventId) return;
    const list = this.replayBuffer.get(topic);
    if (!list || list.length === 0) return;
    const idx = list.findIndex((e) => e.id === lastEventId);
    if (idx === -1) return;
    const handlers = this.topicHandlers.get(topic);
    if (!handlers || handlers.size === 0) return;
    for (const missed of list.slice(idx + 1)) {
      for (const handler of handlers) {
        handler(missed);
      }
    }
  }
}
