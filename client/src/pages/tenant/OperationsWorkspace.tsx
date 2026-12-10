import { useRef, useState } from "react";
import { useAuth } from "@/_core/hooks/useAuth";
import { Link, useSearchParams } from "wouter";
import { trpc } from "@/lib/trpc";
import { useTenantScope } from "@/hooks/useTenantScope";
import { Button } from "@/components/ui/button";
import {
  OperationsPage,
  Panel,
  QueryState,
  TenantScopeBoundary,
  downloadText,
  inputClass,
} from "@/components/operations/OperationsUI";
import {
  allowedRequestActions,
  displayDate,
  reportCsv,
  reportSnapshot,
} from "@/components/operations/model";
import {
  requestCreateSchema,
  requestUpdateSchema,
  serviceStatuses,
  settingsSaveSchema,
  type RequestAction,
  type RequestUpdateInput,
  type ServiceKind,
  type ServiceStatus,
  type ServicingSettings,
} from "@shared/servicing";

const tabs = [
  "review",
  "support",
  "settings",
  "reports",
  "inbox",
  "readiness",
] as const;
type Tab = (typeof tabs)[number];
const mutationOptions = { retry: false, networkMode: "always" as const };
const actionLabels: Record<RequestAction, string> = {
  reply: "Send reply",
  assign_to_me: "Assign to me",
  investigate: "Start internal investigation",
  escalate: "Escalate internally",
  review: "Mark internally reviewed",
  close: "Close internal request",
};

/** Never evict unresolved payload identities to make room for another command. */
function useCommandKey() {
  const commands = useRef(new Map<string, string>());
  return {
    get(payload: unknown) {
      const fingerprint = JSON.stringify(payload);
      if (!commands.current.has(fingerprint)) {
        if (commands.current.size >= 32)
          throw new Error(
            "Too many unresolved commands. Inspect existing records before another submission."
          );
        commands.current.set(fingerprint, crypto.randomUUID());
      }
      return commands.current.get(fingerprint)!;
    },
    clear(payload: unknown) {
      commands.current.delete(JSON.stringify(payload));
    },
  };
}
// Validate all fields BEFORE allocating any command identity.
const validationKey = "00000000-0000-4000-8000-000000000000";

export default function OperationsWorkspace({
  initialTab,
}: {
  initialTab?: Tab;
}) {
  const scope = useTenantScope();
  const { user, scopeReady, scopeKey } = useAuth();
  return (
    <TenantScopeBoundary>
      {scopeReady !== false && user?.isActive !== false && (
        <ScopedWorkspace
          key={`${scopeKey}:${scope.tenantId}`}
          initialTab={initialTab}
        />
      )}
    </TenantScopeBoundary>
  );
}

function ScopedWorkspace({ initialTab }: { initialTab?: Tab }) {
  const scope = useTenantScope();
  const [params, setParams] = useSearchParams();
  const raw = params.get("tab");
  const tab: Tab = tabs.includes(raw as Tab)
    ? (raw as Tab)
    : (initialTab ?? "review");
  return (
    <OperationsPage
      title="Operations workspace"
      description="Durable internal review and customer-support records. Status changes affect servicing records only, never banking commands, AML filings or credit outcomes."
    >
      <nav aria-label="Operations sections" className="flex flex-wrap gap-2">
        {tabs.map(item => (
          <Button
            key={item}
            variant={tab === item ? "default" : "outline"}
            aria-current={tab === item ? "page" : undefined}
            onClick={() =>
              setParams(previous => {
                const next = new URLSearchParams(previous);
                next.set("tab", item);
                next.delete("requestId");
                return next;
              })
            }
          >
            {item === "review"
              ? "Internal reviews"
              : item.charAt(0).toUpperCase() + item.slice(1)}
          </Button>
        ))}
      </nav>
      {(tab === "review" || tab === "support" || tab === "reports") && (
        <RequestQueue key={`${scope.tenantId}-${tab}`} mode={tab} />
      )}
      {tab === "settings" && <SettingsPanel />}
      {tab === "inbox" && <InboxPanel />}
      {tab === "readiness" && <ReadinessPanel />}
    </OperationsPage>
  );
}

function RequestQueue({ mode }: { mode: "review" | "support" | "reports" }) {
  const scope = useTenantScope();
  const [params, setParams] = useSearchParams();
  const incomingKind = params.get("reviewKind");
  const reviewKinds: ServiceKind[] = [
    "fraud_review",
    "aml_review",
    "credit_review",
  ];
  const [kind, setKind] = useState<ServiceKind>(
    mode === "support"
      ? "support"
      : mode === "reports"
        ? "report"
        : reviewKinds.includes(incomingKind as ServiceKind)
          ? (incomingKind as ServiceKind)
          : "fraud_review"
  );
  const [status, setStatus] = useState<ServiceStatus | "all">("all");
  const [offset, setOffset] = useState(0);
  const limit = 20;
  const query = trpc.servicing.requests.list.useQuery(
    {
      tenantId: scope.tenantId,
      kind,
      status: status === "all" ? undefined : status,
      limit,
      offset,
    },
    { enabled: scope.status === "ready", retry: false }
  );
  const selected = params.get("requestId");
  const selectedRow = query.data?.items.find(row => row.id === selected);
  return (
    <div className="space-y-5">
      <CreateRequest
        key={kind}
        kind={kind}
        onCreated={id => {
          setOffset(0);
          setParams(previous => {
            const next = new URLSearchParams(previous);
            next.set("requestId", id);
            return next;
          });
          void query.refetch();
        }}
      />
      <Panel
        title={
          mode === "support"
            ? "Customer-support queue"
            : mode === "reports"
              ? "Internal report requests"
              : "Internal review queue"
        }
      >
        <div className="flex flex-wrap gap-4">
          {mode === "review" && (
            <label className="text-sm">
              Review type
              <select
                className={inputClass}
                value={kind}
                onChange={event => {
                  setKind(event.target.value as ServiceKind);
                  setOffset(0);
                }}
              >
                {reviewKinds.map(value => (
                  <option key={value} value={value}>
                    {value.replaceAll("_", " ")}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="text-sm">
            Status
            <select
              className={inputClass}
              value={status}
              onChange={event => {
                setStatus(event.target.value as ServiceStatus | "all");
                setOffset(0);
              }}
            >
              <option value="all">All statuses</option>
              {serviceStatuses.map(value => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </label>
          <Button variant="outline" onClick={() => void query.refetch()}>
            Refresh queue
          </Button>
        </div>
        <QueryState
          loading={query.isLoading}
          error={query.error}
          empty={query.data?.items.length === 0}
          retry={query.refetch}
        />
        {query.data && !query.error && (
          <>
            <p className="text-xs text-slate-400">
              Loaded {query.data.items.length} of {query.data.total} matching
              SQL prototype records · offset {query.data.offset} · page size{" "}
              {query.data.limit}. Only this page is shown.
            </p>
            <div className="space-y-2">
              {query.data.items.map(row => (
                <button
                  key={row.id}
                  onClick={() =>
                    setParams(previous => {
                      const next = new URLSearchParams(previous);
                      next.set("requestId", row.id);
                      return next;
                    })
                  }
                  className={`w-full text-left rounded-lg border p-4 ${selected === row.id ? "border-cyan-300 bg-cyan-300/5" : "border-slate-700"}`}
                >
                  <strong className="break-words">
                    {row.reference} · {row.subject}
                  </strong>
                  <p className="text-sm text-slate-300">
                    {row.kind} · {row.status} · version {row.version}
                  </p>
                  <p className="text-xs text-slate-400">
                    Updated {displayDate(row.updatedAt)} ·{" "}
                    {row.assignedToUserId
                      ? `Assigned to staff ${row.assignedToUserId}`
                      : "Unassigned"}
                  </p>
                </button>
              ))}
            </div>
            <div className="flex gap-3">
              <Button
                variant="outline"
                disabled={offset === 0}
                onClick={() => setOffset(value => Math.max(0, value - limit))}
              >
                Previous page
              </Button>
              <Button
                variant="outline"
                disabled={offset + limit >= query.data.total}
                onClick={() => setOffset(value => value + limit)}
              >
                Next page
              </Button>
            </div>
          </>
        )}
      </Panel>
      {selected && (
        <RequestDetail
          key={selected}
          id={selected}
          expectedKind={selectedRow?.kind}
          onChanged={() => void query.refetch()}
        />
      )}
    </div>
  );
}

function CreateRequest({
  kind,
  onCreated,
}: {
  kind: ServiceKind;
  onCreated: (id: string) => void;
}) {
  const scope = useTenantScope();
  const { isCurrentScope } = useAuth();
  const [params] = useSearchParams();
  const rowRef = (params.get("rowRef") ?? "").slice(0, 100);
  const [subject, setSubject] = useState(
    rowRef
      ? `Internal ${kind.replaceAll("_", " ")}: ${rowRef}`.slice(0, 120)
      : kind === "report"
        ? "Internal servicing snapshot"
        : ""
  );
  const [description, setDescription] = useState(
    rowRef
      ? `Internal review requested for legacy record ${rowRef}. This reference is descriptive only; no banking decision or command is authorised.`
      : ""
  );
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const key = useCommandKey();
  const create = trpc.servicing.requests.create.useMutation(mutationOptions);
  const utils = trpc.useUtils();
  return (
    <Panel
      title={
        kind === "report"
          ? "Create a scoped internal report"
          : kind === "support"
            ? "Open a support request"
            : "Create an internal review"
      }
    >
      <p className="text-sm text-slate-400">
        {kind === "report"
          ? "The server persists a bounded snapshot of servicing records with coverage and a digest. It is not a bank statement or regulatory filing."
          : "Use masked references only. Do not enter account numbers, BVN/NIN, email addresses, PINs, OTPs or credentials."}
      </p>
      {rowRef && (
        <p className="text-sm text-cyan-200">
          Selected legacy reference: <strong>{rowRef}</strong> · descriptive
          internal context, not execution evidence.
        </p>
      )}
      <form
        className="space-y-3"
        onSubmit={async event => {
          event.preventDefault();
          setError("");
          setSaved("");
          const payload = {
            tenantId: scope.tenantId,
            kind,
            subject,
            description,
          };
          const parsed = requestCreateSchema.safeParse({
            ...payload,
            idempotencyKey: validationKey,
          });
          if (!parsed.success) {
            setError(
              parsed.error.issues[0]?.message ?? "Check the request fields."
            );
            return;
          }
          try {
            if (!isCurrentScope()) return;
            const result = await create.mutateAsync({
              ...parsed.data,
              idempotencyKey: key.get(parsed.data),
            });
            if (!isCurrentScope()) return;
            key.clear(parsed.data);
            setSaved(
              `Persisted ${result.reference} · version ${result.version}`
            );
            void utils.servicing.notifications.list.invalidate();
            onCreated(result.id);
          } catch {
            if (!isCurrentScope()) return;
            setError(
              "Request was not confirmed. Retry unchanged fields to reuse the same command key; refresh the queue before creating a different request."
            );
          }
        }}
      >
        <label className="block text-sm">
          Subject
          <input
            className={inputClass}
            required
            minLength={3}
            maxLength={120}
            value={subject}
            onChange={event => setSubject(event.target.value)}
          />
        </label>
        <label className="block text-sm">
          {kind === "report"
            ? "Purpose / coverage note"
            : "Reason / support message"}
          <textarea
            className={inputClass}
            required
            minLength={5}
            maxLength={2000}
            rows={3}
            value={description}
            onChange={event => setDescription(event.target.value)}
          />
        </label>
        <Button
          disabled={create.isPending || scope.status !== "ready"}
          type="submit"
        >
          {create.isPending
            ? "Persisting…"
            : kind === "report"
              ? "Create internal report"
              : "Create internal request"}
        </Button>
      </form>
      {error && (
        <p role="alert" className="text-red-200 text-sm">
          {error}
        </p>
      )}
      {saved && (
        <p role="status" className="text-emerald-200 text-sm">
          {saved}
        </p>
      )}
    </Panel>
  );
}

function RequestDetail({
  id,
  expectedKind,
  onChanged,
}: {
  id: string;
  expectedKind?: ServiceKind;
  onChanged: () => void;
}) {
  const scope = useTenantScope();
  const { isCurrentScope, scopeCommands } = useAuth();
  const query = trpc.servicing.requests.get.useQuery({ id }, { retry: false });
  const update = trpc.servicing.requests.update.useMutation(mutationOptions);
  const utils = trpc.useUtils();
  const pendingSlot = `operations-update:${scope.tenantId}:${id}`;
  const restoredCommand = scopeCommands?.get(pendingSlot) as
    | Readonly<RequestUpdateInput>
    | undefined;
  const [message, setMessage] = useState(restoredCommand?.message ?? "");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const key = useCommandKey();
  const pending = useRef<Readonly<RequestUpdateInput> | null>(
    restoredCommand ?? null
  );
  const [submitted, setSubmitted] = useState(!!restoredCommand);
  const request = query.data?.request;
  const safe =
    !!request &&
    request.tenantId === scope.tenantId &&
    (!expectedKind || request.kind === expectedKind);
  const refresh = async () => {
    if (!isCurrentScope()) return;
    await query.refetch();
    if (isCurrentScope()) onChanged();
  };
  async function change(action: RequestAction) {
    if (!request || !safe || !isCurrentScope()) return;
    setError("");
    setSuccess("");
    const parsed = requestUpdateSchema.safeParse({
      id: request.id,
      expectedVersion: request.version,
      action,
      message,
      idempotencyKey: validationKey,
    });
    if (!pending.current && !parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Enter a valid reason.");
      return;
    }
    let command = pending.current;
    try {
      if (!command && parsed.success) {
        if (scopeCommands?.size >= 32) {
          setError(
            "Too many unresolved commands. Resolve or explicitly discard an earlier one first."
          );
          return;
        }
        command = Object.freeze({
          ...parsed.data,
          idempotencyKey: key.get(parsed.data),
        });
        pending.current = command;
        scopeCommands?.set(pendingSlot, command);
        setSubmitted(true);
      }
      if (!command) return;
      const result = await update.mutateAsync(command);
      if (!isCurrentScope() || pending.current !== command) return;
      key.clear({ ...command, idempotencyKey: validationKey });
      pending.current = null;
      scopeCommands?.delete(pendingSlot);
      setSubmitted(false);
      setMessage("");
      setSuccess(`Persisted ${result.status} · version ${result.version}`);
      void utils.servicing.notifications.list.invalidate();
      await refresh();
    } catch {
      if (!isCurrentScope()) return;
      setError(
        "Update outcome is unresolved. Retry the exact original command, including its version and key, even after reloading. Discard explicitly before reviewing a different command. No banking action was taken by this workspace."
      );
    }
  }

  return (
    <Panel title="Selected internal request">
      <QueryState
        loading={query.isLoading}
        error={query.error}
        retry={query.refetch}
      />
      {request && !safe && (
        <p role="alert" className="text-red-200">
          This record does not match the selected tenant. Its contents and
          controls are withheld.
        </p>
      )}
      {request && safe && !query.error && (
        <>
          <h3 className="font-semibold break-words">
            {request.reference} · {request.subject}
          </h3>
          <p className="text-sm whitespace-pre-wrap break-words">
            {request.description}
          </p>
          <p className="text-xs text-slate-400">
            {request.kind} · {request.status} · version {request.version} ·{" "}
            {request.assignedToUserId
              ? `Assigned to staff ${request.assignedToUserId}`
              : "Unassigned"}
          </p>
          <div className="space-y-3">
            {query.data?.events.map(event => (
              <article
                key={event.id}
                className="border-t border-slate-700 pt-3"
              >
                <p className="text-xs text-slate-400">
                  {event.action} · staff/customer {event.actorUserId} ·{" "}
                  {displayDate(event.createdAt)}
                </p>
                <p className="text-sm whitespace-pre-wrap break-words">
                  {event.message}
                </p>
              </article>
            ))}
          </div>
          {request.artifact && (
            <div className="space-y-2">
              <p className="text-sm text-slate-300">
                {request.artifact.coverage} · as of{" "}
                {displayDate(request.artifact.asOf)} ·{" "}
                {request.artifact.disclaimer}
              </p>
              <div className="flex flex-wrap gap-3">
                <Button
                  variant="outline"
                  onClick={() => {
                    try {
                      downloadText(
                        `${request.reference}.json`,
                        JSON.stringify(
                          reportSnapshot(request.artifact!, scope.tenantId!),
                          null,
                          2
                        )
                      );
                    } catch {
                      setError("Report does not match the selected scope.");
                    }
                  }}
                >
                  Download actual report JSON
                </Button>
                <Button
                  variant="outline"
                  onClick={() => {
                    try {
                      downloadText(
                        `${request.reference}.csv`,
                        reportCsv(request.artifact!, scope.tenantId!),
                        "text/csv"
                      );
                    } catch {
                      setError("Report does not match the selected scope.");
                    }
                  }}
                >
                  Download actual report CSV
                </Button>
              </div>
            </div>
          )}
          {submitted && (
            <div className="space-y-2" role="status">
              <p>
                Unresolved command: {pending.current?.action} · original version{" "}
                {pending.current?.expectedVersion}. {pending.current?.message}{" "}
                Reloading does not change this command.
              </p>
              <Button
                disabled={update.isPending || query.isFetching}
                onClick={() => void change(pending.current!.action)}
              >
                Retry original command
              </Button>
              <Button
                variant="outline"
                disabled={update.isPending}
                onClick={() => {
                  if (pending.current)
                    key.clear({
                      ...pending.current,
                      idempotencyKey: validationKey,
                    });
                  pending.current = null;
                  scopeCommands?.delete(pendingSlot);
                  setSubmitted(false);
                  update.reset();
                  setError(
                    "Previous outcome discarded locally, not undone. Inspect the latest thread and review your next action before submitting anew."
                  );
                }}
              >
                Discard unresolved command / review anew
              </Button>
            </div>
          )}
          {request.status !== "closed" && (
            <>
              <label className="block text-sm">
                Reason / customer-support reply
                <textarea
                  className={inputClass}
                  maxLength={1000}
                  minLength={5}
                  value={message}
                  disabled={submitted || update.isPending}
                  onChange={event => setMessage(event.target.value)}
                  rows={3}
                />
              </label>
              <p className="text-xs text-slate-400">
                At least five characters; masked references only. Reply is
                stored in this thread and creates an in-app recipient
                notification when enabled, not an email or SMS.
              </p>
              <div className="flex flex-wrap gap-2">
                {allowedRequestActions(request.status, scope.canManage)
                  .filter(
                    action =>
                      action !== "assign_to_me" ||
                      request.assignedToUserId === null ||
                      request.assignedToUserId === scope.user?.id
                  )
                  .map(action => (
                    <Button
                      key={action}
                      variant="outline"
                      disabled={
                        update.isPending ||
                        submitted ||
                        message.trim().length < 5 ||
                        query.isFetching
                      }
                      onClick={() => void change(action)}
                    >
                      {actionLabels[action]}
                    </Button>
                  ))}
              </div>
            </>
          )}
          <Button
            variant="outline"
            disabled={query.isFetching || update.isPending}
            onClick={() => void refresh()}
          >
            Reload selected request
          </Button>
        </>
      )}
      {error && (
        <p role="alert" className="text-red-200 text-sm">
          {error}
        </p>
      )}
      {success && (
        <p role="status" className="text-emerald-200 text-sm">
          {success}
        </p>
      )}
    </Panel>
  );
}

function SettingsPanel() {
  const scope = useTenantScope();
  const query = trpc.servicing.settings.get.useQuery(
    { tenantId: scope.tenantId },
    { retry: false }
  );
  return (
    <Panel title="Versioned internal servicing settings">
      <p className="text-sm text-slate-400">
        These thresholds are inert prototype configuration. They never enable
        agents, alter banking policy or trigger a credit, fraud or AML action.
      </p>
      <QueryState
        loading={query.isLoading}
        error={query.error}
        retry={query.refetch}
      />
      {query.data && !query.error && (
        <SettingsForm
          key={`${scope.tenantId}-${query.data.version}`}
          settings={query.data}
          onSaved={() => void query.refetch()}
        />
      )}
      <Button variant="outline" onClick={() => void query.refetch()}>
        Reload settings
      </Button>
    </Panel>
  );
}

function SettingsForm({
  settings,
  onSaved,
}: {
  settings: ServicingSettings;
  onSaved: () => void;
}) {
  const scope = useTenantScope();
  const { isCurrentScope } = useAuth();
  const [review, setReview] = useState(String(settings.reviewThreshold));
  const [escalation, setEscalation] = useState(
    String(settings.escalationThreshold)
  );
  const [inApp, setInApp] = useState(settings.inAppEnabled);
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const mutation = trpc.servicing.settings.save.useMutation(mutationOptions);
  const utils = trpc.useUtils();
  const key = useCommandKey();
  return (
    <form
      className="space-y-4"
      onSubmit={async event => {
        event.preventDefault();
        setError("");
        const payload = {
          tenantId: scope.tenantId,
          expectedVersion: settings.version,
          reviewThreshold: review === "" ? NaN : Number(review),
          escalationThreshold: escalation === "" ? NaN : Number(escalation),
          inAppEnabled: inApp,
          reason,
        };
        const parsed = settingsSaveSchema.safeParse({
          ...payload,
          idempotencyKey: validationKey,
        });
        if (!parsed.success) {
          setError(parsed.error.issues[0]?.message ?? "Check settings.");
          return;
        }
        try {
          if (!isCurrentScope()) return;
          await mutation.mutateAsync({
            ...parsed.data,
            idempotencyKey: key.get(parsed.data),
          });
          if (!isCurrentScope()) return;
          key.clear(parsed.data);
          void utils.servicing.notifications.list.invalidate();
          onSaved();
        } catch {
          if (!isCurrentScope()) return;
          setError(
            "Save was not confirmed or the version changed. Reload settings before editing again; no banking policy was changed."
          );
        }
      }}
    >
      <p className="text-sm">
        {settings.version === 0
          ? "Unsaved server defaults · version 0"
          : `Persisted SQL prototype settings · version ${settings.version} · ${displayDate(settings.updatedAt)}`}
      </p>
      <fieldset
        disabled={!scope.canManage || mutation.isPending}
        className="space-y-3"
      >
        <label className="block text-sm">
          Internal review threshold (0–100)
          <input
            className={inputClass}
            type="number"
            min={0}
            max={100}
            step={1}
            required
            value={review}
            onChange={event => setReview(event.target.value)}
          />
        </label>
        <label className="block text-sm">
          Internal escalation threshold (0–100)
          <input
            className={inputClass}
            type="number"
            min={0}
            max={100}
            step={1}
            required
            value={escalation}
            onChange={event => setEscalation(event.target.value)}
          />
        </label>
        <label className="flex items-center gap-3 text-sm">
          <input
            type="checkbox"
            checked={inApp}
            onChange={event => setInApp(event.target.checked)}
          />
          Enable internal in-app servicing notifications
        </label>
        <label className="block text-sm">
          Change reason
          <textarea
            className={inputClass}
            required
            minLength={5}
            maxLength={500}
            value={reason}
            onChange={event => setReason(event.target.value)}
          />
        </label>
        <Button type="submit">
          {mutation.isPending ? "Saving…" : "Save internal settings"}
        </Button>
      </fieldset>
      {!scope.canManage && (
        <p className="text-sm text-amber-200">
          Analysts have read-only settings access. A tenant administrator or
          owner must save changes.
        </p>
      )}
      {error && (
        <p role="alert" className="text-red-200 text-sm">
          {error}
        </p>
      )}
    </form>
  );
}

function InboxPanel() {
  const scope = useTenantScope();
  const { isCurrentScope } = useAuth();
  const query = trpc.servicing.notifications.list.useQuery(undefined, {
    retry: false,
  });
  const mutation =
    trpc.servicing.notifications.markRead.useMutation(mutationOptions);
  const [error, setError] = useState("");
  return (
    <Panel title="Your in-app inbox">
      <p className="text-sm text-slate-400">
        Own recipient notifications only; latest 100 maximum. Owners may receive
        notifications for different tenants. Opening a request still checks the
        selected tenant; this list is not a tenant-wide broadcast feed.
      </p>
      <QueryState
        loading={query.isLoading}
        error={query.error}
        empty={query.data?.items.length === 0}
        retry={query.refetch}
      />
      {query.data && !query.error && (
        <>
          <p className="text-sm">
            {query.data.unreadCount} unread across your own recipient scope;
            showing at most the latest 100
          </p>
          {query.data.items.map(item => (
            <article
              key={item.id}
              className="rounded-lg border border-slate-700 p-4 space-y-2"
            >
              <h3 className="font-medium">{item.title}</h3>
              <p className="text-sm whitespace-pre-wrap">{item.body}</p>
              <p className="text-xs text-slate-400">
                {displayDate(item.createdAt)} ·{" "}
                {item.readAt ? `Read ${displayDate(item.readAt)}` : "Unread"}
              </p>
              <div className="flex gap-3 flex-wrap">
                {item.requestId && (
                  <Link
                    className="text-sm text-cyan-300 underline"
                    href={scope.href(
                      `/tenant/workspace?tab=support&requestId=${encodeURIComponent(item.requestId)}`
                    )}
                  >
                    Open related request in selected scope
                  </Link>
                )}
                {!item.readAt && (
                  <Button
                    variant="outline"
                    disabled={mutation.isPending}
                    onClick={async () => {
                      setError("");
                      try {
                        if (!isCurrentScope()) return;
                        await mutation.mutateAsync({ id: item.id });
                        if (isCurrentScope()) await query.refetch();
                      } catch {
                        setError(
                          "Read status was not confirmed. Retry when available."
                        );
                      }
                    }}
                  >
                    Mark read
                  </Button>
                )}
              </div>
            </article>
          ))}
        </>
      )}
      {error && (
        <p role="alert" className="text-red-200">
          {error}
        </p>
      )}
      <Button variant="outline" onClick={() => void query.refetch()}>
        Refresh inbox
      </Button>
    </Panel>
  );
}

export function ReadinessPanel() {
  const query = trpc.servicing.context.useQuery(undefined, { retry: false });
  return (
    <Panel title="Observed prototype readiness">
      <QueryState
        loading={query.isLoading}
        error={query.error}
        retry={query.refetch}
      />
      {query.data && !query.error && (
        <>
          <p className="text-xs text-slate-400">
            Source {query.data.source} · as of {displayDate(query.data.asOf)} ·
            authenticated actor capabilities, not selected-tenant infrastructure
            telemetry.
          </p>
          <div className="grid gap-3 md:grid-cols-2">
            {query.data.capabilities.map(item => (
              <article
                key={item.name}
                className="rounded-lg border border-slate-700 p-4"
              >
                <h3 className="font-medium">{item.name}</h3>
                <p className="text-sm text-amber-200">{item.status}</p>
                <p className="text-sm text-slate-300">{item.reason}</p>
              </article>
            ))}
          </div>
        </>
      )}
      <p className="text-sm text-slate-400">
        CPU, uptime, drift, bank connectivity, model accuracy, deployment health
        and external notification delivery are not measured here. Independent
        validation, authorised UAT data and design-partner approvals remain
        required.
      </p>
      <Button variant="outline" onClick={() => void query.refetch()}>
        Refresh capability read
      </Button>
    </Panel>
  );
}
