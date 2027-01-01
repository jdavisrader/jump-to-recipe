/**
 * @jest-environment node
 */
import sharp from 'sharp';
import * as blobStorage from '../blob-storage';
import { safeFetch, SsrfError } from '../safe-fetch';
import { saveImportedPhoto } from '../save-imported-photo';

jest.mock('../blob-storage', () => ({
  __esModule: true,
  USE_BLOB: true,
  isBlobUrl: jest.requireActual('../blob-storage').isBlobUrl,
  uploadToBlob: jest.fn(),
  deleteFromBlob: jest.fn(),
}));
jest.mock('../safe-fetch', () => ({
  ...jest.requireActual('../safe-fetch'),
  safeFetch: jest.fn(),
}));

const PHOTO_URL = 'https://recipes.example/pie.png?token=secret';
const SAVED_URL = 'https://store.public.blob.vercel-storage.com/uploads/recipes/import_1.jpg';
const fetchMock = safeFetch as jest.Mock;
const uploadMock = blobStorage.uploadToBlob as jest.Mock;

const makePhoto = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .png()
    .toBuffer();
const respondWith = (body: Buffer | string, init?: ResponseInit) =>
  fetchMock.mockResolvedValue(new Response(typeof body === 'string' ? body : new Uint8Array(body), init));

describe('saveImportedPhoto', () => {
  let warn: jest.SpyInstance;

  beforeEach(() => {
    jest.resetAllMocks();
    (blobStorage as { USE_BLOB: boolean }).USE_BLOB = true;
    uploadMock.mockResolvedValue(SAVED_URL);
    warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => warn.mockRestore());

  it('stores a resized JPEG on a white background and returns its address', async () => {
    respondWith(await makePhoto(1000, 3200));

    await expect(saveImportedPhoto(PHOTO_URL)).resolves.toBe(SAVED_URL);

    const [photo, filename, category, contentType] = uploadMock.mock.calls[0];
    expect(await sharp(photo).metadata()).toMatchObject({ format: 'jpeg', width: 500, height: 1600 });
    expect([...(await sharp(photo).raw().toBuffer()).subarray(0, 3)]).toEqual([255, 255, 255]);
    expect(filename).toMatch(/^import_[\w-]+\.jpg$/);
    expect([category, contentType]).toEqual(['recipes', 'image/jpeg']);
  });

  it('does not enlarge small photos', async () => {
    respondWith(await makePhoto(300, 200));
    await saveImportedPhoto(PHOTO_URL);
    expect(await sharp(uploadMock.mock.calls[0][0]).metadata()).toMatchObject({ width: 300, height: 200 });
  });

  it.each(['', '/uploads/recipes/pie.jpg', SAVED_URL])('leaves %j alone', async (url) => {
    await expect(saveImportedPhoto(url)).resolves.toBe(url);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('keeps the link when Blob is not configured', async () => {
    (blobStorage as { USE_BLOB: boolean }).USE_BLOB = false;
    await expect(saveImportedPhoto(PHOTO_URL)).resolves.toBe(PHOTO_URL);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each<[string, () => unknown]>([
    ['the site refuses', () => respondWith('no', { status: 403 })],
    ['the download times out', () => fetchMock.mockRejectedValue(new DOMException('timed out', 'TimeoutError'))],
    ['the address is blocked', () => fetchMock.mockRejectedValue(new SsrfError('blocked'))],
    ['the file is too large', () => respondWith('x', { headers: { 'content-length': '999999999' } })],
    ['the file is not an image', () => respondWith('<html></html>', { headers: { 'content-type': 'image/jpeg' } })],
    ['the file is an SVG', () => respondWith('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>')],
  ])('keeps the link when %s', async (_case, arrange) => {
    arrange();
    await expect(saveImportedPhoto(PHOTO_URL)).resolves.toBe(PHOTO_URL);
    expect(uploadMock).not.toHaveBeenCalled();
    expect(warn.mock.calls.flat().join(' ')).toContain('recipes.example');
    expect(warn.mock.calls.flat().join(' ')).not.toContain('secret');
  });

  it('keeps the link when the upload fails', async () => {
    respondWith(await makePhoto(10, 10));
    uploadMock.mockRejectedValue(new Error('store unavailable'));
    await expect(saveImportedPhoto(PHOTO_URL)).resolves.toBe(PHOTO_URL);
  });
});
