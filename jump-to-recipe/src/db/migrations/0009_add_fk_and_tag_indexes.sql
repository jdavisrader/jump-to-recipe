CREATE INDEX IF NOT EXISTS "idx_comments_recipe_id" ON "comments" USING btree ("recipe_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_comments_user_id" ON "comments" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_cookbook_collaborators_cookbook_id" ON "cookbook_collaborators" USING btree ("cookbook_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_cookbook_collaborators_user_id" ON "cookbook_collaborators" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_cookbook_recipes_cookbook_id" ON "cookbook_recipes" USING btree ("cookbook_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_cookbook_recipes_recipe_id" ON "cookbook_recipes" USING btree ("recipe_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_cookbooks_owner_id" ON "cookbooks" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_grocery_lists_user_id" ON "grocery_lists" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_recipes_author_id" ON "recipes" USING btree ("author_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_recipes_created_at" ON "recipes" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_recipes_tags" ON "recipes" USING gin ("tags");