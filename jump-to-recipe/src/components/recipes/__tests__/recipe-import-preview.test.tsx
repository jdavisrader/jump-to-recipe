import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useSession } from 'next-auth/react';
import { RecipeImportForm } from '../recipe-import-form';
import { createRecipeSchema } from '@/lib/validations/recipe';
import type { NewRecipeInput } from '@/types/recipe';

jest.mock('next-auth/react');

// Same shape as the import API's response: parsed by createRecipeSchema,
// which drops id, createdAt and updatedAt because nothing is saved yet.
const importResponse = createRecipeSchema.parse({
  id: 'dropped-by-schema',
  updatedAt: new Date(),
  title: 'French Silk Pie',
  description: 'Chocolate pie.',
  ingredients: [
    { id: '7b0c1c1e-6b0a-4b53-9d2b-6d3f6b1f0a11', name: 'Oreos', amount: 24, unit: '', position: 0 },
  ],
  instructions: [
    { id: '7b0c1c1e-6b0a-4b53-9d2b-6d3f6b1f0a12', step: 1, content: 'Crush the Oreos.', position: 0 },
  ],
  sourceUrl: 'https://example.com/pie',
  imageUrl: 'https://not-in-the-allowlist.example/pie.jpg',
}) as NewRecipeInput;

describe('Recipe import preview', () => {
  const onImport = jest.fn().mockResolvedValue(undefined);

  beforeEach(async () => {
    jest.clearAllMocks();
    (useSession as jest.Mock).mockReturnValue({ data: { user: { id: 'u1' } }, status: 'authenticated' });
    global.fetch = jest.fn();

    render(<RecipeImportForm onPreview={async () => importResponse} onImport={onImport} />);
    await userEvent.type(screen.getByLabelText('Recipe URL'), 'https://example.com/pie');
    await userEvent.click(screen.getByRole('button', { name: /preview recipe/i }));
    await screen.findByRole('heading', { level: 1, name: 'French Silk Pie' });
  });

  it('shows the recipe without the parts that need a saved recipe', () => {
    expect(screen.getByText('Crush the Oreos.')).toBeInTheDocument();
    expect(screen.queryByText(/Updated/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /cookbook/i })).not.toBeInTheDocument();
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('loads a photo from an unlisted site directly', () => {
    expect(screen.getByAltText('French Silk Pie')).toHaveAttribute('src', importResponse.imageUrl);
  });

  it('imports the previewed recipe', async () => {
    await userEvent.click(screen.getByRole('button', { name: /^import recipe/i }));

    expect(onImport).toHaveBeenCalledWith(expect.objectContaining({ title: 'French Silk Pie' }));
  });
});
