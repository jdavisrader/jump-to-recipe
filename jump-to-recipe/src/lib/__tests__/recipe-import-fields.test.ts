import { parseServings, pickRecipeImage, resolveImportedImageUrl } from '../recipe-import-fields';

describe('parseServings', () => {
  it.each([
    [['8', '8 servings'], 8],
    [['2', '2 single pie crusts'], 2],
    ['4 servings', 4],
    ['Makes 24 cookies', 24],
    [6, 6],
    [['a few', 12], 12],
    ['0', null],
    ['a crowd', null],
    [[], null],
    [undefined, null],
  ])('reads %j as %s', (recipeYield, expected) => {
    expect(parseServings(recipeYield)).toBe(expected);
  });
});

describe('pickRecipeImage', () => {
  it.each([
    ['the original listed after thumbnails', ['/p-225x225.jpg', '/p-320x180.jpg', '/p.jpg'], '/p.jpg'],
    ['the first of several originals', ['/a.jpg?w=1200', '/b.jpg?w=1500'], '/a.jpg?w=1200'],
    ['the largest thumbnail without an original', ['/p-225x225.jpg', '/p-500x500.jpg?v=2', '/p-320x180.jpg'], '/p-500x500.jpg?v=2'],
    ['a plain URL', '/p.jpg', '/p.jpg'],
    ['an ImageObject', { '@type': 'ImageObject', url: '/p.jpg' }, '/p.jpg'],
    ['a list of ImageObjects', [{ url: '/p-225x225.jpg' }, { url: '/p.jpg' }], '/p.jpg'],
    ['nothing when there is no usable image', [null, {}, ''], ''],
    ['nothing when image is missing', undefined, ''],
  ])('picks %s', (_case, image, expected) => {
    expect(pickRecipeImage(image)).toBe(expected);
  });
});

describe('resolveImportedImageUrl', () => {
  const page = 'https://example.com/recipes/pie';

  it.each([
    ['https://any-site.example/pie.jpg?w=1200', 'https://any-site.example/pie.jpg?w=1200'],
    ['http://example.com/pie.jpg', 'https://example.com/pie.jpg'],
    ['/images/pie.jpg', 'https://example.com/images/pie.jpg'],
    ['//cdn.example.com/pie.jpg', 'https://cdn.example.com/pie.jpg'],
    ['', ''],
    ['javascript:alert(1)', ''],
    ['data:image/png;base64,AAAA', ''],
  ])('resolves %j to %j', (imageUrl, expected) => {
    expect(resolveImportedImageUrl(imageUrl, page)).toBe(expected);
  });
});
