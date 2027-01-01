import { mustLoadImageDirectly } from '../image-hosts';

describe('mustLoadImageDirectly', () => {
  it.each([
    'https://www.allrecipes.com/pie.jpg',
    'https://i0.wp.com/site.com/pie.jpg',
    'https://abc.public.blob.vercel-storage.com/uploads/pie.jpg',
    '/uploads/recipes/pie.jpg',
    '/recipe-placeholder.jpg',
  ])('lets Next.js resize %s', (src) => {
    expect(mustLoadImageDirectly(src)).toBe(false);
  });

  it.each([
    'https://handletheheat.com/pie.png',
    'http://www.allrecipes.com/pie.jpg',
    'https://a.b.wp.com/pie.jpg',
    'https://wp.com/pie.jpg',
    'https://evilwp.com/pie.jpg',
    'https://',
  ])('loads %s directly', (src) => {
    expect(mustLoadImageDirectly(src)).toBe(true);
  });
});
