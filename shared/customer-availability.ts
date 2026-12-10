export type CustomerReadKind = "workspace" | "cases" | "review" | "assistant";

const readFailures: Record<CustomerReadKind, string> = {
  workspace: "We could not load your banking workspace.",
  cases: "We could not load your cases.",
  review: "We could not load this review.",
  assistant: "We could not load the assistant response.",
};

const reviewSafety =
  " The existing payment outcome is not known. Never resend the payment; refresh read-only status to check the existing case.";

/** Only known error codes affect this copy; never interpolate backend details. */
export function customerReadErrorMessage(
  kind: CustomerReadKind,
  online: boolean,
  code?: string
): string {
  let guidance: string;
  if (code === "UNAUTHORIZED") {
    guidance =
      "Your session may have expired. Sign in again to read your status.";
  } else if (code === "FORBIDDEN") {
    guidance =
      "Your account does not have access to this information. Check that you are signed in with the right account.";
  } else if (!online) {
    guidance =
      "You're offline. Samples already loaded remain browsable. Reconnect to the internet, then refresh read-only status. No payments are queued or automatically retried.";
  } else {
    guidance =
      "Refresh to read the latest status. Being online does not confirm a bank connection. No payments are queued or automatically retried.";
  }

  return `${readFailures[kind]} ${guidance}${kind === "review" ? reviewSafety : ""}`;
}
