import { useState } from "react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Panel, ReadState, ReasonDialog, fieldClass } from "./OwnerUI";
import { isoDate, newCommandKey } from "./model";

type SettingDraft = {
  reviewThreshold: number;
  escalationThreshold: number;
  inAppEnabled: boolean;
  expectedVersion: number;
  idempotencyKey: string;
};
export default function OwnerSettings({ tenantId }: { tenantId?: number }) {
  if (!tenantId)
    return (
      <Panel title="Select a tenant first">
        <p className="text-sm">
          Owner settings require an explicit tenant. No global setting is
          invented and no default tenant is inferred.
        </p>
      </Panel>
    );
  return <TenantSettings key={tenantId} tenantId={tenantId} />;
}
function TenantSettings({ tenantId }: { tenantId: number }) {
  const query = trpc.servicing.settings.get.useQuery(
    { tenantId },
    { retry: false }
  );
  const [draft, setDraft] = useState<SettingDraft | null>(null);
  const [review, setReview] = useState(false);
  const [notice, setNotice] = useState("");
  const save = trpc.servicing.settings.save.useMutation({
    retry: false,
    networkMode: "always",
    onSuccess: async () => {
      setDraft(null);
      setReview(false);
      setNotice(
        "Prototype preferences saved; re-reading SQL settings. Agent activation and banking policy are unchanged."
      );
      await query.refetch();
    },
  });
  const valid =
    draft &&
    Number.isInteger(draft.reviewThreshold) &&
    Number.isInteger(draft.escalationThreshold) &&
    draft.reviewThreshold >= 0 &&
    draft.reviewThreshold <= draft.escalationThreshold &&
    draft.escalationThreshold <= 100;
  return (
    <div className="space-y-6">
      <Panel title={`Tenant #${tenantId} · internal review preferences`}>
        <p className="text-sm text-amber-200">
          Thresholds are inert prototype preferences. Saving them does not
          enable an agent, change a fraud/credit decision, modify bank signing
          policy, or send external messages.
        </p>
        {notice && (
          <p role="status" className="text-blue-200">
            {notice}
          </p>
        )}
        <ReadState query={query}>
          {query.data && (
            <>
              <p className="text-sm">
                Source {query.data.source}; version {query.data.version}.{" "}
                {query.data.version === 0
                  ? "Unsaved defaults: no persisted settings row yet."
                  : `Stored update time: ${isoDate(query.data.updatedAt)}.`}
              </p>
              <dl className="grid gap-3 sm:grid-cols-3 text-sm">
                <div>
                  <dt className="text-slate-400">Review threshold</dt>
                  <dd>{query.data.reviewThreshold}</dd>
                </div>
                <div>
                  <dt className="text-slate-400">Escalation threshold</dt>
                  <dd>{query.data.escalationThreshold}</dd>
                </div>
                <div>
                  <dt className="text-slate-400">In-app preference</dt>
                  <dd>
                    {query.data.inAppEnabled
                      ? "Enabled preference"
                      : "Disabled preference"}
                  </dd>
                </div>
              </dl>
              <Button
                disabled={query.isFetching}
                onClick={() => {
                  if (query.data) {
                    setDraft({
                      reviewThreshold: query.data.reviewThreshold,
                      escalationThreshold: query.data.escalationThreshold,
                      inAppEnabled: query.data.inAppEnabled,
                      expectedVersion: query.data.version,
                      idempotencyKey: newCommandKey("settings"),
                    });
                    save.reset();
                  }
                }}
              >
                Edit prototype preferences
              </Button>
            </>
          )}
        </ReadState>
        <Button
          variant="outline"
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          Refresh stored settings
        </Button>
      </Panel>
      {draft && (
        <Panel title="Settings change draft">
          <form
            className="space-y-4"
            onSubmit={e => {
              e.preventDefault();
              if (valid) setReview(true);
            }}
          >
            <div className="grid sm:grid-cols-2 gap-4">
              <label className="text-sm">
                Review threshold (0–100)
                <input
                  className={`${fieldClass} mt-1`}
                  type="number"
                  required
                  min={0}
                  max={100}
                  step={1}
                  value={
                    Number.isNaN(draft.reviewThreshold)
                      ? ""
                      : draft.reviewThreshold
                  }
                  onChange={e =>
                    setDraft({
                      ...draft,
                      reviewThreshold:
                        e.target.value === "" ? NaN : Number(e.target.value),
                    })
                  }
                />
              </label>
              <label className="text-sm">
                Escalation threshold (review–100)
                <input
                  className={`${fieldClass} mt-1`}
                  type="number"
                  required
                  min={0}
                  max={100}
                  step={1}
                  value={
                    Number.isNaN(draft.escalationThreshold)
                      ? ""
                      : draft.escalationThreshold
                  }
                  onChange={e =>
                    setDraft({
                      ...draft,
                      escalationThreshold:
                        e.target.value === "" ? NaN : Number(e.target.value),
                    })
                  }
                />
              </label>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={draft.inAppEnabled}
                onChange={e =>
                  setDraft({ ...draft, inAppEnabled: e.target.checked })
                }
              />
              In-app notification preference (not SMS/email/push)
            </label>
            {!valid && (
              <p role="alert" className="text-amber-200 text-sm">
                Use integer thresholds from 0–100; escalation must not be below
                review.
              </p>
            )}
            <div className="flex gap-2">
              <Button type="submit" disabled={!valid}>
                Prepare reasoned settings change
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => setDraft(null)}
              >
                Discard draft
              </Button>
            </div>
          </form>
        </Panel>
      )}
      {review && draft && (
        <ReasonDialog
          key={tenantId}
          title="Review inert prototype settings"
          open
          pending={save.isPending}
          error={save.isError}
          safeErrorCode={save.error?.data?.code}
          onValidationCorrection={() => {
            setDraft({ ...draft, idempotencyKey: newCommandKey("settings") });
            save.reset();
          }}
          onClose={() => {
            setReview(false);
            setDraft(null);
          }}
          onConfirm={reason => save.mutate({ tenantId, ...draft, reason })}
        >
          <p className="text-sm">
            Tenant #{tenantId}; expected version {draft.expectedVersion}. Review
            threshold {draft.reviewThreshold}; escalation threshold{" "}
            {draft.escalationThreshold}; in-app preference{" "}
            {draft.inAppEnabled ? "enabled" : "disabled"}.
          </p>
          <p className="text-sm text-amber-200">
            This stores internal preferences only. No banking command, ML
            activation or policy/signing authority changes.
          </p>
        </ReasonDialog>
      )}
    </div>
  );
}
