import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { COOKIE_NAME } from "@shared/const";
import { bankingRouter } from "./banking/router";
import { servicingRouter } from "./servicing/router";
import { getSessionCookieOptions } from "./_core/cookies";
import { systemRouter } from "./_core/systemRouter";
import { publicProcedure, protectedProcedure, router } from "./_core/trpc";
import * as db from "./db";
import { agentTypes, type User } from "../drizzle/schema";
import {
  requireOwner,
  resolveStaffTenant,
  requireTenantAdministrator,
  isOwnerRole,
} from "./access";
import * as dto from "../shared/operations-dto";
import {
  assistantFeaturesSchema,
  creditFeaturesSchema,
  customerFeaturesSchema,
  transactionFeaturesSchema,
  type MlAdvisoryRequest,
  type MlRequestType,
} from "../shared/ml-contract";
import {
  createAdvisoryRequest,
  createAuditSafeInput,
  getMlGateway,
} from "./mlGateway";

const id = z.number().int().positive().max(2147483647);
const limit = z.number().int().min(1).max(100).optional();
const offset = z.number().int().min(0).max(10000).optional();
const reason = z.string().trim().min(8).max(500);
const version = z.number().int().nonnegative().optional();
const tenantInput = z.object({ tenantId: id }).strict();
const optionalTenantInput = z.object({ tenantId: id.optional() }).strict();
const pageInput = z
  .object({
    tenantId: id.optional(),
    limit,
    offset,
    query: z.string().trim().max(100).optional(),
  })
  .strict();
const ownerProcedure = protectedProcedure.use(({ ctx, next }) => {
  requireOwner(ctx.user);
  return next({ ctx });
});
const staffProcedure = protectedProcedure.use(({ ctx, next }) => {
  resolveStaffTenant(ctx.user);
  return next({ ctx });
});
const adminProcedure = staffProcedure.use(({ ctx, next }) => {
  if (!isOwnerRole(ctx.user.role) && ctx.user.role !== "tenant_admin") {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Tenant administrator access required.",
    });
  }
  return next({ ctx });
});

/** Authorize the requested scope before loading any data or consulting a cache. */
async function scope(
  user: User,
  requestedTenantId?: number
): Promise<number | undefined> {
  const tenantId = resolveStaffTenant(user, requestedTenantId);
  if (tenantId !== undefined) {
    const tenant = await db.getTenantById(tenantId);
    if (!tenant)
      throw new TRPCError({ code: "NOT_FOUND", message: "Tenant not found." });
    if (
      !isOwnerRole(user.role) &&
      !["active", "trial"].includes(tenant.status)
    ) {
      throw new TRPCError({
        code: "FORBIDDEN",
        message: "This tenant is inactive or suspended.",
      });
    }
  }
  return tenantId;
}
function disconnected(feature: string): never {
  throw new TRPCError({
    code: "PRECONDITION_FAILED",
    message: `${feature} is disconnected. No live action was performed.`,
  });
}

async function runAdvisoryWorkflow(
  tenantId: number,
  userId: number,
  requestType: MlRequestType,
  payload: MlAdvisoryRequest["payload"]
) {
  const request = createAdvisoryRequest(tenantId, requestType, payload);
  const response = await getMlGateway().route(request);
  const safeInput = createAuditSafeInput(request);
  // Insert-only evidence; failure to persist must prevent use of the result.
  await db.createAiDecisionAudit({
    decisionId: response.decision_id,
    correlationId: response.correlation_id,
    tenantId,
    requestedByUserId: userId,
    requestType: response.request_type,
    contractVersion: response.contract_version,
    agentName: response.model?.agent ?? null,
    modelName: response.model?.model_name ?? null,
    modelVersion: response.model?.model_version ?? null,
    decisionStatus: response.status,
    recommendation: response.recommendation ?? null,
    confidence: response.confidence ?? null,
    humanReviewRequired: true,
    inputDigest: safeInput.digest,
    minimisedInput: safeInput.payload,
    responseData: response,
    latencyMs: response.latency_ms ? Math.round(response.latency_ms) : null,
  });
  return response;
}
const transactionAdvisory = z
  .object({ tenantId: id, payload: transactionFeaturesSchema })
  .strict();
async function advisory(
  user: User,
  tenantId: number,
  type: MlRequestType,
  payload: MlAdvisoryRequest["payload"]
) {
  await scope(user, tenantId);
  return runAdvisoryWorkflow(tenantId, user.id, type, payload);
}
async function metrics(user: User, requestedTenantId?: number) {
  const tenantId = await scope(user, requestedTenantId);
  const rows = await db.getLatestAgentMetrics(tenantId);
  return rows.map(m => ({
    id: m.id,
    agentName: m.agentName,
    tenantId: m.tenantId,
    status: "unknown" as const,
    observedStatus: m.status,
    uptimePercent: m.uptimePercent,
    latencyP99Ms: m.latencyP99Ms,
    requestsPerMin: m.requestsPerMin,
    errorRate: m.errorRate,
    recordedAt: m.recordedAt,
    source: "sql_prototype" as const,
  }));
}

export const appRouter = router({
  banking: bankingRouter,
  servicing: servicingRouter,
  system: systemRouter,
  auth: router({
    me: publicProcedure.query(({ ctx }) =>
      ctx.user?.isActive === true ? dto.authUserDto(ctx.user) : null
    ),
    logout: publicProcedure.mutation(({ ctx }) => {
      const cookieOptions = getSessionCookieOptions(ctx.req);
      ctx.res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: -1 });
      return { success: true } as const;
    }),
  }),
  platform: router({
    stats: ownerProcedure.query(() => db.getPlatformStats()),
    agentMetrics: ownerProcedure.query(({ ctx }) => metrics(ctx.user)),
  }),
  tenants: router({
    list: ownerProcedure.query(async () =>
      (await db.getAllTenants()).map(dto.tenantDto)
    ),
    stats: ownerProcedure.query(() => db.getTenantStats()),
    byId: staffProcedure
      .input(z.object({ id }).strict())
      .query(async ({ ctx, input }) => {
        await scope(ctx.user, input.id);
        return dto.tenantDto((await db.getTenantById(input.id))!);
      }),
    create: ownerProcedure
      .input(
        z
          .object({
            name: z.string().trim().min(2).max(255),
            slug: z
              .string()
              .trim()
              .min(2)
              .max(100)
              .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
            industry: z.string().trim().max(100).optional(),
            country: z.string().trim().max(100).optional(),
            contactEmail: z.string().trim().email().max(320).optional(),
            contactPhone: z.string().trim().max(50).optional(),
            subscriptionTier: z
              .enum(["starter", "growth", "enterprise"])
              .optional(),
          })
          .strict()
      )
      .mutation(async ({ ctx, input }) =>
        dto.tenantDto(await db.createTenant(input, ctx.user))
      ),
    update: ownerProcedure
      .input(
        z
          .object({
            id,
            data: z
              .object({
                name: z.string().trim().min(2).max(255).optional(),
                status: z
                  .enum(["active", "inactive", "suspended", "trial"])
                  .optional(),
                subscriptionTier: z
                  .enum(["starter", "growth", "enterprise"])
                  .optional(),
                deploymentRegion: z.string().trim().min(2).max(100).optional(),
              })
              .strict()
              .refine(
                value => Object.values(value).some(v => v !== undefined),
                "At least one supported change is required."
              ),
            reason,
            expectedUpdatedAt: version,
          })
          .strict()
      )
      .mutation(async ({ ctx, input }) => ({
        success: true as const,
        tenant: dto.tenantDto(
          await db.updateTenant(
            input.id,
            input.data,
            ctx.user,
            input.reason,
            input.expectedUpdatedAt
          )
        ),
      })),
  }),
  agents: router({
    forTenant: staffProcedure
      .input(tenantInput)
      .query(async ({ ctx, input }) => {
        await scope(ctx.user, input.tenantId);
        const saved = await db.getTenantAgents(input.tenantId);
        return agentTypes.map(agentName => {
          const found = saved.find(s => s.agentName === agentName);
          return {
            agentName,
            tenantId: input.tenantId,
            isEnabled: found?.isEnabled ?? false,
            configured: Boolean(found),
            source: "sql_prototype" as const,
            integrationStatus: "disconnected" as const,
          };
        });
      }),
    toggle: adminProcedure
      .input(
        z
          .object({
            tenantId: id,
            agentName: z.enum(agentTypes),
            isEnabled: z.boolean(),
          })
          .strict()
      )
      .mutation(async ({ ctx, input }): Promise<{ success: boolean }> => {
        requireTenantAdministrator(ctx.user, input.tenantId);
        await scope(ctx.user, input.tenantId);
        return disconnected("Agent activation");
      }),
    updateConfig: adminProcedure
      .input(
        z
          .object({
            tenantId: id,
            agentName: z.enum(agentTypes),
            config: z
              .object({
                reviewThreshold: z.number().min(0).max(100).optional(),
              })
              .strict(),
          })
          .strict()
      )
      .mutation(async ({ ctx, input }): Promise<{ success: boolean }> => {
        requireTenantAdministrator(ctx.user, input.tenantId);
        await scope(ctx.user, input.tenantId);
        return disconnected("Live agent configuration");
      }),
    allMetrics: staffProcedure
      .input(optionalTenantInput.optional())
      .query(({ ctx, input }) => metrics(ctx.user, input?.tenantId)),
  }),
  aiAdvisory: router({
    health: ownerProcedure.query(() => ({
      status: "disconnected" as const,
      source: "internal_prototype" as const,
      reason: "Live ML activation remains deferred.",
    })),
    fraud: adminProcedure
      .input(transactionAdvisory)
      .mutation(({ ctx, input }) =>
        advisory(ctx.user, input.tenantId, "fraud_check", input.payload)
      ),
    credit: adminProcedure
      .input(z.object({ tenantId: id, payload: creditFeaturesSchema }).strict())
      .mutation(({ ctx, input }) =>
        advisory(ctx.user, input.tenantId, "credit_assessment", input.payload)
      ),
    aml: adminProcedure
      .input(transactionAdvisory)
      .mutation(({ ctx, input }) =>
        advisory(ctx.user, input.tenantId, "aml_check", input.payload)
      ),
    recommendation: staffProcedure
      .input(
        z.object({ tenantId: id, payload: customerFeaturesSchema }).strict()
      )
      .mutation(({ ctx, input }) =>
        advisory(ctx.user, input.tenantId, "recommend", input.payload)
      ),
    assistant: staffProcedure
      .input(
        z.object({ tenantId: id, payload: assistantFeaturesSchema }).strict()
      )
      .mutation(({ ctx, input }) =>
        advisory(ctx.user, input.tenantId, "chat", input.payload)
      ),
    decisions: staffProcedure
      .input(
        pageInput.extend({
          decisionId: z.string().trim().min(1).max(64).optional(),
        })
      )
      .query(async ({ ctx, input }) => {
        const tenantId = await scope(ctx.user, input.tenantId);
        return (
          await db.getAiDecisions(
            tenantId,
            input.limit ?? 50,
            input.offset ?? 0,
            input.decisionId,
            input.query
          )
        ).map(dto.decisionDto);
      }),
  }),
  fraud: router({
    transactions: staffProcedure
      .input(z.object({ tenantId: id.optional(), limit }).strict())
      .query(async ({ ctx, input }) =>
        (
          await db.getTransactions(
            await scope(ctx.user, input.tenantId),
            input.limit ?? 30
          )
        ).map(dto.transactionDto)
      ),
    flagged: staffProcedure
      .input(optionalTenantInput)
      .query(async ({ ctx, input }) =>
        (
          await db.getFlaggedTransactions(await scope(ctx.user, input.tenantId))
        ).map(dto.transactionDto)
      ),
    stats: staffProcedure
      .input(optionalTenantInput.optional())
      .query(async ({ ctx, input }) =>
        db.getFraudStats(await scope(ctx.user, input?.tenantId))
      ),
    assess: adminProcedure
      .input(transactionAdvisory)
      .mutation(({ ctx, input }) =>
        advisory(ctx.user, input.tenantId, "fraud_check", input.payload)
      ),
  }),
  credit: router({
    applications: staffProcedure
      .input(optionalTenantInput)
      .query(async ({ ctx, input }) =>
        (
          await db.getCreditApplications(await scope(ctx.user, input.tenantId))
        ).map(dto.creditDto)
      ),
    score: adminProcedure
      .input(
        z
          .object({
            applicantName: z.string().trim().max(255),
            tenantId: id,
            customerId: z.string().trim().min(1).max(100),
            monthlyIncome: z.number().min(0).max(1000000000000),
            requestedAmount: z.number().positive().max(1000000000000),
            employmentStatus: z.string().trim().max(50),
            mobileMoneyScore: z.number().min(0).max(100).optional(),
            existingMonthlyObligations: z
              .number()
              .min(0)
              .max(1000000000000)
              .default(0),
            repaymentHistoryScore: z.number().min(0).max(100).optional(),
            bvnVerified: z.boolean().default(false),
            accountAgeMonths: z.number().int().min(0).max(1200).default(0),
            averageMonthlyBalance: z
              .number()
              .min(0)
              .max(1000000000000)
              .default(0),
          })
          .strict()
      )
      .mutation(async ({ ctx, input }) => {
        const mlAdvisory = await advisory(
          ctx.user,
          input.tenantId,
          "credit_assessment",
          {
            customer_id: input.customerId,
            monthly_income_ngn: input.monthlyIncome,
            employment_type: [
              "salaried",
              "self_employed",
              "informal",
              "unemployed",
            ].includes(input.employmentStatus)
              ? (input.employmentStatus as
                  | "salaried"
                  | "self_employed"
                  | "informal"
                  | "unemployed")
              : "unknown",
            loan_amount_ngn: input.requestedAmount,
            loan_tenure_months: 12,
            existing_monthly_obligations_ngn: input.existingMonthlyObligations,
            repayment_history_score:
              input.repaymentHistoryScore ?? input.mobileMoneyScore ?? 50,
            bvn_verified: input.bvnVerified,
            account_age_months: input.accountAgeMonths,
            avg_monthly_balance_ngn: input.averageMonthlyBalance,
          }
        );
        // No local/random score or autonomous approve/decline decision.
        return {
          score: null,
          recommendation: "review" as const,
          confidence: null,
          factors: [] as Array<{
            factor: string;
            impact: string;
            weight: number;
          }>,
          mlAdvisory,
          humanReviewRequired: true as const,
        };
      }),
  }),
  compliance: router({
    reports: staffProcedure
      .input(optionalTenantInput)
      .query(async ({ ctx, input }) =>
        (
          await db.getComplianceReports(await scope(ctx.user, input.tenantId))
        ).map(dto.reportDto)
      ),
    amlAlerts: staffProcedure
      .input(optionalTenantInput)
      .query(async ({ ctx, input }) =>
        (await db.getAmlAlerts(await scope(ctx.user, input.tenantId))).map(
          dto.alertDto
        )
      ),
    analyseTransaction: adminProcedure
      .input(transactionAdvisory)
      .mutation(({ ctx, input }) =>
        advisory(ctx.user, input.tenantId, "aml_check", input.payload)
      ),
    auditLogs: staffProcedure
      .input(pageInput)
      .query(async ({ ctx, input }) =>
        (
          await db.getAuditLogs(
            await scope(ctx.user, input.tenantId),
            input.limit ?? 100,
            input.offset ?? 0,
            input.query
          )
        ).map(dto.auditDto)
      ),
    generateReport: adminProcedure
      .input(
        z
          .object({
            tenantId: id,
            reportType: z.string().trim().min(1).max(100),
            period: z.string().trim().min(1).max(50),
          })
          .strict()
      )
      .mutation(
        async ({
          ctx,
          input,
        }): Promise<{ success: boolean; message: string }> => {
          await scope(ctx.user, input.tenantId);
          return disconnected(
            "Regulatory report generation; use internal servicing reports instead"
          );
        }
      ),
  }),
  billing: router({
    records: ownerProcedure
      .input(optionalTenantInput)
      .query(async ({ ctx, input }) =>
        (await db.getBillingRecords(await scope(ctx.user, input.tenantId))).map(
          dto.billingDto
        )
      ),
    summary: ownerProcedure.query(() => db.getBillingSummary()),
    invoices: ownerProcedure
      .input(optionalTenantInput)
      .query(async ({ ctx, input }) =>
        (await db.getBillingRecords(await scope(ctx.user, input.tenantId))).map(
          dto.billingDto
        )
      ),
  }),
  users: router({
    list: ownerProcedure.query(async () =>
      (await db.getAllUsers()).map(dto.userDto)
    ),
    updateMembership: ownerProcedure
      .input(
        z
          .object({
            userId: id,
            role: z.enum(["platform_owner", "tenant_admin", "analyst", "user"]),
            tenantId: id.nullable(),
            isActive: z.boolean(),
            reason,
            expectedUpdatedAt: version,
          })
          .strict()
      )
      .mutation(async ({ ctx, input }) => ({
        success: true as const,
        user: dto.userDto(await db.updateUserMembership(ctx.user, input)),
      })),
    updateRole: ownerProcedure
      .input(
        z
          .object({
            userId: id,
            role: z.enum(["platform_owner", "tenant_admin", "analyst", "user"]),
            reason,
            expectedUpdatedAt: version,
          })
          .strict()
      )
      .mutation(async ({ ctx, input }) => ({
        success: true as const,
        user: dto.userDto(await db.updateUserMembership(ctx.user, input)),
      })),
  }),
  chat: router({
    history: staffProcedure.query(async ({ ctx }) => {
      await scope(ctx.user);
      return (await db.getChatHistory(ctx.user.id, 50))
        .reverse()
        .map(m => ({
          id: m.id,
          role: m.role,
          content: "[Legacy conversation content withheld]",
          createdAt: m.createdAt,
        }));
    }),
    send: staffProcedure
      .input(
        z
          .object({
            message: z.string().trim().min(1).max(500),
            tenantId: id.optional(),
            language: z.string().min(2).max(10).default("en"),
          })
          .strict()
      )
      .mutation(
        async ({
          ctx,
          input,
        }): Promise<{ reply: string; humanReviewRequired: true }> => {
          await scope(ctx.user, input.tenantId);
          return disconnected(
            "Generic conversational chat; use the bounded customer banking assistant"
          );
        }
      ),
    clear: staffProcedure.mutation(async ({ ctx }) => {
      await scope(ctx.user);
      await db.clearChatHistory(ctx.user.id);
      return { success: true as const };
    }),
  }),
  tenantCustomers: router({
    list: staffProcedure
      .input(z.object({ tenantId: id, limit, offset }).strict())
      .query(async ({ ctx, input }) => {
        await scope(ctx.user, input.tenantId);
        return (
          await db.getCustomers(
            input.tenantId,
            input.limit ?? 50,
            input.offset ?? 0
          )
        ).map(dto.customerDto);
      }),
    byId: staffProcedure
      .input(z.object({ id, tenantId: id.optional() }).strict())
      .query(async ({ ctx, input }) => {
        const tenantId = await scope(ctx.user, input.tenantId);
        const customer = await db.getCustomerById(input.id, tenantId);
        if (!customer)
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Customer not found.",
          });
        await scope(ctx.user, customer.tenantId);
        return dto.customerDto(customer);
      }),
    stats: staffProcedure.input(tenantInput).query(async ({ ctx, input }) => {
      await scope(ctx.user, input.tenantId);
      return db.getCustomerStats(input.tenantId);
    }),
    transactions: staffProcedure
      .input(
        z.object({ tenantId: id, customerId: id.optional(), limit }).strict()
      )
      .query(async ({ ctx, input }) => {
        await scope(ctx.user, input.tenantId);
        if (
          input.customerId !== undefined &&
          !(await db.getCustomerById(input.customerId, input.tenantId))
        )
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Customer not found.",
          });
        return (
          await db.getTransactions(
            input.tenantId,
            input.limit ?? 20,
            input.customerId
          )
        ).map(dto.transactionDto);
      }),
  }),
  tenantChannels: router({
    sessions: staffProcedure
      .input(z.object({ tenantId: id, limit }).strict())
      .query(async ({ ctx, input }) => {
        await scope(ctx.user, input.tenantId);
        return (
          await db.getChannelSessions(input.tenantId, input.limit ?? 50)
        ).map(dto.sessionDto);
      }),
    stats: staffProcedure.input(tenantInput).query(async ({ ctx, input }) => {
      await scope(ctx.user, input.tenantId);
      return db.getChannelStats(input.tenantId);
    }),
  }),
  tenantAgentEvents: router({
    list: staffProcedure
      .input(
        z
          .object({
            tenantId: id,
            agentName: z.enum(agentTypes).optional(),
            limit,
          })
          .strict()
      )
      .query(async ({ ctx, input }) => {
        await scope(ctx.user, input.tenantId);
        return (
          await db.getAgentEvents(
            input.tenantId,
            input.agentName,
            input.limit ?? 50
          )
        ).map(dto.eventDto);
      }),
    stats: staffProcedure.input(tenantInput).query(async ({ ctx, input }) => {
      await scope(ctx.user, input.tenantId);
      return db.getAgentEventStats(input.tenantId);
    }),
  }),
  tenantDataSources: router({
    list: staffProcedure.input(tenantInput).query(async ({ ctx, input }) => {
      await scope(ctx.user, input.tenantId);
      return (await db.getDataSources(input.tenantId)).map(dto.dataSourceDto);
    }),
    sync: adminProcedure
      .input(z.object({ tenantId: id, sourceId: id }).strict())
      .mutation(
        async ({
          ctx,
          input,
        }): Promise<{ success: boolean; message: string }> => {
          await scope(ctx.user, input.tenantId);
          if (!(await db.getDataSourceById(input.sourceId, input.tenantId)))
            throw new TRPCError({
              code: "NOT_FOUND",
              message: "Data source not found.",
            });
          return disconnected("Data source synchronization");
        }
      ),
  }),
  tenantOverview: router({
    summary: staffProcedure.input(tenantInput).query(async ({ ctx, input }) => {
      await scope(ctx.user, input.tenantId);
      const [txStats, customerStats, channelStats, agentEventStats, tenant] =
        await Promise.all([
          db.getTenantTransactionStats(input.tenantId),
          db.getCustomerStats(input.tenantId),
          db.getChannelStats(input.tenantId),
          db.getAgentEventStats(input.tenantId),
          db.getTenantById(input.tenantId),
        ]);
      return {
        txStats,
        customerStats,
        channelStats,
        agentEventStats,
        tenant: tenant ? dto.tenantDto(tenant) : null,
        source: "sql_prototype" as const,
        asOf: Date.now(),
      };
    }),
    agentNetwork: staffProcedure
      .input(tenantInput)
      .query(async ({ ctx, input }) => {
        await scope(ctx.user, input.tenantId);
        const [agents, eventStats] = await Promise.all([
          db.getTenantAgents(input.tenantId),
          db.getAgentEventStats(input.tenantId),
        ]);
        return agentTypes.map(name => {
          const agent = agents.find(a => a.agentName === name);
          const stats = eventStats.find(e => e.agentName === name);
          return {
            name,
            isEnabled: agent?.isEnabled ?? false,
            totalEvents: Number(stats?.cnt ?? 0),
            successRate:
              stats && Number(stats.cnt)
                ? Math.round(
                    (Number(stats.successCnt) / Number(stats.cnt)) * 100
                  )
                : null,
            avgLatencyMs: stats ? Math.round(Number(stats.avgLatency)) : null,
            status: "disconnected" as const,
            source: "sql_prototype" as const,
          };
        });
      }),
    recentActivity: staffProcedure
      .input(tenantInput)
      .query(async ({ ctx, input }) => {
        await scope(ctx.user, input.tenantId);
        const [transactions, alerts, events] = await Promise.all([
          db.getTransactions(input.tenantId, 10),
          db.getAmlAlerts(input.tenantId),
          db.getAgentEvents(input.tenantId, undefined, 10),
        ]);
        return {
          transactions: transactions.map(dto.transactionDto),
          alerts: alerts.slice(0, 5).map(dto.alertDto),
          events: events.map(dto.eventDto),
        };
      }),
  }),
  tenantDeployment: router({
    status: staffProcedure.input(tenantInput).query(async ({ ctx, input }) => {
      await scope(ctx.user, input.tenantId);
      const tenant = (await db.getTenantById(input.tenantId))!;
      return {
        deploymentModel: tenant.deploymentModel,
        deploymentRegion: tenant.deploymentRegion,
        status: "disconnected" as const,
        version: null,
        lastDeployed: null,
        uptime: null,
        services: [] as Array<{
          name: string;
          status: string;
          version: string;
          cpu: number | null;
          memory: number | null;
        }>,
        networkStats: null,
        source: "sql_prototype" as const,
        notice:
          "Saved prototype metadata only. No deployment, live telemetry or bank connectivity is configured.",
      };
    }),
    connectivity: staffProcedure
      .input(tenantInput)
      .query(async ({ ctx, input }) => {
        await scope(ctx.user, input.tenantId);
        return {
          infinityAiPlatform: {
            status: "disconnected" as const,
            latencyMs: null,
            lastHeartbeat: null,
          },
          dataSources: (await db.getDataSources(input.tenantId)).map(
            dto.dataSourceDto
          ),
          channels: [] as Array<{
            name: string;
            status: string;
            activeUsers: number | null;
            lastActivity: Date | null;
          }>,
          source: "sql_prototype" as const,
        };
      }),
  }),
});
export type AppRouter = typeof appRouter;
