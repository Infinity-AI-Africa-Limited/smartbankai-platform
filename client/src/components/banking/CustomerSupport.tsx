import React, { useRef, useState } from "react";
import { Link, useSearch } from "wouter";
import { trpc } from "@/lib/trpc";
import { useAuth, ownsCustomerSupport } from "@/_core/hooks/useAuth";
import type { RequestUpdateInput } from "@shared/servicing";
import { useBrowserOnline } from "@/hooks/useBrowserOnline";
import { supportDraft } from "@shared/customer-services";
import { ErrorNotice } from "./TaskCards";

export function supportHref(
  prefix: string,
  context: {
    linkedCaseId?: string;
    sampleEntryId?: string;
    recognition?: string;
  } = {}
) {
  const query = new URLSearchParams();
  if (context.linkedCaseId) query.set("caseId", context.linkedCaseId);
  if (context.sampleEntryId) query.set("sampleEntryId", context.sampleEntryId);
  if (context.recognition === "unrecognised")
    query.set("recognition", "unrecognised");
  return `${prefix}/support${query.size ? `?${query}` : ""}`;
}
function usePayloadKey() {
  const keys = useRef(new Map<string, string>());
  return (payload: unknown) => {
    const fingerprint = JSON.stringify(payload);
    if (!keys.current.has(fingerprint)) {
      if (keys.current.size >= 32)
        throw new Error(
          "Too many unresolved drafts. Inspect existing records before preparing another."
        );
      keys.current.set(fingerprint, crypto.randomUUID());
    }
    return keys.current.get(fingerprint)!;
  };
}
const readOptions = { retry: false, refetchOnReconnect: false } as const;
const recordOptions = { networkMode: "always", retry: false } as const;

export function CustomerSupport({ prefix }: { prefix: string }) {
  const search = useSearch();
  const params = new URLSearchParams(search);
  const linkedCaseId = params.get("caseId") || undefined;
  const sampleEntryId = params.get("sampleEntryId") || undefined;
  const requestId = params.get("requestId") || "";
  const { user, scopeReady, scopeCommands, isCurrentScope } = useAuth();
  const online = useBrowserOnline();
  const utils = trpc.useUtils();
  const list = trpc.servicing.requests.list.useQuery(
    { audience: "customer", kind: "support", limit: 50, offset: 0 },
    readOptions
  );
  const thread = trpc.servicing.requests.get.useQuery(
    { id: requestId, audience: "customer" },
    { ...readOptions, enabled: !!requestId }
  );
  const create = trpc.servicing.requests.create.useMutation(recordOptions);
  const update = trpc.servicing.requests.update.useMutation(recordOptions);
  const keyFor = usePayloadKey();
  const [subject, setSubject] = useState(
    sampleEntryId
      ? "Question about a sample entry"
      : linkedCaseId
        ? "Question about my simulator case"
        : "Help with this prototype"
  );
  const [description, setDescription] = useState(
    params.get("recognition") === "unrecognised"
      ? "I do not recognise the linked illustrative entry. Please review this internal prototype request. No bank investigation has been requested."
      : linkedCaseId
        ? "Please help me understand the linked simulator case. I have not resent the transfer."
        : ""
  );
  const [review, setReview] = useState<ReturnType<typeof supportDraft> | null>(
    null
  );
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState("");
  const [created, setCreated] = useState<{
    id: string;
    reference: string;
  } | null>(null);
  const pendingSlot = `customer-reply:${requestId}`;
  const restoredReply = scopeCommands?.get(pendingSlot) as
    | Readonly<RequestUpdateInput>
    | undefined;
  const [reply, setReply] = useState(restoredReply?.message ?? "");
  const [replyReview, setReplyReview] = useState(restoredReply?.message ?? "");
  const pendingReply = useRef<Readonly<RequestUpdateInput> | null>(
    restoredReply ?? null
  );
  const [replySubmitted, setReplySubmitted] = useState(!!restoredReply);
  const [copyStatus, setCopyStatus] = useState("");
  const ownThread =
    thread.data && ownsCustomerSupport(user, thread.data.request)
      ? thread.data
      : null;
  const refresh = () => {
    void utils.servicing.requests.list.invalidate();
    void utils.servicing.notifications.list.invalidate({
      audience: "customer",
    });
  };
  if (scopeReady === false || !user || user.isActive === false)
    return <p role="status">Loading your authenticated support scope…</p>;
  return (
    <section className="sb-services" aria-label="Prototype support">
      <h1>Help, with a clear handoff.</h1>
      <p>
        These are durable internal prototype support records, not received bank
        tickets. No external message, bank investigation, dispute, reversal or
        emergency response is sent. For urgent account protection use your
        bank’s verified app, website or card contact details.
      </p>
      {!online && (
        <p className="sb-offline-inline" role="status">
          Offline: last loaded records are unverified. Drafts remain editable;
          nothing queues or replays on reconnect.
        </p>
      )}
      {requestId ? (
        <article className="sb-panel">
          <Link href={`${prefix}/support`}>Back to your support records</Link>
          {thread.isLoading || thread.fetchStatus === "paused" ? (
            <p role="status">Support thread unavailable until loaded online.</p>
          ) : thread.error || !ownThread ? (
            <ErrorNotice
              message="This support thread is unavailable for this customer. No private details are displayed."
              retry={
                online
                  ? () => {
                      void thread.refetch();
                    }
                  : undefined
              }
            />
          ) : (
            <>
              <h2>{ownThread.request.subject}</h2>
              <p>
                {ownThread.request.reference} · {ownThread.request.status} ·
                version {ownThread.request.version}
              </p>
              <p>{ownThread.request.description}</p>
              {ownThread.request.linkedCaseId && (
                <Link
                  href={`${prefix}/review/${encodeURIComponent(ownThread.request.linkedCaseId)}`}
                >
                  Open the linked simulator case (read its existing status; do
                  not resend)
                </Link>
              )}
              {ownThread.request.sampleEntryId && (
                <p>
                  Linked illustrative entry: {ownThread.request.sampleEntryId}.
                  This sample is unassigned to any account.
                </p>
              )}
              <ol className="sb-service-events">
                {ownThread.events.map(event => (
                  <li key={event.id}>
                    <strong>{event.action}</strong>
                    <p>{event.message}</p>
                    <small>{new Date(event.createdAt).toLocaleString()}</small>
                  </li>
                ))}
              </ol>
              {ownThread.request.status !== "closed" || replySubmitted ? (
                <form
                  onSubmit={event => {
                    event.preventDefault();
                    try {
                      setReplyReview(
                        supportDraft("Support reply", reply).description
                      );
                      setError("");
                    } catch (issue) {
                      setError((issue as Error).message);
                    }
                  }}
                >
                  <label className="sb-field">
                    Reply without secrets
                    <textarea
                      value={reply}
                      maxLength={1000}
                      disabled={update.isPending || replySubmitted}
                      onChange={event => {
                        setReply(event.target.value);
                        setReplyReview("");
                      }}
                    />
                  </label>
                  {!replyReview && (
                    <button
                      className="sb-button secondary"
                      disabled={update.isPending || replySubmitted}
                    >
                      Review reply
                    </button>
                  )}
                  {replyReview && (
                    <div className="sb-service-review">
                      <h3>Review your internal reply</h3>
                      <p>{replyReview}</p>
                      <button
                        type="button"
                        className="sb-button"
                        disabled={!online || update.isPending}
                        onClick={() => {
                          if (!isCurrentScope()) return;
                          const payload = {
                            id: ownThread.request.id,
                            audience: "customer" as const,
                            expectedVersion: ownThread.request.version,
                            action: "reply" as const,
                            message: replyReview,
                          };
                          if (
                            !pendingReply.current &&
                            scopeCommands?.size >= 32
                          ) {
                            setError(
                              "Too many unresolved commands. Resolve or explicitly discard an earlier one first."
                            );
                            return;
                          }
                          // Never rebase an unknown outcome onto a refreshed version.
                          const command =
                            pendingReply.current ??
                            Object.freeze({
                              ...payload,
                              idempotencyKey: crypto.randomUUID(),
                            });
                          pendingReply.current = command;
                          scopeCommands?.set(pendingSlot, command);
                          setReplySubmitted(true);
                          update.mutate(command, {
                            onSuccess: () => {
                              if (
                                !isCurrentScope() ||
                                pendingReply.current !== command
                              )
                                return;
                              pendingReply.current = null;
                              scopeCommands?.delete(pendingSlot);
                              setReplySubmitted(false);
                              setReply("");
                              setReplyReview("");
                              void thread.refetch();
                              refresh();
                            },
                          });
                        }}
                      >
                        Confirm internal reply
                      </button>
                      <button
                        type="button"
                        className="sb-text-button"
                        disabled={update.isPending || replySubmitted}
                        onClick={() => setReplyReview("")}
                      >
                        Edit reply
                      </button>
                      {replySubmitted && (
                        <>
                          <p role="status">
                            An outcome is unresolved. Confirm retries the exact
                            original reply and version, even after refresh. It
                            may already be saved.
                          </p>
                          <button
                            type="button"
                            className="sb-text-button"
                            disabled={update.isPending}
                            onClick={() => {
                              pendingReply.current = null;
                              scopeCommands?.delete(pendingSlot);
                              setReplySubmitted(false);
                              setReplyReview("");
                              update.reset();
                              setError(
                                "Previous outcome discarded locally, not undone. Inspect the thread before reviewing a new reply."
                              );
                            }}
                          >
                            Discard unresolved reply / review anew
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </form>
              ) : (
                <p>
                  This internal thread is closed. Start a new support review for
                  another question.
                </p>
              )}
            </>
          )}
        </article>
      ) : (
        <>
          {created && (
            <div className="sb-service-review" role="status">
              <h2>Internal record saved: {created.reference}</h2>
              <p>
                This is not a bank acknowledgement. No live support channel
                received it.
              </p>
              <Link
                href={`${prefix}/support?requestId=${encodeURIComponent(created.id)}`}
              >
                Open your internal support thread
              </Link>
            </div>
          )}
          <form
            className="sb-panel"
            onSubmit={event => {
              event.preventDefault();
              try {
                setReview(supportDraft(subject, description));
                setConsent(false);
                setError("");
              } catch (issue) {
                setError((issue as Error).message);
              }
            }}
          >
            <h2>Prepare a support summary</h2>
            <p>
              Never enter a PIN, OTP, password, full account number, BVN/NIN,
              card details, seed or private key. Only your scoped linked
              reference is needed.
            </p>
            {linkedCaseId && <p>Linked simulator case: {linkedCaseId}</p>}
            {sampleEntryId && (
              <p>Linked unassigned illustrative entry: {sampleEntryId}</p>
            )}
            {!review ? (
              <>
                <label className="sb-field">
                  Subject
                  <input
                    value={subject}
                    minLength={5}
                    maxLength={100}
                    onChange={event => setSubject(event.target.value)}
                    required
                  />
                </label>
                <label className="sb-field">
                  What would you like help understanding?
                  <textarea
                    value={description}
                    minLength={10}
                    maxLength={1000}
                    onChange={event => setDescription(event.target.value)}
                    required
                  />
                </label>
                <button className="sb-button">Review support summary</button>
              </>
            ) : (
              <div className="sb-service-review">
                <h3>Review — not yet recorded</h3>
                <strong>{review.subject}</strong>
                <p>{review.description}</p>
                <button
                  className="sb-text-button"
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(
                        `${review.subject}\n${review.description}\n${linkedCaseId ? `Simulator case: ${linkedCaseId}` : sampleEntryId ? `Sample entry: ${sampleEntryId}` : ""}\nUnsent internal prototype summary; not a bank ticket.`
                      );
                      setCopyStatus("Unsent summary copied. Keep it private.");
                    } catch {
                      setCopyStatus(
                        "Copy unavailable; the review remains visible."
                      );
                    }
                  }}
                >
                  Copy unsent summary
                </button>
                <p role="status">{copyStatus}</p>
                <label className="sb-checkbox">
                  <input
                    type="checkbox"
                    checked={consent}
                    onChange={event => setConsent(event.target.checked)}
                  />
                  I understand this saves an internal prototype record only,
                  with no bank action or external delivery.
                </label>
                <div className="sb-actions">
                  <button
                    className="sb-button"
                    type="button"
                    disabled={!consent || !online || create.isPending}
                    onClick={() => {
                      if (!isCurrentScope()) return;
                      const payload = {
                        kind: "support" as const,
                        audience: "customer" as const,
                        ...review,
                        ...(linkedCaseId ? { linkedCaseId } : {}),
                        ...(sampleEntryId ? { sampleEntryId } : {}),
                      };
                      create.mutate(
                        { ...payload, idempotencyKey: keyFor(payload) },
                        {
                          onSuccess: request => {
                            if (!isCurrentScope()) return;
                            setCreated(request);
                            setReview(null);
                            setDescription("");
                            setConsent(false);
                            refresh();
                          },
                        }
                      );
                    }}
                  >
                    {create.isPending
                      ? "Saving internal record…"
                      : "Confirm internal support record"}
                  </button>
                  <button
                    type="button"
                    className="sb-button secondary"
                    onClick={() => {
                      setReview(null);
                      setConsent(false);
                    }}
                    disabled={create.isPending}
                  >
                    Edit / cancel review
                  </button>
                </div>
              </div>
            )}
          </form>
          <article className="sb-panel">
            <h2>Your support records</h2>
            <p>
              Latest page: up to 50 records. Only your own support records from
              this page are shown; this is not bank-wide history.
            </p>
            {list.isLoading || list.fetchStatus === "paused" ? (
              <p role="status">
                Support history has not loaded. It is unavailable, not empty.
              </p>
            ) : list.error ? (
              <ErrorNotice
                message="Support history could not be loaded. Refresh online to check existing records before retrying a save."
                retry={
                  online
                    ? () => {
                        void list.refetch();
                      }
                    : undefined
                }
              />
            ) : (
              <>
                {list.data?.items
                  .filter(item => ownsCustomerSupport(user, item))
                  .map(item => (
                    <Link
                      className="sb-service-row"
                      key={item.id}
                      href={`${prefix}/support?requestId=${encodeURIComponent(item.id)}`}
                    >
                      <strong>{item.subject}</strong>
                      <span>
                        {item.reference} · {item.status}
                      </span>
                      <small>{new Date(item.updatedAt).toLocaleString()}</small>
                    </Link>
                  ))}
                {!list.data?.items.some(item =>
                  ownsCustomerSupport(user, item)
                ) && <p>No own support records in this loaded page.</p>}
              </>
            )}
          </article>
        </>
      )}
      {(error || create.error || update.error) && (
        <ErrorNotice
          message={
            error ||
            "We could not confirm this internal save. Inspect refreshed records; this does not resolve an unknown outcome. Confirm retries the original submitted reply, version and key. Discard explicitly before reviewing a different reply. No bank action is possible."
          }
        />
      )}
    </section>
  );
}

export function CustomerInbox({ prefix }: { prefix: string }) {
  const { user, scopeReady, isCurrentScope } = useAuth();
  const online = useBrowserOnline();
  const inbox = trpc.servicing.notifications.list.useQuery(
    { audience: "customer" },
    readOptions
  );
  const markRead = trpc.servicing.notifications.markRead.useMutation({
    ...recordOptions,
    onSuccess: () => {
      if (isCurrentScope()) void inbox.refetch();
    },
  });
  if (scopeReady === false || !user || user.isActive === false)
    return <p role="status">Loading your authenticated inbox scope…</p>;
  return (
    <section className="sb-services">
      <h1>Your internal inbox</h1>
      <p>
        Only your in-app prototype notifications. No SMS, email, bank alert or
        external delivery is connected. Coverage: latest 100 notifications, not
        full history.
      </p>
      {!online && (
        <p className="sb-offline-inline">
          Offline: last loaded inbox is unverified; read changes are not queued.
        </p>
      )}
      {inbox.isLoading || inbox.fetchStatus === "paused" ? (
        <p role="status">Inbox not yet loaded — unavailable, not empty.</p>
      ) : inbox.error ? (
        <ErrorNotice
          message="Your inbox is unavailable. No unread count is inferred."
          retry={
            online
              ? () => {
                  void inbox.refetch();
                }
              : undefined
          }
        />
      ) : (
        <>
          <p>{inbox.data?.unreadCount ?? 0} unread in the loaded coverage</p>
          {inbox.data?.items.length === 0 && (
            <p className="sb-panel">
              No internal notifications in the loaded inbox.
            </p>
          )}
          {inbox.data?.items.map(item => (
            <article className="sb-panel" key={item.id}>
              <h2>{item.title}</h2>
              <p>{item.body}</p>
              <small>
                {new Date(item.createdAt).toLocaleString()} ·{" "}
                {item.readAt ? "Read" : "Unread"}
              </small>
              <div className="sb-actions">
                {item.requestId && (
                  <Link
                    href={`${prefix}/support?requestId=${encodeURIComponent(item.requestId)}`}
                  >
                    Open related support record
                  </Link>
                )}
                {!item.readAt && (
                  <button
                    className="sb-button secondary"
                    disabled={!online || markRead.isPending}
                    onClick={() => {
                      if (isCurrentScope())
                        markRead.mutate({ id: item.id, audience: "customer" });
                    }}
                  >
                    Mark read
                  </button>
                )}
              </div>
            </article>
          ))}
        </>
      )}
      {markRead.error && (
        <ErrorNotice message="Read status could not be confirmed. Refresh online; no change is queued." />
      )}
    </section>
  );
}
