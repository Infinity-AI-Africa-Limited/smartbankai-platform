import { NOT_ADMIN_ERR_MSG, UNAUTHED_ERR_MSG } from '@shared/const';
import { initTRPC, TRPCError } from "@trpc/server";
import superjson from "superjson";
import type { TrpcContext } from "./context";

const t = initTRPC.context<TrpcContext>().create({
  transformer: superjson,
});

export const router = t.router;
export const publicProcedure = t.procedure;

export const DEACTIVATED_ERR_MSG =
  "This account has been deactivated. Contact your administrator.";

/**
 * Sessions last a year, so a deactivated account would otherwise keep working
 * until its cookie expired. The user row is re-read on every request, which
 * means refusing here revokes access on the very next call. Fails closed: a
 * user record that does not affirmatively say it is active is refused.
 */
function assertActive(user: NonNullable<TrpcContext["user"]>) {
  if (user.isActive !== true) {
    throw new TRPCError({ code: "FORBIDDEN", message: DEACTIVATED_ERR_MSG });
  }
}

const requireUser = t.middleware(async opts => {
  const { ctx, next } = opts;

  if (!ctx.user) {
    throw new TRPCError({ code: "UNAUTHORIZED", message: UNAUTHED_ERR_MSG });
  }
  assertActive(ctx.user);

  return next({
    ctx: {
      ...ctx,
      user: ctx.user,
    },
  });
});

export const protectedProcedure = t.procedure.use(requireUser);

export const adminProcedure = t.procedure.use(
  t.middleware(async opts => {
    const { ctx, next } = opts;

    if (!ctx.user || ctx.user.role !== 'admin') {
      throw new TRPCError({ code: "FORBIDDEN", message: NOT_ADMIN_ERR_MSG });
    }
    // Built on t.procedure rather than protectedProcedure, so it needs its own check.
    assertActive(ctx.user);

    return next({
      ctx: {
        ...ctx,
        user: ctx.user,
      },
    });
  }),
);
