import { useState } from "react";
import { Link, useParams } from "wouter";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import {
  OwnerGate,
  PageHeading,
  Panel,
  ReadState,
  ReasonDialog,
  fieldClass,
  linkClass,
} from "@/components/owner/OwnerUI";
import { isoDate, parseTenantSelection } from "@/components/owner/model";

type TenantEdit = {
  name: string;
  status: "active" | "inactive" | "suspended" | "trial";
  subscriptionTier: "starter" | "growth" | "enterprise";
  deploymentRegion: string;
};
export default function TenantDetail() {
  const { id } = useParams<{ id: string }>();
  return (
    <OwnerGate>
      <TenantRecord key={id} />
    </OwnerGate>
  );
}
function TenantRecord() {
  const { id } = useParams<{ id: string }>();
  const tenantId = parseTenantSelection(id);
  const [edit, setEdit] = useState<TenantEdit | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [expectedUpdatedAt, setExpectedUpdatedAt] = useState<number>();
  const [notice, setNotice] = useState("");
  const query = trpc.tenants.byId.useQuery(
    { id: tenantId ?? 0 },
    { enabled: Boolean(tenantId), retry: false }
  );
  const update = trpc.tenants.update.useMutation({
    retry: false,
    networkMode: "always",
    onSuccess: async () => {
      setNotice(
        "Tenant update saved; re-reading the SQL record. This did not deploy or activate a bank integration."
      );
      setEdit(null);
      setConfirm(false);
      await query.refetch();
    },
  });
  if (!tenantId)
    return (
      <Panel title="Invalid tenant reference">
        <Link className={linkClass} href="/tenants">
          Return to tenants
        </Link>
      </Panel>
    );
  const tenant = query.data;
  return (
    <div className="space-y-6">
      <Link className={linkClass} href="/tenants">
        Back to tenants
      </Link>
      <PageHeading title={tenant?.name ?? "Tenant record"}>
        Lifecycle and subscription values are stored prototype configuration,
        not deployment evidence.
      </PageHeading>
      {notice && (
        <p role="status" className="text-blue-200">
          {notice}
        </p>
      )}
      <ReadState query={query} empty={!tenant}>
        {tenant && (
          <>
            <Panel title={`Tenant #${tenant.id}`}>
              <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 text-sm">
                {[
                  ["Name", tenant.name],
                  ["Slug", tenant.slug],
                  ["Lifecycle", tenant.status],
                  ["Tier", tenant.subscriptionTier],
                  [
                    "Deployment model (configuration only)",
                    tenant.deploymentModel ?? "Not recorded",
                  ],
                  [
                    "Configured region",
                    tenant.deploymentRegion ?? "Not recorded",
                  ],
                  [
                    "Subscription start (stored)",
                    isoDate(tenant.subscriptionStartDate),
                  ],
                  [
                    "Subscription end (stored)",
                    isoDate(tenant.subscriptionEndDate),
                  ],
                  ["Created", isoDate(tenant.createdAt)],
                  ["Updated", isoDate(tenant.updatedAt)],
                ].map(([label, value]) => (
                  <div key={label}>
                    <dt className="text-slate-400">{label}</dt>
                    <dd className="mt-1 break-words">{value}</dd>
                  </div>
                ))}
              </dl>
              <p className="text-xs text-slate-400">
                No billing cycle, next renewal or automatic subscription
                extension is inferred from these dates.
              </p>
              <div className="flex flex-wrap gap-3">
                <Button
                  onClick={() => {
                    setEdit({
                      name: tenant.name,
                      status: tenant.status,
                      subscriptionTier: tenant.subscriptionTier,
                      deploymentRegion: tenant.deploymentRegion ?? "",
                    });
                    setExpectedUpdatedAt(new Date(tenant.updatedAt).valueOf());
                    update.reset();
                  }}
                >
                  Edit lifecycle / configuration
                </Button>
                <Link
                  className={linkClass}
                  href={`/agents?tenantId=${tenant.id}`}
                >
                  Manage tenant agent configuration
                </Link>
                <Link
                  className={linkClass}
                  href={`/billing?tenantId=${tenant.id}`}
                >
                  Prototype invoice ledger
                </Link>
                <Link
                  className={linkClass}
                  href={`/tenant/workspace?tenantId=${tenant.id}`}
                >
                  Servicing
                </Link>
                <Link
                  className={linkClass}
                  href={`/tenant/approval-cases?tenantId=${tenant.id}`}
                >
                  Approval-case evidence
                </Link>
              </div>
            </Panel>
            {edit && (
              <Panel title="Tenant change draft">
                <form
                  className="grid gap-4 sm:grid-cols-2"
                  onSubmit={event => {
                    event.preventDefault();
                    setConfirm(true);
                  }}
                >
                  <label className="text-sm">
                    Name
                    <input
                      required
                      minLength={2}
                      maxLength={255}
                      className={`${fieldClass} mt-1`}
                      value={edit.name}
                      onChange={e => setEdit({ ...edit, name: e.target.value })}
                    />
                  </label>
                  <label className="text-sm">
                    Lifecycle status
                    <select
                      className={`${fieldClass} mt-1`}
                      value={edit.status}
                      onChange={e =>
                        setEdit({
                          ...edit,
                          status: e.target.value as TenantEdit["status"],
                        })
                      }
                    >
                      {["trial", "active", "inactive", "suspended"].map(
                        status => (
                          <option key={status} value={status}>
                            {status}
                          </option>
                        )
                      )}
                    </select>
                  </label>
                  <label className="text-sm">
                    Subscription tier
                    <select
                      className={`${fieldClass} mt-1`}
                      value={edit.subscriptionTier}
                      onChange={e =>
                        setEdit({
                          ...edit,
                          subscriptionTier: e.target
                            .value as TenantEdit["subscriptionTier"],
                        })
                      }
                    >
                      {["starter", "growth", "enterprise"].map(tier => (
                        <option key={tier} value={tier}>
                          {tier}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="text-sm">
                    Configured deployment region
                    <input
                      required
                      maxLength={100}
                      className={`${fieldClass} mt-1`}
                      value={edit.deploymentRegion}
                      onChange={e =>
                        setEdit({ ...edit, deploymentRegion: e.target.value })
                      }
                    />
                  </label>
                  <Button type="submit">Prepare reasoned tenant change</Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setEdit(null)}
                  >
                    Discard draft
                  </Button>
                </form>
              </Panel>
            )}
            {confirm && edit && (
              <ReasonDialog
                title="Review tenant update"
                open
                onClose={() => setConfirm(false)}
                pending={update.isPending}
                error={update.isError}
                onConfirm={reason =>
                  update.mutate({
                    id: tenantId,
                    data: edit,
                    reason,
                    expectedUpdatedAt,
                  })
                }
              >
                <dl className="text-sm space-y-2">
                  {Object.entries(edit).map(([key, value]) => (
                    <div key={key}>
                      <dt className="text-slate-400">{key}</dt>
                      <dd className="break-words">
                        {String(
                          tenant[key as keyof typeof tenant] ?? "Not recorded"
                        )}{" "}
                        → <strong>{value}</strong>
                      </dd>
                    </div>
                  ))}
                </dl>
                <p className="text-amber-200 text-sm">
                  Suspension or inactivation changes tenant access. Subscription
                  dates are unchanged. No live deployment is performed.
                </p>
              </ReasonDialog>
            )}
          </>
        )}
      </ReadState>
    </div>
  );
}
