import { pgTable, text, varchar, integer, jsonb, uuid, boolean, index } from 'drizzle-orm/pg-core';
import { pgEnum } from 'drizzle-orm/pg-core';
import { timestamps } from './_utils';
import { sql } from 'drizzle-orm';
import { users } from './users';

// Define enums for recipe properties
export const difficultyEnum = pgEnum('difficulty', ['easy', 'medium', 'hard']);
export const visibilityEnum = pgEnum('visibility', ['public', 'private']);

export const recipes = pgTable('recipes', {
  id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
  title: varchar('title', { length: 500 }).notNull(),
  description: text('description'),
  ingredients: jsonb('ingredients').notNull(),
  instructions: jsonb('instructions').notNull(),
  ingredientSections: jsonb('ingredient_sections'),
  instructionSections: jsonb('instruction_sections'),
  prepTime: integer('prep_time'),
  cookTime: integer('cook_time'),
  servings: integer('servings'),
  difficulty: difficultyEnum('difficulty'),
  tags: text('tags').array(),
  notes: text('notes'),
  imageUrl: text('image_url'),
  sourceUrl: text('source_url'),
  authorId: uuid('author_id').references(() => users.id),
  visibility: visibilityEnum('visibility').default('private').notNull(),
  commentsEnabled: boolean('comments_enabled').default(true).notNull(),
  viewCount: integer('view_count').default(0).notNull(),
  likeCount: integer('like_count').default(0).notNull(),
  ...timestamps,
}, (table) => ({
  authorIdIdx: index('idx_recipes_author_id').on(table.authorId),
  createdAtIdx: index('idx_recipes_created_at').on(table.createdAt),
  tagsIdx: index('idx_recipes_tags').using('gin', table.tags),
}));

export type Recipe = typeof recipes.$inferSelect;
export type NewRecipe = typeof recipes.$inferInsert;