/**
 * V9 §1–§3 transport isolation.
 *
 * The CMS, the media library and the communication inbox are authoritative only
 * under `VITE_API_TRANSPORT=http`. Offline, every backend-only primitive must
 * reject loudly: a demo row presented as copy an operator published, or a data URL
 * posted to a disk as if it were bytes, are the two failures these surfaces cannot
 * afford (§5 — never silently fall back to mock data).
 */
import { describe, expect, it } from 'vitest';
import { isChatOrderLinkSupported } from '../../hooks/useCommunication';
import { chatTransport } from '../http/chatTransport';
import { contentTransport } from '../http/contentTransport';
import { mediaTransport } from '../http/mediaTransport';
import { notificationTransport } from '../http/notificationTransport';
import { ordersTransport } from '../http/ordersTransport';

const DATA_URL = 'data:image/webp;base64,AAAAAAAA';
const ALT = { hy: '', ru: '' };

describe('V9 demo mode refuses what only the server can do', () => {
  it('reports demo mode on every V9 transport', () => {
    expect(contentTransport.isBackend()).toBe(false);
    expect(chatTransport.isBackend()).toBe(false);
    expect(mediaTransport.isBackend()).toBe(false);
    expect(notificationTransport.isBackend()).toBe(false);
    expect(ordersTransport.isBackend()).toBe(false);
    // The §3 order link is a column on the conversation row and the server
    // validates the order id, so the demo has nothing to validate against.
    expect(isChatOrderLinkSupported()).toBe(false);
  });

  it('refuses to link a thread to an order it cannot verify exists', async () => {
    await expect(
      chatTransport.updateConversation('thread-1', { orderId: '12' }),
    ).rejects.toThrow(/VITE_API_TRANSPORT=http/);
  });

  it('refuses media storage concerns the demo does not have', async () => {
    // Replacement swaps real bytes; the demo asset IS a data URL held by the screen.
    await expect(
      mediaTransport.replace('asset-1', new File(['x'], 'a.webp', { type: 'image/webp' })),
    ).rejects.toThrow(/VITE_API_TRANSPORT=http/);
    await expect(
      mediaTransport.upload({ url: DATA_URL, filename: 'a.webp', alt: ALT, visibility: 'private' }),
    ).rejects.toThrow(/VITE_API_TRANSPORT=http/);
    await expect(
      mediaTransport.updateAlt('asset-1', ALT, 'heroes'),
    ).rejects.toThrow(/VITE_API_TRANSPORT=http/);
  });

  it('refuses an upload that carries no source at all', async () => {
    await expect(
      mediaTransport.upload({ filename: 'a.webp', alt: ALT }),
    ).rejects.toMatchObject({ status: 400, code: 'MEDIA_SOURCE_REQUIRED' });
  });

  it('refuses the raw order directory the chat order picker reads', async () => {
    // The picker needs the server's numeric order id; `adminGetOrders` hands the
    // screens the display number instead, so the two must not share a payload.
    await expect(ordersTransport.rawAdminListOrders({ pageSize: 8 })).rejects.toThrow(
      /VITE_API_TRANSPORT=http/,
    );
  });
});