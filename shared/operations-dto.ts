import type {
  User,
  Tenant,
  Customer,
  Transaction,
  ChannelSession,
  AgentEvent,
  DataSource,
  AuditLog,
  AiDecisionAudit,
  CreditApplication,
  ComplianceReport,
  AmlAlert,
  BillingRecord,
} from "../drizzle/schema";

export function maskIdentifier(
  value: string | null | undefined
): string | null {
  if (!value) return null;
  return value.length > 4 ? `••••${value.slice(-4)}` : "••••";
}
export function maskEmail(value: string | null | undefined): string | null {
  return value ? `${value.slice(0, 1)}•••@•••` : null;
}
export const authUserDto = (u: User) => ({
  id: u.id,
  name: u.name,
  email: maskEmail(u.email),
  role: u.role,
  tenantId: u.tenantId,
  isActive: u.isActive,
});
export const userDto = (u: User) => ({
  ...authUserDto(u),
  createdAt: u.createdAt,
  updatedAt: u.updatedAt,
  lastSignedIn: u.lastSignedIn,
});
export const tenantDto = (t: Tenant) => ({
  id: t.id,
  name: t.name,
  slug: t.slug,
  industry: t.industry,
  country: t.country,
  status: t.status,
  subscriptionTier: t.subscriptionTier,
  deploymentModel: t.deploymentModel,
  deploymentRegion: t.deploymentRegion,
  subscriptionStartDate: t.subscriptionStartDate,
  subscriptionEndDate: t.subscriptionEndDate,
  createdAt: t.createdAt,
  updatedAt: t.updatedAt,
});
export const customerDto = (c: Customer) => ({
  id: c.id,
  tenantId: c.tenantId,
  customerId: c.customerId,
  firstName: c.firstName.slice(0, 1) + "…",
  lastName: c.lastName.slice(0, 1) + "…",
  email: maskEmail(c.email),
  phone: maskIdentifier(c.phone),
  accountNumber: maskIdentifier(c.accountNumber),
  accountType: c.accountType,
  segment: c.segment,
  kycLevel: c.kycLevel,
  state: c.state,
  accountBalance: c.accountBalance,
  creditScore: c.creditScore,
  riskRating: c.riskRating,
  isActive: c.isActive,
  preferredChannel: c.preferredChannel,
  createdAt: c.createdAt,
});
export const transactionDto = (t: Transaction) => ({
  id: t.id,
  tenantId: t.tenantId,
  customerId: t.customerId,
  transactionRef: t.transactionRef,
  amount: t.amount,
  currency: t.currency,
  type: t.type,
  channel: t.channel,
  senderAccount: maskIdentifier(t.senderAccount),
  receiverAccount: maskIdentifier(t.receiverAccount),
  receiverBank: t.receiverBank,
  merchantCategory: t.merchantCategory,
  status: t.status,
  riskScore: t.riskScore,
  fraudStatus: t.fraudStatus,
  createdAt: t.createdAt,
});
export const sessionDto = (s: ChannelSession) => ({
  id: s.id,
  tenantId: s.tenantId,
  channel: s.channel,
  deviceType: s.deviceType,
  duration: s.duration,
  transactionCount: s.transactionCount,
  status: s.status,
  startedAt: s.startedAt,
  endedAt: s.endedAt,
});
export const eventDto = (e: AgentEvent) => ({
  id: e.id,
  tenantId: e.tenantId,
  agentName: e.agentName,
  eventType: e.eventType,
  entityType: e.entityType,
  processingTimeMs: e.processingTimeMs,
  status: e.status,
  createdAt: e.createdAt,
});
export const dataSourceDto = (s: DataSource) => ({
  id: s.id,
  tenantId: s.tenantId,
  name: s.name,
  type: s.type,
  provider: s.provider,
  status: "disconnected" as const,
  observedStatus: s.status,
  lastSyncAt: s.lastSyncAt,
  recordsIngested: s.recordsIngested,
  syncFrequency: s.syncFrequency,
  createdAt: s.createdAt,
  source: "sql_prototype" as const,
});
export const auditDto = (a: AuditLog) => ({
  id: a.id,
  userId: a.userId,
  tenantId: a.tenantId,
  action: a.action,
  resource: a.resource,
  resourceId: a.resourceId,
  createdAt: a.createdAt,
});
export const decisionDto = (a: AiDecisionAudit) => ({
  id: a.id,
  decisionId: a.decisionId,
  correlationId: a.correlationId,
  tenantId: a.tenantId,
  requestType: a.requestType,
  contractVersion: a.contractVersion,
  agentName: a.agentName,
  decisionStatus: a.decisionStatus,
  humanReviewRequired: true as const,
  createdAt: a.createdAt,
});
export const creditDto = (a: CreditApplication) => ({
  id: a.id,
  tenantId: a.tenantId,
  applicationRef: a.applicationRef,
  loanType: a.loanType,
  applicantName: "Masked applicant",
  applicantId: maskIdentifier(a.applicantId),
  requestedAmount: a.requestedAmount,
  tenure: a.tenure,
  creditScore: a.creditScore,
  altDataScore: a.altDataScore,
  recommendation: a.recommendation,
  status: a.status,
  createdAt: a.createdAt,
  source: "sql_prototype" as const,
  humanReviewRequired: true as const,
});
export const reportDto = (r: ComplianceReport) => ({
  id: r.id,
  tenantId: r.tenantId,
  reportType: r.reportType,
  reportPeriod: r.reportPeriod,
  status: r.status,
  createdAt: r.createdAt,
  source: "sql_prototype" as const,
});
export const alertDto = (a: AmlAlert) => ({
  id: a.id,
  tenantId: a.tenantId,
  transactionRef: a.transactionRef,
  alertType: a.alertType,
  severity: a.severity,
  status: a.status,
  assignedTo: a.assignedTo,
  createdAt: a.createdAt,
  resolvedAt: a.resolvedAt,
  source: "sql_prototype" as const,
});
export const billingDto = (b: BillingRecord) => ({
  id: b.id,
  tenantId: b.tenantId,
  period: b.period,
  amount: b.amount,
  currency: b.currency,
  status: b.status,
  dueDate: b.dueDate,
  paidAt: b.paidAt,
  createdAt: b.createdAt,
  source: "legacy_sql_prototype" as const,
});
