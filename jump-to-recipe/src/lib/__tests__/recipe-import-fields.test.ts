import { parseServings, resolveImportedImageUrl } from '../recipe-import-fields';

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
