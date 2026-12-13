import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getRealtimeClient, useRealtimeEvent, useTopic } from '../../services/realtime';
import type { PresenceUpdatePayload } from '../../services/realtime';
import { useAuthStore } from '../../store/authStore';

export interface ActivePresencePeer extends PresenceUpdatePayload {
  tabId?: string;
}

const HEARTBEAT_INTERVAL_MS = 15_000;
const STALE_PEER_MS = 35_000;

function makePresenceId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `pres-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function useAdminPresence(
  resourceType: 'product' | 'order',
  resourceId: string | undefined,
  isEditing: boolean,
) {
  const user = useAuthStore((s) => s.user);
  const role = useAuthStore((s) => s.role);
  const isStaff = role === 'admin' || role === 'manager';
  const enabled = Boolean(isStaff && user && resourceId);

  useTopic('admin', enabled);

  const [peersByKey, setPeersByKey] = useState<Record<string, ActivePresencePeer>>({});
  const isEditingRef = useRef(isEditing);
  isEditingRef.current = isEditing;

  const publishPresence = useCallback(
    (editing: boolean, left = false) => {
      if (!enabled || !user || !resourceId) return;
      const client = getRealtimeClient();
      void client.publish({
        id: makePresenceId(),
        type: 'presence.update',
        topic: 'admin',
        ts: Date.now(),
        actor: client.buildActor({ name: user.name }),
        seq: client.nextSeq('admin'),
        payload: {
          resourceType,
          resourceId,
          userId: user.id,
          userName: user.name,
          role: user.role,
          editing,
          left,
          lastSeenAt: Date.now(),
        },
      });
    },
    [enabled, user, resourceId, resourceType],
  );

  // Initial announce + heartbeat + unmount leave
  useEffect(() => {
    setPeersByKey({});
    if (!enabled) return;

    publishPresence(isEditingRef.current, false);
    const heartbeat = window.setInterval(() => {
      publishPresence(isEditingRef.current, false);
    }, HEARTBEAT_INTERVAL_MS);

    const pruneTimer = window.setInterval(() => {
      const cutoff = Date.now() - STALE_PEER_MS;
      setPeersByKey((prev) => {
        let changed = false;
        const next: Record<string, ActivePresencePeer> = {};
        for (const [k, peer] of Object.entries(prev)) {
          if (peer.lastSeenAt >= cutoff) {
            next[k] = peer;
          } else {
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }, 10_000);

    return () => {
      window.clearInterval(heartbeat);
      window.clearInterval(pruneTimer);
      publishPresence(false, true);
    };
  }, [enabled, publishPresence]);

  // Publish immediately when editing flag toggles
  useEffect(() => {
    if (!enabled) return;
    publishPresence(isEditing, false);
  }, [enabled, isEditing, publishPresence]);

  // Listen to incoming remote peers
  useRealtimeEvent('presence.update', (event) => {
    if (!enabled || !resourceId) return;
    const p = event.payload;
    if (p.resourceType !== resourceType || p.resourceId !== resourceId) {
      return;
    }
    const peerKey = `${p.userId}::${event.actor.tabId ?? 'tab'}`;
    if (p.left) {
      setPeersByKey((prev) => {
        if (!(peerKey in prev)) return prev;
        const next = { ...prev };
        delete next[peerKey];
        return next;
      });
      return;
    }
    setPeersByKey((prev) => ({
      ...prev,
      [peerKey]: {
        ...p,
        tabId: event.actor.tabId,
      },
    }));
  });

  const viewers = useMemo(
    () =>
      Object.values(peersByKey).filter(
        (p) => Date.now() - p.lastSeenAt <= STALE_PEER_MS,
      ),
    [peersByKey],
  );

  const editingPeers = useMemo(
    () => viewers.filter((p) => p.editing),
    [viewers],
  );

  return { viewers, editingPeers };
}
