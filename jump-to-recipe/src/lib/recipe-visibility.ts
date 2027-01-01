import { eq, sql, type SQL } from 'drizzle-orm';
import { recipes } from '@/db/schema/recipes';

/**
 * WHERE condition for recipe lists: anyone sees public recipes, and a
 * signed-in user also sees their own private ones.
 */
export function visibleRecipesCondition(userId: string | null | undefined): SQL {
  if (!userId) {
    return eq(recipes.visibility, 'public');
  }
  return sql`(${recipes.visibility} = 'public' OR ${recipes.authorId} = ${userId})`;
}
