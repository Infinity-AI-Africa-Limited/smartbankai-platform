import { Link } from "wouter";
import { trpc } from "@/lib/trpc";
import { Panel, ReadState, linkClass } from "./OwnerUI";
import { isoDate, scopedHref } from "./model";

export default function OwnerReadiness({ tenantId }: { tenantId?: number }) {
  const context = trpc.servicing.context.useQuery(undefined, { retry: false });
  return (
    <div className="space-y-6">
      <Panel title="Server capability register">
        <ReadState query={context}>
          <p className="text-xs text-slate-400">
            Source {context.data?.source}; as-of {isoDate(context.data?.asOf)}.
            This register reports implementation boundaries, not certification
            or a successful health probe.
          </p>
          <div className="overflow-x-auto">
            <table className="text-sm text-left w-full">
              <thead>
                <tr>
                  <th className="py-3 pr-4">Capability</th>
                  <th className="pr-4">Reported state</th>
                  <th>Reason / boundary</th>
                </tr>
              </thead>
              <tbody>
                {context.data?.capabilities.map(capability => (
                  <tr
                    key={capability.name}
                    className="border-t border-slate-700"
                  >
                    <td className="py-3 pr-4">{capability.name}</td>
                    <td className="pr-4">{capability.status}</td>
                    <td>{capability.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </ReadState>
      </Panel>
      <Panel title="Audit-readiness scope">
        <ul className="list-disc pl-5 space-y-2 text-sm">
          <li>
            SQL servicing events and invoice lifecycle reasons are internal
            append-only records; general audit exports intentionally expose
            metadata only.
          </li>
          <li>
            Report artifacts expose their own bounded coverage, source, as-of
            time and digest. A stored digest is not an independent attestation
            or external evidence acknowledgement.
          </li>
          <li>
            Approval-case evidence remains read-only here. Internal
            support/review records cannot execute payment commands, approve
            credit, block a customer, file an SAR or change signing controls.
          </li>
          <li>
            Retention, external witnessing, production identity controls,
            monitoring, backup restoration and independent security
            certification are not established by these UI screens.
          </li>
        </ul>
        <div className="flex gap-4 flex-wrap">
          <Link className={linkClass} href={scopedHref("/audit", tenantId)}>
            Read SQL audit and reports
          </Link>
          <Link
            className={linkClass}
            href={scopedHref("/tenant/approval-cases", tenantId)}
          >
            Read approval-case evidence
          </Link>
        </div>
      </Panel>
      <Panel title="Bank UAT and production dependencies remain blocked">
        <p className="text-sm text-amber-200">
          Live bank execution, ML activation, HSM, external notifications and
          real billing/collections are disconnected. No synthetic result is a
          production-readiness or regulatory-efficacy claim.
        </p>
        <p className="text-sm">
          A design-partner bank must sign the UAT agreement and DPA and provide
          bank-authorised data before independent model validation, threshold
          calibration, fairness checks and MLRO approval. Private-staging
          security controls, identity/mTLS, governance, integration/negative
          authorization testing, load/chaos testing, backup/recovery and
          designated approval gates remain required. The deferred activation
          checklist is unchanged.
        </p>
        <Link
          className={linkClass}
          href={scopedHref("/tenant/workspace?tab=readiness", tenantId)}
        >
          Open tenant operations readiness
        </Link>
      </Panel>
    </div>
  );
}
