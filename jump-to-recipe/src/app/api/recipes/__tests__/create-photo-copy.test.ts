/**
 * @jest-environment node
 */
import { NextRequest } from 'next/server';
import { getServerSession } from 'next-auth';
import { db } from '@/db';
import { discardImportedPhoto, saveImportedPhoto } from '@/lib/save-imported-photo';
import { POST } from '../route';

jest.mock('next-auth');
jest.mock('@/lib/auth', () => ({ authOptions: {} }));
jest.mock('@/db', () => ({ db: { insert: jest.fn() } }));
jest.mock('@/lib/save-imported-photo');

const LINK = 'https://recipes.example/pie.jpg';
const COPY = 'https://store.public.blob.vercel-storage.com/uploads/recipes/import_1.jpg';
const saveMock = saveImportedPhoto as jest.Mock;
const returning = jest.fn();
const values = jest.fn();

const createRecipe = (overrides = {}) =>
  POST(
    new NextRequest('http://localhost/api/recipes', {
      method: 'POST',
      body: JSON.stringify({
        title: 'Pie',
        ingredients: [{ id: '123e4567-e89b-12d3-a456-426614174000', name: 'Flour', amount: 2, unit: 'cup', position: 0 }],
        instructions: [{ id: '123e4567-e89b-12d3-a456-426614174001', step: 1, content: 'Bake.', position: 0 }],
        imageUrl: LINK,
        ...overrides,
      }),
    })
  );

describe('POST /api/recipes photo copy', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
    (getServerSession as jest.Mock).mockResolvedValue({ user: { id: 'user-1' } });
    values.mockReturnValue({ returning });
    (db.insert as jest.Mock).mockReturnValue({ values });
    returning.mockResolvedValue([{ id: 'recipe-1', title: 'Pie' }]);
    saveMock.mockResolvedValue(COPY);
  });
  afterEach(() => jest.restoreAllMocks());

  it('saves the address of our copy', async () => {
    expect((await createRecipe()).status).toBe(201);
    expect(saveMock).toHaveBeenCalledWith(LINK);
    expect(values).toHaveBeenCalledWith(expect.objectContaining({ title: 'Pie', imageUrl: COPY }));
  });

  it('copies nothing for an invalid recipe or one without a photo', async () => {
    expect((await createRecipe({ title: '' })).status).toBe(400);
    expect((await createRecipe({ imageUrl: null })).status).toBe(201);
    expect(saveMock).not.toHaveBeenCalled();
  });

  it('removes the copy when the recipe cannot be saved', async () => {
    returning.mockRejectedValue(new Error('db down'));
    expect((await createRecipe()).status).toBe(500);
    expect(discardImportedPhoto).toHaveBeenCalledWith(COPY);
  });

  it('removes nothing when the recipe kept its link', async () => {
    saveMock.mockResolvedValue(LINK);
    returning.mockRejectedValue(new Error('db down'));
    expect((await createRecipe()).status).toBe(500);
    expect(discardImportedPhoto).not.toHaveBeenCalled();
  });
});
