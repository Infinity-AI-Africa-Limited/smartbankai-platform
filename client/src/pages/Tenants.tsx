import { useState } from "react";
import { Link } from "wouter";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import {
  OwnerGate,
  PageHeading,
  Panel,
  ReadState,
  fieldClass,
  linkClass,
} from "@/components/owner/OwnerUI";

export default function Tenants() {
  return (
    <OwnerGate>
      <TenantDirectory />
    </OwnerGate>
  );
}
function TenantDirectory() {
  const [search, setSearch] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [reviewed, setReviewed] = useState(false);
  const [notice, setNotice] = useState("");
  const [draft, setDraft] = useState({
    name: "",
    slug: "",
    industry: "",
    country: "Nigeria",
    contactEmail: "",
    contactPhone: "",
    subscriptionTier: "starter" as "starter" | "growth" | "enterprise",
  });
  const tenants = trpc.tenants.list.useQuery(undefined, { retry: false });
  const create = trpc.tenants.create.useMutation({
    retry: false,
    networkMode: "always",
    onSuccess: async () => {
      setNotice(
        "Prototype tenant creation confirmed. Eight disabled agent configurations were requested; no bank deployment or live activation occurred."
      );
      setShowCreate(false);
      setReviewed(false);
      await tenants.refetch();
    },
  });
  const rows = (tenants.data ?? []).filter(row =>
    `${row.name} ${row.slug} ${row.country ?? ""}`
      .toLowerCase()
      .includes(search.trim().toLowerCase())
  );
  return (
    <div className="space-y-6">
      <PageHeading title="Tenant administration">
        Provision internal prototype tenants and inspect stored lifecycle state.
        Status changes do not deploy a bank integration.
      </PageHeading>
      <div className="flex flex-wrap gap-3 items-end">
        <label className="text-sm flex-1 max-w-md">
          Search loaded tenants
          <input
            aria-label="Search tenants"
            className={`${fieldClass} mt-1`}
            maxLength={100}
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </label>
        <Button
          onClick={() => {
            setShowCreate(!showCreate);
            setReviewed(false);
            create.reset();
          }}
        >
          Onboard prototype tenant
        </Button>
      </div>
      {notice && (
        <p role="status" className="text-blue-200">
          {notice}
        </p>
      )}
      {showCreate && (
        <Panel title="Create a synthetic/internal tenant">
          <form
            className="space-y-4"
            onSubmit={e => {
              e.preventDefault();
              setReviewed(true);
            }}
          >
            <fieldset
              disabled={reviewed || create.isPending}
              className="grid sm:grid-cols-2 gap-4"
            >
              {(
                [
                  ["name", "Institution name"],
                  ["slug", "Unique slug"],
                  ["industry", "Industry"],
                  ["country", "Country"],
                  ["contactEmail", "Contact email"],
                  ["contactPhone", "Contact phone"],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="text-sm">
                  {label}
                  <input
                    className={`${fieldClass} mt-1`}
                    type={key === "contactEmail" ? "email" : "text"}
                    required={key === "name" || key === "slug"}
                    minLength={key === "name" || key === "slug" ? 2 : undefined}
                    maxLength={
                      key === "slug"
                        ? 100
                        : key === "contactEmail"
                          ? 320
                          : key === "contactPhone"
                            ? 50
                            : 100
                    }
                    pattern={
                      key === "slug" ? "[a-z0-9]+(-[a-z0-9]+)*" : undefined
                    }
                    value={draft[key]}
                    onChange={e =>
                      setDraft({ ...draft, [key]: e.target.value })
                    }
                  />
                </label>
              ))}
              <label className="text-sm">
                Subscription tier
                <select
                  className={`${fieldClass} mt-1`}
                  value={draft.subscriptionTier}
                  onChange={e =>
                    setDraft({
                      ...draft,
                      subscriptionTier: e.target
                        .value as typeof draft.subscriptionTier,
                    })
                  }
                >
                  <option value="starter">Starter</option>
                  <option value="growth">Growth</option>
                  <option value="enterprise">Enterprise</option>
                </select>
              </label>
            </fieldset>
            {reviewed ? (
              <div className="space-y-3">
                <p>
                  Review: create <strong>{draft.name}</strong> ({draft.slug}) as
                  a trial tenant on the {draft.subscriptionTier} tier with eight
                  disabled agent records. This does not connect a bank, bill a
                  customer or provision a user.
                </p>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={create.isPending}
                    onClick={() => setReviewed(false)}
                  >
                    Edit tenant draft
                  </Button>
                  <Button
                    type="button"
                    disabled={create.isPending}
                    onClick={() =>
                      create.mutate({
                        ...draft,
                        contactEmail: draft.contactEmail.trim() || undefined,
                        contactPhone: draft.contactPhone.trim() || undefined,
                        industry: draft.industry.trim() || undefined,
                      })
                    }
                  >
                    {create.isPending
                      ? "Creating…"
                      : "Confirm prototype tenant"}
                  </Button>
                </div>
              </div>
            ) : (
              <Button type="submit">Review tenant creation</Button>
            )}
            {create.isError && (
              <p role="alert" className="text-amber-200">
                Tenant creation not confirmed. Refresh the directory and check
                the unique slug before retrying; an unknown response must not be
                treated as a new tenant.
              </p>
            )}
          </form>
        </Panel>
      )}
      <Panel title="Stored tenants">
        <ReadState query={tenants} empty={!rows.length}>
          <p className="text-xs text-slate-400">
            {rows.length} matching / {tenants.data?.length ?? 0} loaded SQL
            tenant records. Historical MAU and transaction fields are not live
            telemetry.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr>
                  {["Tenant", "Country", "Tier", "Lifecycle", "Actions"].map(
                    label => (
                      <th className="py-3 pr-4" key={label}>
                        {label}
                      </th>
                    )
                  )}
                </tr>
              </thead>
              <tbody>
                {rows.map(row => (
                  <tr key={row.id} className="border-t border-slate-700">
                    <td className="py-3 pr-4">
                      {row.name}
                      <span className="block text-xs text-slate-400">
                        #{row.id} · {row.slug}
                      </span>
                    </td>
                    <td>{row.country ?? "Not recorded"}</td>
                    <td>{row.subscriptionTier}</td>
                    <td>{row.status}</td>
                    <td className="space-y-2 py-3">
                      <Link
                        className={`${linkClass} block`}
                        href={`/tenants/${row.id}`}
                      >
                        Inspect / edit tenant
                      </Link>
                      <Link
                        className={`${linkClass} block`}
                        href={`/agents?tenantId=${row.id}`}
                      >
                        Agent configuration
                      </Link>
                      <Link
                        className={`${linkClass} block`}
                        href={`/tenant/workspace?tenantId=${row.id}`}
                      >
                        Servicing workspace
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </ReadState>
      </Panel>
    </div>
  );
}
