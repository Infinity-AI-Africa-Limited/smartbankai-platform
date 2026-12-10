import { useState } from "react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Panel, ReadState } from "./OwnerUI";
import { csv, downloadCsv, isoDate, newCommandKey } from "./model";

export default function OwnerReports({ tenantId }: { tenantId?: number }) {
  const [selected, setSelected] = useState<string | undefined>();
  const [command, setCommand] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState(false);
  const reports = trpc.servicing.requests.list.useQuery(
    { tenantId, kind: "report", limit: 25, offset: 0 },
    { retry: false }
  );
  const detail = trpc.servicing.requests.get.useQuery(
    { id: selected ?? "" },
    { enabled: Boolean(selected), retry: false }
  );
  const create = trpc.servicing.requests.create.useMutation({
    retry: false,
    networkMode: "always",
    onSuccess: async result => {
      setSelected(result.id);
      setCommand(null);
      await reports.refetch();
    },
  });
  const artifact = detail.data?.request.artifact;
  return (
    <Panel title="Durable internal report artifacts">
      <p className="text-sm">
        Generate a bounded SQL snapshot of this tenant's servicing records. This
        is not a bank statement, regulatory report, attested audit export or
        filing.
      </p>
      {tenantId ? (
        command ? (
          <div className="space-y-3 rounded border border-amber-500 p-3">
            <p className="text-sm">
              Review: create one durable internal servicing report for tenant #
              {tenantId}. The artifact captures only the server's bounded record
              coverage and carries its source, as-of time and digest.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                disabled={create.isPending}
                onClick={() =>
                  create.mutate({
                    tenantId,
                    kind: "report",
                    subject: "Internal servicing snapshot",
                    description:
                      "Owner-requested bounded SQL prototype servicing snapshot for internal review only; not a regulatory filing.",
                    idempotencyKey: command,
                  })
                }
              >
                {create.isPending
                  ? "Saving report…"
                  : "Confirm internal report creation"}
              </Button>
              <Button
                variant="outline"
                disabled={create.isPending}
                onClick={() => setCommand(null)}
              >
                Discard report review
              </Button>
            </div>
            {create.isError && (
              <p role="alert" className="text-amber-200">
                Report creation not confirmed. Refresh reports; retry uses the
                same command key and must not be interpreted as a filing.
              </p>
            )}
          </div>
        ) : (
          <Button
            onClick={() => {
              create.reset();
              setCommand(newCommandKey("owner-report"));
            }}
          >
            Review new internal report
          </Button>
        )
      ) : (
        <p className="text-amber-200 text-sm">
          Choose a tenant to generate a scoped artifact. Global audit viewing
          cannot silently choose one.
        </p>
      )}
      <ReadState query={reports} empty={!reports.data?.items.length}>
        <p className="text-xs text-slate-400">
          Latest {reports.data?.items.length} of {reports.data?.total} scoped
          SQL report requests; not all historical reports.
        </p>
        <ul className="space-y-2">
          {reports.data?.items.map(report => (
            <li key={report.id}>
              <Button
                variant="outline"
                className="max-w-full h-auto whitespace-normal text-left"
                onClick={() => setSelected(report.id)}
              >
                {report.reference} · tenant #{report.tenantId} ·{" "}
                {isoDate(report.createdAt)}
              </Button>
            </li>
          ))}
        </ul>
      </ReadState>
      {selected && (
        <ReadState query={detail}>
          {artifact ? (
            <div className="space-y-3 border-t border-slate-700 pt-4">
              <h3 className="font-semibold text-white">{artifact.title}</h3>
              <p className="text-sm">
                Source {artifact.source}; tenant #{artifact.scopeTenantId};
                as-of {isoDate(artifact.asOf)}. Coverage: {artifact.coverage}
              </p>
              <p className="text-sm text-amber-200">{artifact.disclaimer}</p>
              <p className="text-xs font-mono break-all">
                Stored artifact digest (not an external attestation):{" "}
                {artifact.digest}
              </p>
              <p className="text-sm">{artifact.rows.length} artifact rows.</p>
              <div className="overflow-x-auto">
                <table className="text-sm w-full text-left">
                  <thead>
                    <tr>
                      {["Reference", "Kind", "State", "Created UTC"].map(
                        label => (
                          <th key={label} className="py-2 pr-3">
                            {label}
                          </th>
                        )
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {artifact.rows.map((row, index) => (
                      <tr
                        className="border-t border-slate-700"
                        key={`${row.reference}-${index}`}
                      >
                        <td className="py-2 pr-3">{row.reference}</td>
                        <td className="pr-3">{row.kind}</td>
                        <td className="pr-3">{row.status}</td>
                        <td>{isoDate(row.createdAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Button
                disabled={
                  detail.isError || detail.isFetching || !artifact.rows.length
                }
                onClick={() => {
                  setDownloadError(false);
                  try {
                    downloadCsv(
                      "internal-servicing-artifact.csv",
                      csv(
                        [
                          "source",
                          "tenant_id",
                          "as_of_utc",
                          "coverage",
                          "reference",
                          "kind",
                          "status",
                          "created_at_utc",
                          "digest",
                          "disclaimer",
                        ],
                        artifact.rows.map(row => [
                          artifact.source,
                          artifact.scopeTenantId,
                          isoDate(artifact.asOf),
                          artifact.coverage,
                          row.reference,
                          row.kind,
                          row.status,
                          isoDate(row.createdAt),
                          artifact.digest,
                          artifact.disclaimer,
                        ])
                      )
                    );
                  } catch {
                    setDownloadError(true);
                  }
                }}
              >
                Download actual report artifact CSV
              </Button>
              {downloadError && (
                <p role="alert" className="text-amber-200">
                  Report CSV download failed. The stored artifact is unchanged.
                </p>
              )}
            </div>
          ) : (
            <p>No stored artifact is attached to this report request.</p>
          )}
        </ReadState>
      )}
    </Panel>
  );
}
