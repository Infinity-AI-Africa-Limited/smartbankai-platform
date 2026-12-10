import { useState } from "react";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import { Button } from "@/components/ui/button";
import {
  OwnerGate,
  PageHeading,
  Panel,
  ReadState,
  ReasonDialog,
  fieldClass,
} from "@/components/owner/OwnerUI";
import { parseTenantSelection } from "@/components/owner/model";

type Membership = {
  userId: number;
  name: string;
  role: "platform_owner" | "tenant_admin" | "analyst" | "user";
  tenantId: number | null;
  isActive: boolean;
  expectedUpdatedAt: number;
};
export default function Users() {
  return (
    <OwnerGate>
      <UserAdministration />
    </OwnerGate>
  );
}
function UserAdministration() {
  const { user: actor } = useAuth();
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [edit, setEdit] = useState<Membership | null>(null);
  const [review, setReview] = useState(false);
  const [notice, setNotice] = useState("");
  const users = trpc.users.list.useQuery(undefined, { retry: false });
  const tenants = trpc.tenants.list.useQuery(undefined, { retry: false });
  const update = trpc.users.updateMembership.useMutation({
    retry: false,
    networkMode: "always",
    onSuccess: async () => {
      setEdit(null);
      setReview(false);
      setNotice(
        "Membership update saved. Re-reading SQL users; no other user was provisioned."
      );
      await users.refetch();
    },
  });
  const rows = (users.data ?? []).filter(
    row =>
      (!roleFilter ||
        (row.role === "admin" ? "platform_owner" : row.role) === roleFilter) &&
      `${row.id} ${row.name ?? ""} ${row.email ?? ""}`
        .toLowerCase()
        .includes(search.trim().toLowerCase())
  );
  const invalid =
    edit &&
    (((edit.role === "tenant_admin" || edit.role === "analyst") &&
      !edit.tenantId) ||
      (edit.role === "platform_owner" && edit.tenantId !== null) ||
      (edit.userId === actor?.id &&
        (edit.role !== "platform_owner" || !edit.isActive)));
  return (
    <div className="space-y-6">
      <PageHeading title="Users & tenant membership">
        Edit existing SQL identities only. The server enforces active-owner
        authorization, tenant existence, last-owner preservation and
        self-lockout protection.
      </PageHeading>
      {notice && (
        <p role="status" className="text-blue-200">
          {notice}
        </p>
      )}
      <Panel title="Existing identities">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm">
            Search loaded users
            <input
              aria-label="Search users"
              maxLength={100}
              className={`${fieldClass} mt-1`}
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
          </label>
          <label className="text-sm">
            Role filter
            <select
              className={`${fieldClass} mt-1`}
              value={roleFilter}
              onChange={e => setRoleFilter(e.target.value)}
            >
              <option value="">All roles</option>
              {["platform_owner", "tenant_admin", "analyst", "user"].map(
                role => (
                  <option key={role} value={role}>
                    {role}
                  </option>
                )
              )}
            </select>
          </label>
        </div>
        <ReadState query={users} empty={!rows.length}>
          <p className="text-xs text-slate-400">
            {rows.length} matching / {users.data?.length} loaded identities. No
            client-created test accounts.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr>
                  {["User", "Role", "Tenant", "Status", "Actions"].map(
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
                      <span>
                        {row.name ?? "Unnamed user"} · #{row.id}
                      </span>
                      <span className="block text-xs text-slate-400">
                        {row.email ?? "Email not recorded"}
                      </span>
                    </td>
                    <td>
                      {row.role === "admin"
                        ? "platform_owner (legacy admin)"
                        : row.role}
                    </td>
                    <td>
                      {row.tenantId == null ? "No tenant" : `#${row.tenantId}`}
                    </td>
                    <td>{row.isActive ? "Active" : "Inactive"}</td>
                    <td>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setEdit({
                            userId: row.id,
                            name: row.name ?? `User #${row.id}`,
                            role:
                              row.role === "admin"
                                ? "platform_owner"
                                : row.role,
                            tenantId: row.tenantId,
                            isActive: row.isActive,
                            expectedUpdatedAt: new Date(
                              row.updatedAt
                            ).valueOf(),
                          });
                          setReview(false);
                          update.reset();
                        }}
                      >
                        Edit membership
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </ReadState>
      </Panel>
      {edit && (
        <Panel title={`Membership draft: ${edit.name} (#${edit.userId})`}>
          <form
            className="space-y-4"
            onSubmit={event => {
              event.preventDefault();
              if (!invalid) setReview(true);
            }}
          >
            <label className="block text-sm">
              Role
              <select
                className={`${fieldClass} mt-1`}
                value={edit.role}
                onChange={e => {
                  const role = e.target.value as Membership["role"];
                  setEdit({
                    ...edit,
                    role,
                    tenantId: role === "platform_owner" ? null : edit.tenantId,
                  });
                }}
                disabled={edit.userId === actor?.id}
              >
                {["platform_owner", "tenant_admin", "analyst", "user"].map(
                  role => (
                    <option key={role} value={role}>
                      {role}
                    </option>
                  )
                )}
              </select>
            </label>
            <label className="block text-sm">
              Tenant membership
              <select
                className={`${fieldClass} mt-1`}
                value={edit.tenantId ?? ""}
                disabled={edit.role === "platform_owner" || tenants.isError}
                onChange={e =>
                  setEdit({
                    ...edit,
                    tenantId: parseTenantSelection(e.target.value) ?? null,
                  })
                }
              >
                <option value="">No tenant</option>
                {(tenants.data ?? []).map(tenant => (
                  <option key={tenant.id} value={tenant.id}>
                    {tenant.name} · #{tenant.id}
                  </option>
                ))}
              </select>
            </label>
            {tenants.isError && (
              <p role="alert" className="text-amber-200">
                Tenant directory unavailable. Refresh it before changing
                membership.
              </p>
            )}
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={edit.isActive}
                disabled={edit.userId === actor?.id}
                onChange={e => setEdit({ ...edit, isActive: e.target.checked })}
              />
              Identity is active
            </label>
            {edit.userId === actor?.id && (
              <p className="text-sm text-amber-200">
                Your own active owner role cannot be removed from this form.
              </p>
            )}
            {invalid && (
              <p role="alert" className="text-amber-200">
                Staff require a tenant; platform owners have no tenant
                membership. Self-lockout is not permitted.
              </p>
            )}
            <div className="flex gap-2">
              <Button
                type="submit"
                disabled={
                  Boolean(invalid) || tenants.isError || tenants.isLoading
                }
              >
                Prepare reasoned membership change
              </Button>
              <Button
                variant="outline"
                type="button"
                onClick={() => setEdit(null)}
              >
                Discard draft
              </Button>
            </div>
          </form>
        </Panel>
      )}
      {review && edit && (
        <ReasonDialog
          title="Review identity access change"
          open
          pending={update.isPending}
          error={update.isError}
          onClose={() => setReview(false)}
          onConfirm={reason =>
            update.mutate({
              userId: edit.userId,
              role: edit.role,
              tenantId: edit.tenantId,
              isActive: edit.isActive,
              reason,
              expectedUpdatedAt: edit.expectedUpdatedAt,
            })
          }
        >
          <p className="text-sm">
            User #{edit.userId}: <strong>{edit.name}</strong>
          </p>
          <p className="text-sm">
            Requested role: <strong>{edit.role}</strong>; tenant:{" "}
            <strong>{edit.tenantId ?? "none"}</strong>; active:{" "}
            <strong>{String(edit.isActive)}</strong>.
          </p>
          <p className="text-amber-200 text-sm">
            This changes the existing user's access. Last-owner and cross-tenant
            safety are enforced by the server, not inferred by this preview.
          </p>
        </ReasonDialog>
      )}
    </div>
  );
}
