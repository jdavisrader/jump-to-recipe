/**
 * next/image only rejects unlisted hosts outside NODE_ENV=test, so these check
 * that each component asks for the original photo instead of a resized one.
 */
import { render, screen } from '@testing-library/react';
import { CookbookImage } from '@/components/cookbooks/cookbook-image';
import { RecipeImage } from '@/components/recipes/recipe-image';
import { ImageUpload } from '@/components/ui/image-upload';

const src = 'https://unlisted-site.example/casserole.jpg';

it.each([
  ['RecipeImage', <RecipeImage key="r" src={src} alt="photo" />],
  ['CookbookImage', <CookbookImage key="c" src={src} alt="photo" />],
  ['ImageUpload', <ImageUpload key="u" category="recipes" value={src} onChange={() => {}} />],
])('%s loads a photo from an unlisted site directly', (_name, element) => {
  render(element);
  expect(screen.getByRole('img')).toHaveAttribute('src', src);
});
