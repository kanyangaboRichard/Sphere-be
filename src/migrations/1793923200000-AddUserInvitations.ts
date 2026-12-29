import { MigrationInterface, QueryRunner } from "typeorm";

export class AddUserInvitations1793923200000
  implements MigrationInterface
{
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "users"
      ADD COLUMN "invitationTokenHash" varchar,
      ADD COLUMN "invitationExpiresAt" timestamp
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "users"
      DROP COLUMN "invitationExpiresAt",
      DROP COLUMN "invitationTokenHash"
    `);
  }
}