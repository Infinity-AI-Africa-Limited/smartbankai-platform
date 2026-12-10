import { initTRPC } from "@trpc/server";
import superjson from "superjson";
import type { TrpcContext } from "./context";
import { requireActive, requireOwner } from "../access";

const t = initTRPC.context<TrpcContext>().create({
  transformer: superjson,
  errorFormatter({ shape, error }) {
    // Never return raw SQL/connector errors to the browser.
    return error.code === "INTERNAL_SERVER_ERROR"
      ? {
          ...shape,
          message: "The requested operation is unavailable.",
          data: { ...shape.data, stack: undefined },
        }
      : { ...shape, data: { ...shape.data, stack: undefined } };
  },
});

export const router = t.router;
export const publicProcedure = t.procedure;
export const protectedProcedure = t.procedure.use(({ ctx, next }) => {
  requireActive(ctx.user);
  return next({ ctx: { ...ctx, user: ctx.user! } });
});
export const adminProcedure = protectedProcedure.use(({ ctx, next }) => {
  requireOwner(ctx.user);
  return next({ ctx });
});
