import { AppDataSource } from "../../Config/database";
import { Article, ArticleStatus } from "../../Entities/Articles";
import { AuditLog, AuditAction, AuditEntity } from "../../Entities/Auditlog";
import { Media } from "../../Entities/Media";
import { In } from "typeorm";

const articleRepo = () => AppDataSource.getRepository(Article);
const auditRepo = () => AppDataSource.getRepository(AuditLog);

// Calendar day in Kigali (UTC+2, no DST) as "YYYY-MM-DD"
const KIGALI_OFFSET_MS = 2 * 60 * 60 * 1000;
const dayKey = (d: Date) => new Date(d.getTime() + KIGALI_OFFSET_MS).toISOString().slice(0, 10);
const addDays = (key: string, n: number) => {
  const d = new Date(`${key}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

const generateSlug = (title: string) =>
  title.toLowerCase().trim().replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, "") +
  "-" + Date.now();

export class ArticleService {

  // ── Create ──
  async create(data: Partial<Article> & { galleryMediaIds?: string[] }, userId?: string) {
    const { galleryMediaIds, ...articleData } = data;
    const slug = generateSlug(data.title!);
    if (!userId) {
  throw new Error("Authenticated user is required to create an article");
}

const article = articleRepo().create({
  ...articleData,
  slug,
  createdBy: { id: userId },
  createdById: userId,
});
    if (article.status === ArticleStatus.PUBLISHED && !article.publishedAt) article.publishedAt = new Date();

    if (galleryMediaIds && galleryMediaIds.length > 0) {
      article.media = await AppDataSource.getRepository(Media).findBy({ id: In(galleryMediaIds) });
    }

    await articleRepo().save(article);

    await auditRepo().save(auditRepo().create({
      action: AuditAction.CREATE,
      entity: AuditEntity.ARTICLE,
      entityId: article.id,
      newValue: article as any,
      performedById: userId,
    }));

    return article;
  }

  // ── Get all ──
async getAll(query: {
  status?: ArticleStatus;
  categoryId?: string;
  authorId?: string;
  isFeatured?: boolean;
  isBreaking?: boolean;
  search?: string;
  page?: number;
  limit?: number;
} = {}) {
  const page = query.page || 1;
  const limit = query.limit || 10;
  const skip = (page - 1) * limit;

  const qb = articleRepo()
    .createQueryBuilder("article")
    .leftJoin("article.createdBy", "creator")
    .addSelect([
      "creator.id",
      "creator.firstName",
      "creator.lastName",
      "creator.avatar",
    ])
    .leftJoinAndSelect("article.author", "author")
    .leftJoinAndSelect("article.category", "category")
    .leftJoinAndSelect("article.coverMedia", "coverMedia")
    .orderBy("article.createdAt", "DESC")
    .addOrderBy("article.id", "DESC")
    .skip(skip)
    .take(limit);

  if (query.status) {
    qb.andWhere("article.status = :status", {
      status: query.status,
    });
  }

  if (query.categoryId) {
    qb.andWhere("article.categoryId = :categoryId", {
      categoryId: query.categoryId,
    });
  }

  if (query.authorId) {
    qb.andWhere("article.authorId = :authorId", {
      authorId: query.authorId,
    });
  }

  if (query.isFeatured !== undefined) {
    qb.andWhere("article.isFeatured = :isFeatured", {
      isFeatured: query.isFeatured,
    });
  }

  if (query.isBreaking !== undefined) {
    qb.andWhere("article.isBreaking = :isBreaking", {
      isBreaking: query.isBreaking,
    });
  }

  if (query.search?.trim()) {
    qb.andWhere("article.title ILIKE :search", {
      search: `%${query.search.trim()}%`,
    });
  }

  const [articles, total] = await qb.getManyAndCount();

  return {
    articles,
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
  };
}
  // ── Get one ──
  async getOne(id: string) {
    const article = await articleRepo().findOne({
      where: { id },
      relations: { author: true, media: true, coverMedia: true, createdBy: true, category: true }
    });
    if (!article) throw new Error("Article not found");

    // NOTE: no view counting here — this is the admin/edit lookup.
    // Public reads are counted in getPublicBySlug.

    return article;
  }

  // ── Get by slug ──
  async getBySlug(slug: string) {
    const article = await articleRepo().findOne({
      where: { slug },
      relations: { author: true, media: true, coverMedia: true, category: true },
    });
    if (!article) throw new Error("Article not found");
    return article;
  }

  // ── Update ──
  async update(id: string, data: Partial<Article> & { galleryMediaIds?: string[] }, userId?: string) {
    const article = await articleRepo().findOne({ where: { id }, relations: { media: true } });
    if (!article) throw new Error("Article not found");

    const { galleryMediaIds, ...articleData } = data;
    const previous = { ...article };
    Object.assign(article, articleData);
    if (article.status === ArticleStatus.PUBLISHED && !article.publishedAt) article.publishedAt = new Date();

    if (galleryMediaIds !== undefined) {
      article.media = galleryMediaIds.length > 0
        ? await AppDataSource.getRepository(Media).findBy({ id: In(galleryMediaIds) })
        : [];
    }

    await articleRepo().save(article);

    await auditRepo().save(auditRepo().create({
      action: AuditAction.UPDATE,
      entity: AuditEntity.ARTICLE,
      entityId: id,
      previousValue: previous as any,
      newValue: article as any,
      performedById: userId,
    }));

    return article;
  }

  // ── Publish ──
  async publish(id: string, userId?: string) {
    const article = await articleRepo().findOne({ where: { id } });
    if (!article) throw new Error("Article not found");

    article.status = ArticleStatus.PUBLISHED;
    article.publishedAt = new Date();
    await articleRepo().save(article);

    await auditRepo().save(auditRepo().create({
      action: AuditAction.PUBLISH,
      entity: AuditEntity.ARTICLE,
      entityId: id,
      performedById: userId,
    }));

    return article;
  }

  // ── Unpublish ──
  async unpublish(id: string, userId?: string) {
    const article = await articleRepo().findOne({ where: { id } });
    if (!article) throw new Error("Article not found");

    article.status = ArticleStatus.DRAFT;
    await articleRepo().save(article);

    await auditRepo().save(auditRepo().create({
      action: AuditAction.UNPUBLISH,
      entity: AuditEntity.ARTICLE,
      entityId: id,
      performedById: userId,
    }));

    return article;
  }

  // ── Schedule ──
  async schedule(id: string, scheduledAt: Date, userId?: string) {
    const article = await articleRepo().findOne({ where: { id } });
    if (!article) throw new Error("Article not found");

    article.status = ArticleStatus.SCHEDULED;
    article.scheduledAt = scheduledAt;
    await articleRepo().save(article);

    await auditRepo().save(auditRepo().create({
      action: AuditAction.UPDATE,
      entity: AuditEntity.ARTICLE,
      entityId: id,
      newValue: { scheduledAt } as any,
      performedById: userId,
    }));

    return article;
  }

  // ── Archive ──
  async archive(id: string, userId?: string) {
    const article = await articleRepo().findOne({ where: { id } });
    if (!article) throw new Error("Article not found");

    article.status = ArticleStatus.ARCHIVED;
    await articleRepo().save(article);

    await auditRepo().save(auditRepo().create({
      action: AuditAction.ARCHIVE,
      entity: AuditEntity.ARTICLE,
      entityId: id,
      performedById: userId,
    }));

    return article;
  }

  // ── Delete ──
  async delete(id: string, userId?: string) {
    const article = await articleRepo().findOne({ where: { id } });
    if (!article) throw new Error("Article not found");

    await auditRepo().save(auditRepo().create({
      action: AuditAction.DELETE,
      entity: AuditEntity.ARTICLE,
      entityId: id,
      previousValue: article as any,
      performedById: userId,
    }));

    await articleRepo().remove(article);
    return { message: "Article deleted successfully" };
  }

  // ── Get stats ──
  async getStats() {
    const total = await articleRepo().count();
    const published = await articleRepo().count({ where: { status: ArticleStatus.PUBLISHED } });
    const draft = await articleRepo().count({ where: { status: ArticleStatus.DRAFT } });
    const scheduled = await articleRepo().count({ where: { status: ArticleStatus.SCHEDULED } });
    const inReview = await articleRepo().count({ where: { status: ArticleStatus.IN_REVIEW } });

    return { total, published, draft, scheduled, inReview };
  }
  // ── Public methods for frontend website ──
  async getPublicAll(query: {
    categoryId?: string;
    search?: string;
    page?: number;
    limit?: number;
  } = {}) {
    const page = query.page || 1;
    const limit = query.limit || 10;
    const skip = (page - 1) * limit;

    const qb = articleRepo()
      .createQueryBuilder("article")
      .leftJoinAndSelect("article.author", "author")
      .leftJoinAndSelect("article.coverMedia", "coverMedia")
      .leftJoinAndSelect("article.category", "category")
      .where("article.status = :status", { status: ArticleStatus.PUBLISHED })
      .orderBy("article.publishedAt", "DESC")
      .skip(skip)
      .take(limit);

    if (query.categoryId) qb.andWhere("article.categoryId = :categoryId", { categoryId: query.categoryId });
    if (query.search) qb.andWhere("article.title ILIKE :search", { search: `%${query.search}%` });

    const [articles, total] = await qb.getManyAndCount();

    return { articles, total, page, limit, totalPages: Math.ceil(total / limit) };
  }

  async getPublicBySlug(slug: string) {
    const article = await articleRepo().findOne({
      where: { slug, status: ArticleStatus.PUBLISHED },
      relations: { author: true, media: true, coverMedia: true, category: true },
    });
    if (!article) throw new Error("Article not found");

    await articleRepo().increment({ id: article.id }, "viewCount", 1);
    // Per-day tally that powers the dashboard trend chart (best effort: never block a reader)
    AppDataSource.query(
      `INSERT INTO "article_views_daily" ("date", "articleId", "views") VALUES ($1, $2, 1)
       ON CONFLICT ("date", "articleId") DO UPDATE SET "views" = "article_views_daily"."views" + 1`,
      [dayKey(new Date()), article.id]
    ).catch((e) => console.error("view tally failed:", e?.message ?? e));

    return article;
  }

  // ── Analytics: daily views + new articles, with the previous period for comparison ──
  async getAnalytics(daysInput = 30) {
    const days = Math.min(Math.max(Math.floor(Number(daysInput)) || 30, 7), 365);
    const today = dayKey(new Date());
    const from = addDays(today, -(days - 1));
    const prevFrom = addDays(from, -days);

    const keys = Array.from({ length: days * 2 }, (_, i) => addDays(prevFrom, i));
    const views = new Map<string, number>(keys.map((k) => [k, 0]));
    const created = new Map<string, number>(keys.map((k) => [k, 0]));

    const viewRows: { date: string; total: string }[] = await AppDataSource.query(
      `SELECT to_char("date", 'YYYY-MM-DD') AS date, SUM("views")::text AS total
       FROM "article_views_daily" WHERE "date" >= $1 GROUP BY "date"`,
      [prevFrom]
    );
    for (const r of viewRows) if (views.has(r.date)) views.set(r.date, Number(r.total));

    const since = new Date(`${prevFrom}T00:00:00Z`).getTime() - KIGALI_OFFSET_MS;
    const recent = await articleRepo()
      .createQueryBuilder("article")
      .select(["article.id", "article.createdAt"])
      .where("article.createdAt >= :since", { since: new Date(since) })
      .getMany();
    for (const a of recent) {
      const k = dayKey(new Date(a.createdAt));
      if (created.has(k)) created.set(k, (created.get(k) || 0) + 1);
    }

    const series = (m: Map<string, number>, ks: string[]) => ks.map((date) => ({ date, count: m.get(date) || 0 }));
    const cur = keys.slice(days);
    const prev = keys.slice(0, days);
    const sum = (m: Map<string, number>, ks: string[]) => ks.reduce((t, k) => t + (m.get(k) || 0), 0);

    // First day we have any tally for — lets the chart say "tracking since …"
    const [first] = await AppDataSource.query(`SELECT to_char(MIN("date"), 'YYYY-MM-DD') AS d FROM "article_views_daily"`);

    return {
      days,
      from,
      to: today,
      trackingSince: first?.d ?? null,
      views: series(views, cur),
      newArticles: series(created, cur),
      totals: {
        views: sum(views, cur),
        prevViews: sum(views, prev),
        newArticles: sum(created, cur),
        prevNewArticles: sum(created, prev),
      },
    };
  }
}