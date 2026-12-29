import { MigrationInterface, QueryRunner } from "typeorm";

export class AddArticleViewsDaily1760200000000 implements MigrationInterface {
  name = "AddArticleViewsDaily1760200000000";

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS "article_views_daily" (
        "date" date NOT NULL,
        "articleId" uuid NOT NULL,
        "views" integer NOT NULL DEFAULT 0,
        CONSTRAINT "PK_article_views_daily" PRIMARY KEY ("date", "articleId")
      )
    `);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_article_views_daily_views" ON "article_views_daily" ("views")`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP INDEX IF EXISTS "IDX_article_views_daily_views"`);
    await q.query(`DROP TABLE IF EXISTS "article_views_daily"`);
  }
}