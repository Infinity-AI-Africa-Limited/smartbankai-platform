import { useState } from "react";
import { CheckCircle2, FileCheck2, RefreshCw, ShieldAlert } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { formatMoney, statusLabels } from "@shared/banking";
import { Button } from "@/components/ui/button";
import { downloadText } from "@/components/operations/OperationsUI";
import { evidenceExport } from "@/components/operations/model";

export default function ApprovalCases() {
  const cases = trpc.banking.operationsCases.useQuery(undefined, {
    retry: false,
  });
  const [selected, setSelected] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState(false);
  const evidence = trpc.banking.operationsEvidence.useQuery(
    { caseId: selected ?? "00000000-0000-4000-8000-000000000000" },
    { enabled: !!selected, retry: false }
  );
  return (
    <div className="space-y-6 text-slate-200">
      <div className="flex justify-between items-start gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-white">
            Approval cases & evidence
          </h1>
          <p className="text-sm text-slate-400 mt-2">
            Shared customer-web and mobile workflow. Read-only operations access
            does not grant transaction-signing authority.
          </p>
        </div>
        <Button
          variant="outline"
          onClick={() => {
            void cases.refetch();
            if (selected) void evidence.refetch();
          }}
        >
          <RefreshCw size={15} />
          Refresh
        </Button>
      </div>
      <div className="border border-amber-300/20 bg-amber-300/5 rounded-xl p-4 flex gap-3 text-amber-200 text-xs">
        <ShieldAlert size={20} className="shrink-0" />
        <p>
          Preview cases use simulated proofs and settlement. Local SHA-256
          chains detect changes against stored evidence; no HSM checkpoint,
          external witness, WORM export or production bank adapter is connected.
        </p>
      </div>
      {cases.isLoading && <p role="status">Loading cases…</p>}
      {cases.error && (
        <p role="alert" className="text-red-300">
          {cases.error.message}
        </p>
      )}
      {cases.data?.length === 0 && (
        <div className="border border-slate-700 rounded-xl p-8 text-center text-slate-400">
          <FileCheck2 size={30} className="mx-auto mb-4" />
          No approval cases in your authorised bank scope.
        </div>
      )}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <section className="space-y-3">
          {cases.data?.map(c => (
            <button
              key={c.id}
              onClick={() => setSelected(c.id)}
              className={`w-full rounded-xl p-5 text-left border ${selected === c.id ? "border-cyan-300/50 bg-cyan-300/5" : "border-slate-700 bg-slate-900/60"}`}
            >
              <div className="flex justify-between gap-4">
                <strong>{c.envelope.beneficiaryName}</strong>
                <span>{formatMoney(c.envelope.amountMinor)}</span>
              </div>
              <p className="text-xs text-slate-400 mt-2">
                {statusLabels[c.status]} · {c.mode} · User {c.userId}
              </p>
              <p className="text-[10px] text-slate-500 mt-3 break-all">
                Case {c.id}
              </p>
            </button>
          ))}
        </section>
        <section>
          {!selected && (
            <div className="rounded-xl border border-dashed border-slate-700 p-8 text-sm text-slate-500">
              Choose a case to inspect its evidence and execution identity.
            </div>
          )}
          {evidence.isLoading && selected && (
            <p role="status">Verifying local evidence…</p>
          )}
          {evidence.error && (
            <p role="alert" className="text-red-300">
              {evidence.error.message}
            </p>
          )}
          {evidence.data && (
            <div className="rounded-xl border border-slate-700 bg-slate-900/60 p-5 space-y-5">
              <h2 className="font-semibold flex items-center gap-2">
                <CheckCircle2
                  size={18}
                  className={
                    evidence.data.verification.valid
                      ? "text-emerald-300"
                      : "text-red-300"
                  }
                />
                {evidence.data.verification.valid
                  ? "Local chain verified"
                  : "Evidence verification FAILED"}
              </h2>
              <dl className="text-xs space-y-3 break-all">
                <div>
                  <dt className="text-slate-500">Envelope digest</dt>
                  <dd className="font-mono mt-1">
                    {evidence.data.state.envelopeDigest}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">
                    RFC 9162 Merkle root · {evidence.data.verification.size}{" "}
                    events
                  </dt>
                  <dd className="font-mono mt-1">
                    {evidence.data.verification.rootHash}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Stable execution identity</dt>
                  <dd className="font-mono mt-1">
                    {evidence.data.state.execution.id}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Witness status</dt>
                  <dd className="text-amber-200 mt-1">
                    {evidence.data.witnessStatus}
                  </dd>
                </div>
              </dl>
              <p className="text-[11px] text-slate-500">
                {evidence.data.assurance}
              </p>
              <Button
                variant="outline"
                disabled={
                  !selected ||
                  evidence.isFetching ||
                  !!evidence.error ||
                  evidence.data.state.id !== selected
                }
                onClick={() => {
                  if (
                    !selected ||
                    !evidence.data ||
                    evidence.isFetching ||
                    evidence.error
                  )
                    return;
                  setDownloadError(false);
                  try {
                    const snapshot = evidenceExport(evidence.data, selected);
                    downloadText(
                      `local-evidence-${selected}.json`,
                      JSON.stringify(snapshot, null, 2)
                    );
                  } catch {
                    setDownloadError(true);
                  }
                }}
              >
                Download local evidence JSON · not_witnessed
              </Button>
              <p className="text-[11px] text-slate-400">
                Downloads the already-loaded snapshot only. No new server read,
                signing command, outbox acknowledgment or external witness is
                created.
              </p>
              {downloadError && (
                <p role="alert" className="text-red-200 text-xs">
                  Load the selected case's unwitnessed evidence before
                  downloading.
                </p>
              )}
              <div className="space-y-3">
                {evidence.data.state.events.map(e => (
                  <div key={e.id} className="border-t border-slate-700 pt-3">
                    <div className="text-xs text-slate-300">{e.type}</div>
                    <div className="text-[10px] text-slate-500 mt-1">
                      {new Date(e.at).toLocaleString()} · {e.actor}
                    </div>
                    <details className="text-[10px] mt-2 text-slate-400">
                      <summary className="cursor-pointer">
                        Canonical event evidence
                      </summary>
                      <pre className="mt-2 whitespace-pre-wrap break-all p-3 bg-black/20 rounded">
                        {
                          evidence.data.entries.find(
                            a => JSON.parse(a.canonicalEvent).event_id === e.id
                          )?.canonicalEvent
                        }
                      </pre>
                    </details>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
