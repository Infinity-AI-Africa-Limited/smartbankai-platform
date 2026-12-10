import { useState } from "react";
import { Link } from "wouter";
import { useAuth } from "@/_core/hooks/useAuth";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Panel, ReadState, linkClass } from "./OwnerUI";
import { isoDate, ownerRequestDestination } from "./model";

export default function OwnerInbox() {
  const { user } = useAuth();
  const utils = trpc.useUtils();
  const [selected, setSelected] = useState<string | undefined>();
  const [unreadOnly, setUnreadOnly] = useState(false);
  const inbox = trpc.servicing.notifications.list.useQuery(undefined, {
    retry: false,
  });
  const detail = trpc.servicing.requests.get.useQuery(
    { id: selected ?? "" },
    { enabled: Boolean(selected), retry: false }
  );
  const mark = trpc.servicing.notifications.markRead.useMutation({
    retry: false,
    networkMode: "always",
    onSuccess: async () => {
      await utils.servicing.notifications.list.invalidate();
    },
  });
  const rows = (inbox.data?.items ?? []).filter(
    row => !unreadOnly || row.readAt === null
  );
  const destination = detail.data
    ? ownerRequestDestination(detail.data.request, user)
    : undefined;
  return (
    <div className="space-y-6">
      <Panel title="My in-app inbox">
        <p className="text-sm">
          Latest up to 100 SQL notifications addressed to your signed-in
          identity only. Tenant selection does not broaden recipient access. No
          external email, SMS, push or production monitoring is connected.
        </p>
        <label className="flex gap-2 items-center text-sm">
          <input
            type="checkbox"
            checked={unreadOnly}
            onChange={e => setUnreadOnly(e.target.checked)}
          />
          Show unread only in the loaded window
        </label>
        <ReadState query={inbox} empty={!rows.length}>
          <p className="text-xs text-slate-400">
            {inbox.data?.unreadCount} unread reported; {rows.length} matching of{" "}
            {inbox.data?.items.length} latest loaded notifications. Bounded
            inbox coverage, not complete history.
          </p>
          <ul className="space-y-4">
            {rows.map(row => (
              <li
                key={row.id}
                className="border-t border-slate-700 pt-4 space-y-2"
              >
                <div className="flex gap-2 flex-wrap justify-between">
                  <h3 className="font-medium text-white">{row.title}</h3>
                  <span className="text-xs text-slate-400">
                    {row.readAt === null
                      ? "Unread"
                      : `Read ${isoDate(row.readAt)}`}
                  </span>
                </div>
                <p className="text-sm break-words whitespace-pre-wrap">
                  {row.body}
                </p>
                <p className="text-xs text-slate-400">
                  Created {isoDate(row.createdAt)}
                </p>
                <div className="flex flex-wrap gap-2">
                  {row.requestId && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setSelected(row.requestId ?? undefined)}
                    >
                      Open linked request
                    </Button>
                  )}
                  {row.readAt === null && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={mark.isPending}
                      onClick={() => mark.mutate({ id: row.id })}
                    >
                      Mark notification read
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </ReadState>
        {mark.isError && (
          <p role="alert" className="text-amber-200 text-sm">
            Read acknowledgement not confirmed. Refresh the inbox before
            retrying; marking read is recipient-scoped and idempotent.
          </p>
        )}
        <Button
          variant="outline"
          disabled={inbox.isFetching}
          onClick={() => void inbox.refetch()}
        >
          Refresh my inbox
        </Button>
      </Panel>
      {selected && (
        <Panel title="Linked SQL request">
          <ReadState query={detail}>
            {detail.data && (
              <div className="space-y-3">
                <h3 className="font-semibold">
                  {detail.data.request.reference}: {detail.data.request.subject}
                </h3>
                <p className="text-sm">
                  Tenant #{detail.data.request.tenantId} ·{" "}
                  {detail.data.request.kind} · {detail.data.request.status} ·
                  version {detail.data.request.version}
                </p>
                <p className="text-sm whitespace-pre-wrap break-words">
                  {detail.data.request.description}
                </p>
                {destination?.href ? (
                  <Link className={linkClass} href={destination.href}>
                    {destination.label}
                  </Link>
                ) : (
                  <p className="text-sm text-amber-200">{destination?.label}</p>
                )}
                <ol className="space-y-3 text-sm">
                  {detail.data.events.map(event => (
                    <li
                      key={event.id}
                      className="border-t border-slate-700 pt-2"
                    >
                      <p>
                        {isoDate(event.createdAt)} · {event.action}
                      </p>
                      <p className="text-slate-300 break-words">
                        {event.message}
                      </p>
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </ReadState>
          <Button variant="outline" onClick={() => setSelected(undefined)}>
            Close linked request
          </Button>
        </Panel>
      )}
    </div>
  );
}
