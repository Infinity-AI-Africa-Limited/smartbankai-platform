import type { InsightCard, IntentResult } from "../../shared/banking";
import { formatMoney } from "../../shared/banking";
import { SANDBOX_ACCOUNTS, SANDBOX_BENEFICIARIES } from "./policy";

export const SANDBOX_ACTIVITY = [
  {
    id: "sample-1",
    name: "Shoprite Ikeja",
    category: "Groceries",
    amountMinor: "1540000",
    direction: "debit",
    date: "2026-12-09",
    review: false,
  },
  {
    id: "sample-2",
    name: "Salary payment",
    category: "Income",
    amountMinor: "45000000",
    direction: "credit",
    date: "2026-12-08",
    review: false,
  },
  {
    id: "sample-3",
    name: "DSTV subscription",
    category: "Entertainment",
    amountMinor: "2450000",
    direction: "debit",
    date: "2026-12-07",
    review: false,
  },
  {
    id: "sample-4",
    name: "MTN airtime",
    category: "Connectivity",
    amountMinor: "500000",
    direction: "debit",
    date: "2026-12-07",
    review: false,
  },
  {
    id: "sample-5",
    name: "Uber Lagos",
    category: "Transport",
    amountMinor: "820000",
    direction: "debit",
    date: "2026-12-06",
    review: true,
  },
  {
    id: "sample-6",
    name: "Ada Obi",
    category: "Transfers",
    amountMinor: "2500000",
    direction: "debit",
    date: "2026-12-05",
    review: false,
  },
] as const;
export const SANDBOX_BILLS = [
  {
    name: "Electricity",
    amountMinor: "1500000",
    due: "2026-12-12",
    status: "Not paid",
  },
  {
    name: "Internet subscription",
    amountMinor: "2500000",
    due: "2026-12-14",
    status: "Not paid",
  },
];
const base = {
  limitations: "Illustrative sandbox data, not a live bank statement.",
  source: "Sandbox statement · 5–9 December 2026",
};
export function insight(type: InsightCard["type"]): InsightCard {
  if (type === "balance")
    return {
      ...base,
      type,
      title: "A clearer picture of your money",
      summary:
        "These are the available balances in your sample accounts. Neither account is connected to a live bank.",
      evidence: SANDBOX_ACCOUNTS.map(a => ({
        label: `${a.name} ${a.maskedAccount}`,
        value: formatMoney(a.balanceMinor),
      })),
      nextAction:
        "Open the transfer form to prepare a review. Nothing moves from this card.",
    };
  if (type === "spending") {
    const debits = SANDBOX_ACTIVITY.filter(a => a.direction === "debit");
    const total = debits.reduce((n, a) => n + BigInt(a.amountMinor), BigInt(0));
    return {
      ...base,
      type,
      title: "Your spending, explained",
      summary: `${formatMoney(String(total))} went out across ${debits.length} sample transactions. Transfers and subscriptions make up the largest amounts in this small sample.`,
      evidence: debits.map(a => ({
        label: `${a.name} · ${a.date}`,
        value: formatMoney(a.amountMinor),
      })),
      nextAction:
        "Check a transaction or ask for help with an unrecognised charge.",
    };
  }
  if (type === "bills")
    return {
      ...base,
      type,
      title: "Coming up this week",
      summary:
        "Two sample bills are due soon. SmartBank has not paid or scheduled either one.",
      evidence: SANDBOX_BILLS.map(b => ({
        label: `${b.name} · due ${b.due}`,
        value: formatMoney(b.amountMinor),
      })),
      nextAction:
        "Use your bank's approved bill-payment service. Live biller authorisation is not connected here.",
    };
  if (type === "security")
    return {
      ...base,
      type,
      title: "Let's check that transaction",
      summary:
        "The sample Uber Lagos debit is marked for review. A review signal does not establish fraud and does not block your account.",
      evidence: [
        { label: "Merchant", value: "Uber Lagos" },
        { label: "Sample amount", value: "₦8,200.00" },
        { label: "Action taken", value: "None — review only" },
      ],
      limitations:
        "No live fraud model or bank investigation was run for this sample.",
      nextAction:
        "If you do not recognise it, contact your bank through its verified support channel.",
    };
  if (type === "credit")
    return {
      ...base,
      type,
      title: "Understand affordability before borrowing",
      summary:
        "An affordability explanation is not a loan offer or a credit decision. A bank adviser must assess your current income, commitments, terms, and circumstances.",
      evidence: [
        { label: "Illustrative salary credit", value: "₦450,000.00" },
        { label: "Credit application submitted", value: "No" },
        { label: "AI approval or decline", value: "None" },
      ],
      limitations:
        "This sample cannot establish eligibility, a rate, or an approved borrowing amount.",
      nextAction:
        "Speak to your bank's lending adviser. No application is submitted from this card.",
    };
  if (type === "help")
    return {
      ...base,
      source: "SmartBank approved experience guidance · v1",
      type,
      title: "You are in control at every step",
      summary:
        "SmartBank prepares and explains. You review the exact details and authorise with an eligible enrolled credential. Only the bank execution service can confirm a payment.",
      evidence: [
        { label: "Before approval", value: "Nothing has been sent" },
        {
          label: "Hardware unavailable?",
          value: "Choose an eligible enrolled mobile signer",
        },
        {
          label: "Payment result unclear?",
          value: "Check the existing reference; do not resend",
        },
      ],
      limitations:
        "Never share a PIN, OTP, seed, or private key in a conversation. Live bank support is not connected to this preview.",
      nextAction:
        "For account-specific help, use your bank's verified support channel.",
    };
  return {
    ...base,
    type: "clarification",
    title: "What would you like to do?",
    summary:
      "I can prepare a transfer, explain the sample balances or spending, show upcoming sample bills, and explain safe next steps.",
    evidence: [],
    nextAction: "Try “Send ₦25,000 to Ada” or use the standard transfer form.",
  };
}
/** Shifts a decimal amount by 10^zeros exactly. Money never passes through floating point. */
function scaleDecimal(amount: string, zeros: number): string {
  const [whole, fraction = ""] = amount.split(".");
  return `${whole}${fraction.padEnd(zeros, "0")}`;
}

const AMOUNT_TOKEN =
  /(₦|\bNGN\s*|\bnaira\s+)?(\d[\d,]*(?:\.\d+)?)(\s*(?:k|m|thousand|million)\b)?(\s*(?:naira|NGN)\b)?/gi;

/**
 * The amount a message most plausibly states, as a plain decimal string, or ""
 * when it is unclear - an empty field makes the customer enter it, which is
 * safer than pre-filling a guess. A currency-marked figure (₦25,000, 5000
 * naira) wins over a bare one. A bare run of ten or more digits is treated as
 * an account or phone number, never as money: NUBAN account numbers are
 * exactly ten digits, and reading one as an amount pre-filled ₦123,456,789.
 * A figure with more than two decimal places is ambiguous and is skipped
 * rather than half-read.
 */
export function parseTransferAmount(text: string): string {
  let bare = "";
  for (const m of Array.from(text.matchAll(AMOUNT_TOKEN))) {
    const [, prefix, figure, multiplier, suffix] = m;
    const digits = figure.replace(/,/g, "").replace(/\.$/, "");
    const [whole, fraction = ""] = digits.split(".");
    if (!whole || fraction.length > 2) continue;
    const word = multiplier?.trim().toLowerCase();
    const zeros = word === "k" || word === "thousand" ? 3 : word === "m" || word === "million" ? 6 : 0;
    const marked = Boolean(prefix || suffix);
    if (!marked && !zeros && whole.length >= 10) continue;
    const scaled = zeros ? scaleDecimal(digits, zeros) : digits;
    const amount = scaled.replace(/^0+(?=\d)/, "");
    if (marked) return amount;
    if (!bare) bare = amount;
  }
  return bare;
}

/** Bounded task router. It proposes only; it has no verifier, executor or core API handle. */
export function routeIntent(message: string): IntentResult {
  const text = message.trim();
  // Search, including unsupported or mixed-action search, never falls through to transfer preparation.
  if (
    /\b(filter|find|debits|credits|transactions|cases)\b|\bshow\b[\s\S]*\b(payments|transfers)\b/i.test(
      text
    )
  ) {
    return {
      intent: "insight",
      advisoryOnly: true,
      message:
        "Use the read-only Activity filter to find a transaction. No transfer has been prepared and no action has been taken.",
      card: {
        type: "activity",
        title: "Find a transaction, without taking action",
        summary:
          "Open Activity, choose the sample statement or your own approval cases, and apply a query such as ‘Show debits over ₦10,000’. Search requests stay separate from payment preparation.",
        evidence: [],
        limitations:
          "Samples cover 5–9 December 2026. Case search covers only your latest 50 cases, not full bank history. Unsupported or mixed-action instructions require clarification.",
        nextAction:
          "Open Activity and enter your read-only filter. No query is automatically applied.",
        source: "SmartBank bounded read-only guidance · v1",
      },
    };
  }
  if (
    /\b(cancel|stop|don't|do not|never)\b/i.test(text) ||
    /[-−]\s*(?:₦|NGN)?\s*\d/.test(text) ||
    /[$€£]|\b(USD|EUR|GBP|dollar|dollars|euro|euros|pounds)\b/i.test(text)
  ) {
    return {
      intent: "insight",
      advisoryOnly: true,
      message:
        "No transfer has been prepared or cancelled. This preview supports immediate Naira transfers only. Open an existing approval case to cancel it, or use the standard form to state new details explicitly.",
      card: insight("help"),
    };
  }
  if (
    /\b(send|transfer|pay)\b/i.test(text) &&
    !/\b(bill|bills|electricity|airtime|subscription)\b/i.test(text)
  ) {
    const amount = parseTransferAmount(text);
    const recipient =
      text
        .match(
          /\bto\s+(.+?)(?=\s+for\b|\s+on\b|\s+tomorrow\b|\s+today\b|[.!?]|$)/i
        )?.[1]
        ?.trim() ?? "";
    // A stated figure and trailing courtesy words are not part of a name:
    // "to Ada ₦5,000" and "to Ada now please" both mean Ada.
    const beneficiaryQuery = recipient
      .replace(AMOUNT_TOKEN, " ")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/(?:\s+(?:now|please|thanks|thank you))+$/i, "")
      .trim();
    const narration =
      text
        .match(/\bfor\s+(.+?)(?=\s+on\b|\s+tomorrow\b|$)/i)?.[1]
        ?.trim()
        .slice(0, 120) ?? "";
    const candidates = beneficiaryQuery
      ? SANDBOX_BENEFICIARIES.filter(b =>
          b.name.toLowerCase().includes(beneficiaryQuery.toLowerCase())
        )
      : SANDBOX_BENEFICIARIES;
    const unsupportedTiming =
      /\b(tomorrow|friday|monday|tuesday|wednesday|thursday|saturday|sunday|schedule|next|later|daily|weekly|monthly|recurring|on|after|at)\b/i.test(
        text
      );
    return {
      intent: "transfer",
      advisoryOnly: true,
      message: unsupportedTiming
        ? "I have not scheduled anything. Scheduled transfers are not connected; use the form to explicitly choose an immediate transfer instead."
        : candidates.length > 1
          ? "Which beneficiary did you mean? Choose the exact person and check their bank and account ending."
          : candidates.length === 0
            ? "No saved beneficiary matches that name. Choose a known beneficiary; I will not guess an account."
            : "I can prepare that. Check the details before creating your review.",
      transfer: {
        amount,
        beneficiaryQuery,
        narration,
        candidates,
        unsupportedTiming,
      },
    };
  }
  const type = /\b(loan|credit|borrow|afford)\b/i.test(text)
    ? "credit"
    : /\b(fraud|suspicious|unusual|recognise|recognize|uber|charge)\b/i.test(
          text
        )
      ? "security"
      : /\b(bill|bills|due)\b/i.test(text)
        ? "bills"
        : /\b(spend|spending|expenses|lower|went|money go)\b/i.test(text)
          ? "spending"
          : /\b(balance|account|savings)\b/i.test(text)
            ? "balance"
            : /\b(help|support|token|hardware|software|signer|pin|otp)\b/i.test(
                  text
                )
              ? "help"
              : "clarification";
  return {
    intent: "insight",
    advisoryOnly: true,
    message:
      "Here is an explanation for your review. No action has been taken.",
    card: insight(type),
  };
}
