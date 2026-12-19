/**
 * V9 §2 — the media upload contract.
 *
 * The HTTP media module is mocked so the branch under test runs without a
 * server: a screen that posts only a data URL is refused with
 * `MEDIA_FILE_REQUIRED` rather than sending the base64 string as if it were
 * bytes, while a screen that hands over a real `File` posts it as multipart.
 */
import { describe, expect, it, vi } from 'vitest';
import type { BackendMediaAsset } from '../http/media';
import { uploadMediaAsset } from '../http/media';
import { mediaTransport } from '../http/mediaTransport';

vi.mock('../http/media', () => ({ uploadMediaAsset: vi.fn() }));

const DATA_URL = 'data:image/webp;base64,AAAAAAAA';
const ALT = { hy: '', ru: '' };

const STORED: BackendMediaAsset = {
  id: 'asset-1',
  url: '/storage/media/heroes/a.webp',
  filename: 'a.webp',
  alt: ALT,
  createdAt: '2026-12-17T09:00:00',
  folder: 'heroes',
  visibility: 'public',
};

describe('V9 media upload demands the real file', () => {
  it('refuses an upload whose only source is a data URL', async () => {
    await expect(
      mediaTransport.upload({ url: DATA_URL, filename: 'a.webp', alt: ALT }),
    ).rejects.toMatchObject({ status: 400, code: 'MEDIA_FILE_REQUIRED' });
    expect(uploadMediaAsset).not.toHaveBeenCalled();
  });

  it('posts the actual bytes for a real file', async () => {
    vi.mocked(uploadMediaAsset).mockResolvedValue(STORED);
    const file = new File(['bytes'], 'hero.webp', { type: 'image/webp' });

    await expect(
      mediaTransport.upload({ file, filename: 'hero.webp', alt: ALT, folder: 'heroes' }),
    ).resolves.toBe(STORED);

    expect(uploadMediaAsset).toHaveBeenCalledWith({
      file,
      filename: 'hero.webp',
      alt: ALT,
      folder: 'heroes',
    });
  });
});