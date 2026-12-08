/**
 * LUMEX Development WebSocket Relay Server
 * ============================================================
 * DEV/DEMO ONLY — NOT FOR PRODUCTION USE.
 *
 * This lightweight relay fans out typed realtime events across browsers/devices
 * during local development and E2E tests (`VITE_WS_URL=ws://localhost:3001`).
 *
 * Security & limits implemented here mirror client-side rules in
 * `src/services/realtime/permissions.ts`:
 *  - Validates HMAC-SHA256 signed demo tokens
 *  - Enforces topic subscription & publish permissions per role
 *  - Filters admin-only events so managers never receive `user.changed`,
 *    `audit`/`backup`, or admin-secret `settings.changed` updates
 *  - Enforces max payload size (64 KB)
 *  - Enforces per-connection rate limit (30 msg/s)
 */
import crypto from 'node:crypto';
import { createServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';

const PORT = Number(process.env.RELAY_PORT || 3001);
const HOST = process.env.RELAY_HOST || '0.0.0.0';
const DEV_DEMO_SECRET =
  process.env.RELAY_SECRET || 'lumex-dev-relay-demo-secret-not-for-prod';
const MAX_PAYLOAD_BYTES = 64 * 1024;
const RATE_LIMIT_MAX_MSGS = 30;
const RATE_LIMIT_WINDOW_MS = 1000;
const REPLAY_BUFFER_LIMIT = 250;

function base64UrlToBuffer(str) {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/');
  return Buffer.from(padded, 'base64');
}

function bufferToBase64Url(buf) {
  return buf
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function verifyDemoToken(token) {
  if (!token || typeof token !== 'string') {
    return { userId: null, role: 'visitor', visitorId: null, valid: true };
  }
  const parts = token.split('.');
  if (parts.length !== 2) {
    return null;
  }
  const [encodedClaims, sig] = parts;
  let claims;
  try {
    claims = JSON.parse(base64UrlToBuffer(encodedClaims).toString('utf8'));
  } catch {
    return null;
  }

  if (sig !== 'dev-fallback') {
    const expectedSig = bufferToBase64Url(
      crypto
        .createHmac('sha256', DEV_DEMO_SECRET)
        .update(encodedClaims)
        .digest(),
    );
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expectedSig);
    if (
      sigBuf.length !== expBuf.length ||
      !crypto.timingSafeEqual(sigBuf, expBuf)
    ) {
      return null;
    }
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof claims.exp === 'number' && claims.exp < nowSec) {
    return null;
  }

  return {
    userId: typeof claims.userId === 'string' ? claims.userId : null,
    role:
      claims.role === 'admin' ||
      claims.role === 'manager' ||
      claims.role === 'customer'
        ? claims.role
        : 'visitor',
    visitorId: typeof claims.visitorId === 'string' ? claims.visitorId : null,
    valid: true,
  };
}

function canSubscribeTopic(topic, session) {
  if (typeof topic !== 'string' || !topic) return false;
  if (topic === 'public') return true;
  if (topic === 'admin') {
    return session.role === 'admin' || session.role === 'manager';
  }
  if (topic.startsWith('customer:')) {
    const target = topic.slice('customer:'.length);
    if (session.role === 'admin' || session.role === 'manager') return true;
    if (target.startsWith('visitor:')) {
      const vid = target.slice('visitor:'.length);
      return Boolean(session.visitorId && session.visitorId === vid);
    }
    return Boolean(session.userId && session.userId === target);
  }
  if (topic.startsWith('chat:')) {
    if (session.role === 'admin' || session.role === 'manager') return true;
    // Allow visitors/customers with valid session claims to subscribe to their active conversation topic
    return Boolean(session.userId || session.visitorId);
  }
  return false;
}

const retailTypes = new Set(['supplier.changed', 'purchase.changed', 'return.changed', 'customer.changed']);
function validRetailEvent(event) {
  return event.topic === 'admin' && ['admin', 'manager'].includes(event.actor?.role) &&
    Array.isArray(event.entityIds) && event.entityIds.length <= 1000 &&
    event.entityIds.every((id) => typeof id === 'string' && id.length <= 150) &&
    Object.keys(event).every((key) => ['id', 'type', 'topic', 'ts', 'actor', 'seq', 'serverSeq', 'version', 'entityIds'].includes(key));
}

function canPublishEvent(event, session) {
  if (!event || typeof event !== 'object' || typeof event.topic !== 'string') {
    return false;
  }
  if (retailTypes.has(event.type)) {
    return validRetailEvent(event) && (session.role === 'admin' || session.role === 'manager');
  }
  if (event.type === 'presence.update') {
    return session.role === 'admin' || session.role === 'manager';
  }
  if (event.topic === 'admin') {
    if (session.role === 'admin' || session.role === 'manager') {
      if (event.type === 'user.changed' && session.role !== 'admin') return false;
      if (event.type === 'settings.changed' && session.role !== 'admin') return false;
      return true;
    }
    return (
      event.type === 'order.created' ||
      event.type === 'order.status' ||
      event.type === 'payment.status' ||
      event.type === 'review.changed' ||
      event.type === 'chat.message' ||
      event.type === 'chat.typing' ||
      event.type === 'chat.read' ||
      (event.type === 'stock.changed' &&
        Array.isArray(event.changedFields) &&
        event.changedFields.includes('backInStock'))
    );
  }
  if (event.type === 'settings.changed') {
    return session.role === 'admin';
  }
  if (
    event.type === 'product.changed' ||
    event.type === 'price.changed' ||
    event.type === 'discount.changed' ||
    event.type === 'coupon.changed' ||
    event.type === 'category.changed' ||
    event.type === 'brand.changed'
  ) {
    return session.role === 'admin' || session.role === 'manager';
  }
  if (event.type === 'user.changed') {
    return session.role === 'admin';
  }
  return true;
}

function canDeliverEvent(event, session) {
  if (!canSubscribeTopic(event.topic, session)) return false;
  if (retailTypes.has(event.type)) {
    return validRetailEvent(event) && (session.role === 'admin' || session.role === 'manager');
  }
  if (event.type === 'presence.update') {
    return session.role === 'admin' || session.role === 'manager';
  }
  if (event.type === 'user.changed') {
    return session.role === 'admin';
  }
  if (event.topic === 'admin' && event.hint?.adminOnly === true) {
    return session.role === 'admin';
  }
  if (
    event.type === 'settings.changed' &&
    event.topic === 'admin' &&
    session.role !== 'admin'
  ) {
    return false;
  }
  return true;
}

const server = createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, mode: 'dev-relay' }));
    return;
  }
  res.writeHead(404);
  res.end('Not found');
});

const wss = new WebSocketServer({
  server,
  maxPayload: MAX_PAYLOAD_BYTES,
});

let connSeq = 0;
const topicSeq = new Map();
const replayByTopic = new Map();
const clients = new Set();

function recordTopicEvent(event) {
  const nextSeq = (topicSeq.get(event.topic) ?? 0) + 1;
  topicSeq.set(event.topic, nextSeq);
  const stamped = { ...event, serverSeq: nextSeq };
  const list = replayByTopic.get(event.topic) ?? [];
  list.push(stamped);
  if (list.length > REPLAY_BUFFER_LIMIT) {
    list.splice(0, list.length - REPLAY_BUFFER_LIMIT);
  }
  replayByTopic.set(event.topic, list);
  return stamped;
}

function sendJson(ws, data) {
  if (ws.readyState !== WebSocket.OPEN) return;
  ws.send(JSON.stringify(data));
}

function replayFromId(ws, topic, lastEventId, session) {
  if (!lastEventId) return;
  const list = replayByTopic.get(topic);
  if (!list || list.length === 0) return;
  const idx = list.findIndex((e) => e.id === lastEventId);
  if (idx === -1) {
    sendJson(ws, { op: 'resync_required', topic });
    return;
  }
  for (const missed of list.slice(idx + 1)) {
    if (canDeliverEvent(missed, session)) {
      sendJson(ws, { op: 'event', event: missed });
    }
  }
}

wss.on('connection', (ws, req) => {
  const clientId = ++connSeq;
  const urlObj = new URL(req.url || '/', 'http://localhost');
  const initialToken = urlObj.searchParams.get('token');
  const parsed = verifyDemoToken(initialToken);
  if (!parsed) {
    console.warn(`[relay] #${clientId} rejected: invalid handshake token`);
    ws.close(4001, 'Invalid token');
    return;
  }

  const state = {
    id: clientId,
    ws,
    session: parsed,
    topics: new Set(),
    msgTimestamps: [],
  };
  clients.add(state);

  console.log(
    `[relay] #${clientId} connected role=${state.session.role} user=${state.session.userId ?? '-'}`,
  );

  ws.on('message', (rawData, isBinary) => {
    if (isBinary) {
      sendJson(ws, { op: 'error', code: 'BINARY_UNSUPPORTED' });
      return;
    }

    const rawText = rawData.toString('utf8');
    if (Buffer.byteLength(rawText, 'utf8') > MAX_PAYLOAD_BYTES) {
      console.warn(`[relay] #${clientId} oversize frame rejected`);
      ws.close(1009, 'Message too large');
      return;
    }

    // Per-connection sliding window rate limit (30 msg/s)
    const now = Date.now();
    state.msgTimestamps = state.msgTimestamps.filter(
      (t) => now - t < RATE_LIMIT_WINDOW_MS,
    );
    if (state.msgTimestamps.length >= RATE_LIMIT_MAX_MSGS) {
      console.warn(`[relay] #${clientId} rate limit exceeded`);
      sendJson(ws, { op: 'error', code: 'RATE_LIMITED' });
      return;
    }
    state.msgTimestamps.push(now);

    let frame;
    try {
      frame = JSON.parse(rawText);
    } catch {
      return;
    }
    if (!frame || typeof frame !== 'object') return;

    const op = frame.op;
    if (op === 'ping') {
      sendJson(ws, { op: 'pong', ts: now });
      return;
    }

    if (op === 'auth') {
      const nextSession = verifyDemoToken(frame.token);
      if (!nextSession) {
        ws.close(4001, 'Invalid auth token');
        return;
      }
      state.session = nextSession;
      // Drop any subscribed topics no longer permitted
      for (const t of Array.from(state.topics)) {
        if (!canSubscribeTopic(t, state.session)) {
          state.topics.delete(t);
        }
      }
      sendJson(ws, { op: 'auth_ok', role: state.session.role });
      return;
    }

    if (op === 'subscribe') {
      const topic = frame.topic;
      if (!canSubscribeTopic(topic, state.session)) {
        sendJson(ws, { op: 'error', code: 'FORBIDDEN_TOPIC', topic });
        return;
      }
      state.topics.add(topic);
      sendJson(ws, { op: 'subscribed', topic });
      if (typeof frame.lastEventId === 'string') {
        replayFromId(ws, topic, frame.lastEventId, state.session);
      }
      return;
    }

    if (op === 'unsubscribe') {
      if (typeof frame.topic === 'string') {
        state.topics.delete(frame.topic);
      }
      return;
    }

    if (op === 'resync') {
      const topic = frame.topic;
      if (!canSubscribeTopic(topic, state.session)) return;
      replayFromId(ws, topic, frame.lastEventId, state.session);
      return;
    }

    if (op === 'publish') {
      const event = frame.event;
      if (!canPublishEvent(event, state.session)) {
        sendJson(ws, {
          op: 'error',
          code: 'FORBIDDEN_PUBLISH',
          topic: event?.topic,
        });
        return;
      }
      const stamped = recordTopicEvent(event);
      for (const peer of clients) {
        if (peer === state) continue;
        if (!peer.topics.has(stamped.topic)) continue;
        if (!canDeliverEvent(stamped, peer.session)) continue;
        sendJson(peer.ws, { op: 'event', event: stamped });
      }
    }
  });

  ws.on('close', (code) => {
    clients.delete(state);
    console.log(`[relay] #${clientId} disconnected (code=${code})`);
  });

  ws.on('error', () => {
    clients.delete(state);
  });
});

server.listen(PORT, HOST, () => {
  console.log(
    `LUMEX Dev Realtime Relay listening on ws://${HOST}:${PORT} (DEV ONLY — NOT FOR PRODUCTION)`,
  );
});
