/**
 * @jest-environment node
 */
import { NextRequest } from 'next/server';
import { PATCH } from '../reorder/route';
import { getServerSession } from 'next-auth';
import { db } from '@/db';
import { reorderRecipePhotos } from '@/lib/photo-operations';

jest.mock('next-auth', () => ({ getServerSession: jest.fn() }));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));
jest.mock('@/lib/photo-operations', () => ({ reorderRecipePhotos: jest.fn() }));
jest.mock('@/db', () => ({
  db: {
    query: {
      recipes: { findFirst: jest.fn() },
      recipePhotos: { findMany: jest.fn() },
    },
    select: jest.fn(),
  },
}));

const mockGetServerSession = getServerSession as jest.Mock;
const mockFindRecipe = db.query.recipes.findFirst as jest.Mock;
const mockFindPhotos = db.query.recipePhotos.findMany as jest.Mock;
const mockReorder = reorderRecipePhotos as jest.Mock;

const recipeId = '123e4567-e89b-12d3-a456-426614174002';
const ownerId = '123e4567-e89b-12d3-a456-426614174003';
const photoA = '123e4567-e89b-12d3-a456-42661417000a';
const photoB = '123e4567-e89b-12d3-a456-42661417000b';
const ownedRecipe = { id: recipeId, authorId: ownerId, visibility: 'private' };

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

function callPatch(body: unknown) {
  const request = new NextRequest(`http://localhost/api/recipes/${recipeId}/photos/reorder`, {
    method: 'PATCH',
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
  return PATCH(request, { params: Promise.resolve({ id: recipeId }) });
}

function signInAsOwner() {
  mockGetServerSession.mockResolvedValue({ user: { id: ownerId, role: 'user' } });
  mockFindRecipe.mockResolvedValue(ownedRecipe);
}

describe('PATCH /api/recipes/[id]/photos/reorder', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    mockNoCookbookMemberships();
  });

  it('requires authentication', async () => {
    mockGetServerSession.mockResolvedValue(null);

    const response = await callPatch({ photoOrders: [{ id: photoA, position: 0 }] });

    expect(response.status).toBe(401);
    expect((await response.json()).error).toBe('Authentication required');
  });

  it('returns 404 for a recipe that does not exist', async () => {
    mockGetServerSession.mockResolvedValue({ user: { id: ownerId, role: 'user' } });
    mockFindRecipe.mockResolvedValue(undefined);

    const response = await callPatch({ photoOrders: [{ id: photoA, position: 0 }] });

    expect(response.status).toBe(404);
    expect((await response.json()).error).toBe('Recipe not found');
  });

  it('returns 403 for a user who cannot edit the recipe', async () => {
    mockGetServerSession.mockResolvedValue({ user: { id: 'someone-else', role: 'user' } });
    mockFindRecipe.mockResolvedValue(ownedRecipe);

    const response = await callPatch({ photoOrders: [{ id: photoA, position: 0 }] });

    expect(response.status).toBe(403);
    expect((await response.json()).error).toBe('Not authorized to edit this recipe');
    expect(mockReorder).not.toHaveBeenCalled();
  });

  it('rejects photo IDs that are not UUIDs', async () => {
    signInAsOwner();

    const response = await callPatch({ photoOrders: [{ id: 'invalid-uuid', position: 0 }] });
    const data = await response.json();

    expect(response.status).toBe(400);
    expect(data.error).toBe('Invalid request data');
    expect(data.details).toBeDefined();
  });

  it('rejects an empty photoOrders array', async () => {
    signInAsOwner();

    const response = await callPatch({ photoOrders: [] });

    expect(response.status).toBe(400);
    expect((await response.json()).error).toBe('Invalid request data');
  });

  it('rejects malformed JSON', async () => {
    signInAsOwner();

    const response = await callPatch('invalid json');

    expect(response.status).toBe(400);
    expect((await response.json()).error).toBe('Invalid JSON in request body');
  });

  it('reorders the photos for the owner', async () => {
    signInAsOwner();
    mockFindPhotos.mockResolvedValue([{ id: photoA }, { id: photoB }]);
    mockReorder.mockResolvedValue({ success: true, updatedPhotos: [{ id: photoA }, { id: photoB }] });

    const photoOrders = [{ id: photoB, position: 0 }, { id: photoA, position: 1 }];
    const response = await callPatch({ photoOrders });
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.updatedCount).toBe(2);
    expect(mockReorder).toHaveBeenCalledWith(recipeId, photoOrders);
  });
});
