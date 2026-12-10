import { protectedProcedure, router } from "../_core/trpc";
import { z } from "zod";
import {
  auditListSchema,
  beneficiaryDraftSchema,
  invoiceCreateSchema,
  invoiceTransitionSchema,
  notificationListSchema,
  notificationReadSchema,
  requestCreateSchema,
  requestListSchema,
  requestReadSchema,
  requestUpdateSchema,
  settingsSaveSchema,
  tenantSelectionSchema,
} from "../../shared/servicing";
import { active } from "./domain";
import { durable } from "./repository";
import {
  getDirectory,
  initializeDirectory,
  saveBeneficiaryDraft,
} from "./directory";
import {
  createRequest,
  getRequest,
  listRequests,
  updateRequest,
} from "./requests";
import {
  getContext,
  getSettings,
  listAudit,
  listNotifications,
  markNotificationRead,
  saveSettings,
} from "./settings";
import { createInvoice, listInvoices, transitionInvoice } from "./billing";

const authenticated = protectedProcedure.use(({ ctx, next }) => {
  active(ctx.user);
  return next({ ctx });
});
export const servicingRouter = router({
  context: authenticated
    .input(z.void())
    .query(({ ctx }) => durable(() => getContext(ctx.user))),
  directory: authenticated
    .input(z.void())
    .query(({ ctx }) => durable(() => getDirectory(ctx.user))),
  initializeDirectory: authenticated
    .input(z.void())
    .mutation(({ ctx }) => durable(() => initializeDirectory(ctx.user))),
  saveBeneficiaryDraft: authenticated
    .input(beneficiaryDraftSchema)
    .mutation(({ ctx, input }) =>
      durable(() => saveBeneficiaryDraft(ctx.user, input))
    ),
  requests: router({
    list: authenticated
      .input(requestListSchema)
      .query(({ ctx, input }) => durable(() => listRequests(ctx.user, input))),
    get: authenticated
      .input(requestReadSchema)
      .query(({ ctx, input }) => durable(() => getRequest(ctx.user, input.id, input.audience === "customer"))),
    create: authenticated
      .input(requestCreateSchema)
      .mutation(({ ctx, input }) =>
        durable(() => createRequest(ctx.user, input))
      ),
    update: authenticated
      .input(requestUpdateSchema)
      .mutation(({ ctx, input }) =>
        durable(() => updateRequest(ctx.user, input))
      ),
  }),
  settings: router({
    get: authenticated
      .input(tenantSelectionSchema)
      .query(({ ctx, input }) =>
        durable(() => getSettings(ctx.user, input.tenantId))
      ),
    save: authenticated
      .input(settingsSaveSchema)
      .mutation(({ ctx, input }) =>
        durable(() => saveSettings(ctx.user, input))
      ),
  }),
  notifications: router({
    list: authenticated
      .input(notificationListSchema)
      .query(({ ctx, input }) => durable(() => listNotifications(ctx.user, input))),
    markRead: authenticated
      .input(notificationReadSchema)
      .mutation(({ ctx, input }) =>
        durable(() => markNotificationRead(ctx.user, input.id, input))
      ),
  }),
  audit: router({
    list: authenticated
      .input(auditListSchema)
      .query(({ ctx, input }) => durable(() => listAudit(ctx.user, input))),
  }),
  billing: router({
    list: authenticated
      .input(tenantSelectionSchema)
      .query(({ ctx, input }) =>
        durable(() => listInvoices(ctx.user, input.tenantId))
      ),
    create: authenticated
      .input(invoiceCreateSchema)
      .mutation(({ ctx, input }) =>
        durable(() => createInvoice(ctx.user, input))
      ),
    transition: authenticated
      .input(invoiceTransitionSchema)
      .mutation(({ ctx, input }) =>
        durable(() => transitionInvoice(ctx.user, input))
      ),
  }),
});
