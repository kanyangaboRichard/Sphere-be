import { Entity, PrimaryColumn, Column, Index } from "typeorm";


@Entity("article_views_daily")
export class ArticleViewDaily {
  @PrimaryColumn({ type: "date" })
  date!: string;

  @PrimaryColumn({ type: "uuid" })
  articleId!: string;

  @Index()
  @Column({ type: "int", default: 0 })
  views!: number;
}