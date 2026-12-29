import { FindOptionsSelect, IsNull, Not } from "typeorm";
import { AppDataSource } from "../../Config/database";
import { User, UserRole,UserStatus  } from "../../Entities/Users";
import { Article } from "../../Entities/Articles";
import { AuditLog } from "../../Entities/Auditlog";
import bcrypt from "bcryptjs";
import { QueryFailedError } from "typeorm";
import { sendInvitationEmail } from "./email.services";


export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

// Fields safe to send to the frontend: no password or reset tokens
const PUBLIC_SELECT: FindOptionsSelect<User> = {
  id: true,
  firstName: true,
  lastName: true,
  email: true,
  role: true,
  status: true,
  avatar: true,
  lastLoginAt: true,
  createdAt: true,
  deletedAt: true,
};

export class UserService {
  private repo = AppDataSource.getRepository(User);

  /** Active users. Trashed users are excluded automatically. */
  async list() {
    return this.repo.find({ select: PUBLIC_SELECT, order: { createdAt: "DESC" } });
  }

  /** Users currently in Trash. */
  async listTrash() {
    return this.repo.find({
      select: PUBLIC_SELECT,
      withDeleted: true,
      where: { deletedAt: Not(IsNull()) },
      order: { deletedAt: "DESC" },
    });
  }

  /** Loads the target user. Blocks changes to yourself or a super admin. */
  private async getTarget(id: string, actorId: string, withDeleted = false) {
    const user = await this.repo.findOne({ where: { id }, withDeleted });
    if (!user) throw new HttpError(404, "User not found");
    if (user.id === actorId) {
      throw new HttpError(400, "You can't change your own role or delete your own account");
    }
    if (user.role === UserRole.SUPER_ADMIN) {
      throw new HttpError(403, "Super admin accounts can't be changed here");
    }
    return user;
  }

  async create(input: unknown) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new HttpError(400, "User details are required");
  }

  const body = input as Record<string, unknown>;

  const firstName =
    typeof body.firstName === "string" ? body.firstName.trim() : "";

  const lastName =
    typeof body.lastName === "string" ? body.lastName.trim() : "";

  const email =
    typeof body.email === "string"
      ? body.email.trim().toLowerCase()
      : "";

  const password =
    typeof body.password === "string" ? body.password : "";

  const role = body.role ?? UserRole.AUTHOR;

  if (!firstName || !lastName) {
    throw new HttpError(400, "First name and last name are required");
  }

  if (firstName.length > 100 || lastName.length > 100) {
    throw new HttpError(400, "Names must not exceed 100 characters");
  }

  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new HttpError(400, "Enter a valid email address");
  }

  // bcrypt processes at most 72 bytes.
  if (password.length < 12 || Buffer.byteLength(password, "utf8") > 72) {
    throw new HttpError(
      400,
      "Password must contain at least 12 characters and at most 72 bytes"
    );
  }

  // Super admin accounts cannot be created through this endpoint.
  if (role !== UserRole.ADMIN && role !== UserRole.AUTHOR) {
    throw new HttpError(400, "Role must be ADMIN or AUTHOR");
  }

  // Include Trash because email remains unique after soft deletion.
  const existing = await this.repo
    .createQueryBuilder("user")
    .withDeleted()
    .where("LOWER(user.email) = :email", { email })
    .getOne();

  if (existing) {
    throw new HttpError(
      409,
      existing.deletedAt
        ? "This email belongs to a user in Trash. Restore that account."
        : "A user with this email already exists"
    );
  }

  const user = this.repo.create({
    firstName,
    lastName,
    email,
    password: await bcrypt.hash(password, 12),
    role,
    status: UserStatus.ACTIVE,
  });

  try {
    await this.repo.save(user);
  } catch (error) {
    // Handles concurrent requests using the same email.
    if (
      error instanceof QueryFailedError &&
      (error.driverError as { code?: string }).code === "23505"
    ) {
      throw new HttpError(409, "A user with this email already exists");
    }

    throw error;
  }

  return this.repo.findOne({
    where: { id: user.id },
    select: PUBLIC_SELECT,
  });
}

  async setAdmin(id: string, makeAdmin: boolean, actorId: string) {
    const user = await this.getTarget(id, actorId);
    user.role = makeAdmin ? UserRole.ADMIN : UserRole.AUTHOR;
    await this.repo.save(user);
    return this.repo.findOne({ where: { id }, select: PUBLIC_SELECT });
  }

  async moveToTrash(id: string, actorId: string) {
    await this.getTarget(id, actorId);
    await this.repo.softDelete(id);
  }

  async restore(id: string, actorId: string) {
    const user = await this.getTarget(id, actorId, true);
    if (!user.deletedAt) throw new HttpError(400, "User is not in Trash");
    await this.repo.restore(id);
  }

  /**
   * Only for users already in Trash. Keeps their articles and audit logs,
   * clearing the link to the user first so the delete isn't blocked.
   */
  async deletePermanently(id: string, actorId: string) {
    const user = await this.getTarget(id, actorId, true);
    if (!user.deletedAt) throw new HttpError(400, "Move the user to Trash first");

    await AppDataSource.transaction(async (manager) => {
      await manager.update(Article, { createdById: id }, { createdById: null });
      await manager.update(AuditLog, { performedById: id }, { performedById: null });
      await manager.delete(User, id);
    });
  }
}