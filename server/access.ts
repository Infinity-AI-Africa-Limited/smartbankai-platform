import { TRPCError } from "@trpc/server";
import type { User } from "../drizzle/schema";

export type AccessUser = Pick<User, "id" | "role" | "tenantId" | "isActive">;

export function isOwnerRole(role: string): boolean {
  return role === "platform_owner" || role === "admin";
}

export function requireActive(
  user: AccessUser | null | undefined
): asserts user is AccessUser {
  if (!user)
    throw new TRPCError({
      code: "UNAUTHORIZED",
      message: "Sign in is required.",
    });
  if (user.isActive !== true)
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "This account is inactive.",
    });
}

export function requireOwner(
  user: AccessUser | null | undefined
): asserts user is AccessUser {
  requireActive(user);
  if (!isOwnerRole(user.role))
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Platform owner access required.",
    });
}

/** Undefined is global scope, available only to an active platform owner. */
export function resolveStaffTenant(
  user: AccessUser,
  requestedTenantId?: number
): number | undefined {
  requireActive(user);
  if (
    requestedTenantId !== undefined &&
    (!Number.isSafeInteger(requestedTenantId) ||
      requestedTenantId <= 0 ||
      requestedTenantId > 2147483647)
  ) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "A valid tenant selection is required.",
    });
  }
  if (isOwnerRole(user.role)) return requestedTenantId;
  if (
    !["tenant_admin", "analyst"].includes(user.role) ||
    !user.tenantId ||
    user.tenantId <= 0
  ) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Tenant staff access required.",
    });
  }
  if (requestedTenantId !== undefined && requestedTenantId !== user.tenantId) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Another tenant is not accessible.",
    });
  }
  return user.tenantId;
}

export function requireTenantAdministrator(
  user: AccessUser,
  tenantId: number
): void {
  resolveStaffTenant(user, tenantId);
  if (!isOwnerRole(user.role) && user.role !== "tenant_admin") {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Tenant administrator access required.",
    });
  }
}

export function assertMembershipChange(
  actor: AccessUser,
  target: AccessUser,
  next: Pick<User, "role" | "tenantId" | "isActive">,
  activeOwners: number
): void {
  requireOwner(actor);
  if (isOwnerRole(next.role) && next.tenantId !== null) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Platform owners cannot have tenant membership.",
    });
  }
  if (
    ["tenant_admin", "analyst"].includes(next.role) &&
    next.tenantId === null
  ) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Tenant staff require tenant membership.",
    });
  }
  if (
    actor.id === target.id &&
    (!isOwnerRole(next.role) ||
      !next.isActive ||
      next.tenantId !== target.tenantId)
  ) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message:
        "You cannot remove your own owner access or change your own membership.",
    });
  }
  if (
    target.isActive &&
    isOwnerRole(target.role) &&
    (!next.isActive || !isOwnerRole(next.role)) &&
    activeOwners <= 1
  ) {
    throw new TRPCError({
      code: "CONFLICT",
      message: "At least one active platform owner must remain.",
    });
  }
}
