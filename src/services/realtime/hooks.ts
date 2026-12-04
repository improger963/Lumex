import { useEffect, useRef, useState } from 'react';
import { getRealtimeClient } from './RealtimeClient';
import type {
  RealtimeEventByType,
  RealtimeEventType,
  RealtimeMode,
  RealtimeStatus,
  RealtimeTopic,
} from './types';

export function useRealtimeStatus(): {
  status: RealtimeStatus;
  mode: RealtimeMode;
} {
  const client = getRealtimeClient();
  const [status, setStatus] = useState<RealtimeStatus>(() => client.status);

  useEffect(() => {
    setStatus(client.status);
    return client.subscribeStatus((next) => {
      setStatus(next);
    });
  }, [client]);

  return {
    status,
    mode: client.mode,
  };
}

export function useTopic(topic: RealtimeTopic | null | undefined, enabled = true): void {
  const client = getRealtimeClient();

  useEffect(() => {
    if (!enabled || !topic) return;
    return client.acquireTopic(topic);
  }, [client, topic, enabled]);
}

export function useRealtimeEvent<T extends RealtimeEventType>(
  type: T,
  handler: (event: RealtimeEventByType<T>) => void,
  enabled = true,
): void {
  const client = getRealtimeClient();
  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  useEffect(() => {
    if (!enabled) return;
    return client.subscribeEventType(type, (event) => {
      handlerRef.current(event);
    });
  }, [client, type, enabled]);
}
