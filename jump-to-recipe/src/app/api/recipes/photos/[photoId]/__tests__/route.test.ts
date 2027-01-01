/**
 * @jest-environment node
 */
import { NextRequest } from 'next/server';
import { DELETE, GET } from '../route';
import { getServerSession } from 'next-auth';
import { db } from '@/db';
import { softDeletePhoto } from '@/lib/photo-operations';

jest.mock('next-auth', () => ({ getServerSession: jest.fn() }));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));
jest.mock('@/lib/photo-operations', () => ({ softDeletePhoto: jest.fn() }));
jest.mock('@/db', () => ({
  db: {
    query: {
      recipePhotos: { findFirst: jest.fn() },
      recipes: { findFirst: jest.fn() },
    },
    select: jest.fn(),
  },
}));

const mockGetServerSession = getServerSession as jest.Mock;
const mockFindPhoto = db.query.recipePhotos.findFirst as jest.Mock;
const mockFindRecipe = db.query.recipes.findFirst as jest.Mock;
const mockSoftDelete = softDeletePhoto as jest.Mock;

const photoId = '123e4567-e89b-12d3-a456-426614174001';
const recipeId = '123e4567-e89b-12d3-a456-426614174002';
const ownerId = '123e4567-e89b-12d3-a456-426614174003';
const photo = { id: photoId, recipeId };

/** getRecipePermission looks up cookbook memberships; none by default. */
function mockNoCookbookMemberships() {
  const chain = {
    from: () => chain,
    innerJoin: () => chain,
    leftJoin: () => chain,
    where: () => Promise.resolve([]),
  };
  (db.select as jest.Mock).mockReturnValue(chain);
}

function callDelete() {
  const request = new NextRequest(`http://localhost/api/recipes/photos/${photoId}`, { method: 'DELETE' });
  return DELETE(request, { params: Promise.resolve({ photoId }) });
}

function callGet() {
  const request = new NextRequest(`http://localhost/api/recipes/photos/${photoId}`);
  return GET(request, { params: Promise.resolve({ photoId }) });
}

describe('/api/recipes/photos/[photoId]', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    mockNoCookbookMemberships();
  });

  describe('DELETE', () => {
    it('requires authentication', async () => {
      mockGetServerSession.mockResolvedValue(null);

      const response = await callDelete();

      expect(response.status).toBe(401);
      expect((await response.json()).error).toBe('Authentication required');
    });

    it('returns 404 for a photo that does not exist', async () => {
      mockGetServerSession.mockResolvedValue({ user: { id: ownerId, role: 'user' } });
      mockFindPhoto.mockResolvedValue(undefined);

      const response = await callDelete();

      expect(response.status).toBe(404);
      expect((await response.json()).error).toBe('Photo not found');
    });

    it('returns 404 when the photo\'s recipe is gone', async () => {
      mockGetServerSession.mockResolvedValue({ user: { id: ownerId, role: 'user' } });
      mockFindPhoto.mockResolvedValue(photo);
      mockFindRecipe.mockResolvedValue(undefined);

      const response = await callDelete();

      expect(response.status).toBe(404);
      expect((await response.json()).error).toBe('Recipe not found');
    });

    it('returns 403 for a user who cannot edit the recipe', async () => {
      mockGetServerSession.mockResolvedValue({ user: { id: 'someone-else', role: 'user' } });
      mockFindPhoto.mockResolvedValue(photo);
      mockFindRecipe.mockResolvedValue({ id: recipeId, authorId: ownerId, visibility: 'public' });

      const response = await callDelete();

      expect(response.status).toBe(403);
      expect((await response.json()).error).toBe('Not authorized to edit this recipe');
      expect(mockSoftDelete).not.toHaveBeenCalled();
    });

    it('lets the recipe owner delete a photo', async () => {
      mockGetServerSession.mockResolvedValue({ user: { id: ownerId, role: 'user' } });
      mockFindPhoto.mockResolvedValue(photo);
      mockFindRecipe.mockResolvedValue({ id: recipeId, authorId: ownerId, visibility: 'private' });
      mockSoftDelete.mockResolvedValue({ success: true, remainingPhotos: [] });

      const response = await callDelete();
      const data = await response.json();

      expect(response.status).toBe(200);
      expect(data.deletedPhotoId).toBe(photoId);
      expect(mockSoftDelete).toHaveBeenCalledWith(photoId, recipeId);
    });

    it('lets an admin delete any photo', async () => {
      mockGetServerSession.mockResolvedValue({ user: { id: 'admin-user', role: 'admin' } });
      mockFindPhoto.mockResolvedValue(photo);
      mockFindRecipe.mockResolvedValue({ id: recipeId, authorId: ownerId, visibility: 'private' });
      mockSoftDelete.mockResolvedValue({ success: true, remainingPhotos: [] });

      const response = await callDelete();
      const data = await response.json();

      expect(response.status).toBe(200);
      expect(data.success).toBe(true);
      expect(data.deletedPhotoId).toBe(photoId);
    });
  });

  describe('GET', () => {
    it('returns 404 for a photo that does not exist', async () => {
      mockGetServerSession.mockResolvedValue(null);
      mockFindPhoto.mockResolvedValue(undefined);

      const response = await callGet();

      expect(response.status).toBe(404);
      expect((await response.json()).error).toBe('Photo not found');
    });

    it('returns the photo of a public recipe without signing in', async () => {
      mockGetServerSession.mockResolvedValue(null);
      mockFindPhoto.mockResolvedValue(photo);
      mockFindRecipe.mockResolvedValue({ id: recipeId, authorId: ownerId, visibility: 'public' });

      const response = await callGet();
      const data = await response.json();

      expect(response.status).toBe(200);
      expect(data.photo.id).toBe(photoId);
    });

    it('returns 403 for a private recipe the user cannot see', async () => {
      mockGetServerSession.mockResolvedValue({ user: { id: 'someone-else', role: 'user' } });
      mockFindPhoto.mockResolvedValue(photo);
      mockFindRecipe.mockResolvedValue({ id: recipeId, authorId: ownerId, visibility: 'private' });

      const response = await callGet();

      expect(response.status).toBe(403);
      expect((await response.json()).error).toBe('Not authorized to view this recipe');
    });
  });
});
