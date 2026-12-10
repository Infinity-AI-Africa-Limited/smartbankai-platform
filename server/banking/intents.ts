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
      source: "Fixed sample bills · as of 10 December 2026",
      title: "Sample bills due 12–14 December 2026",
      summary:
        "As of the sample date 10 December 2026, these two bills fall within the following seven days. These fixed dates are not a current bill-status check. SmartBank has not paid or scheduled either one.",
      evidence: SANDBOX_BILLS.map(b => ({
        label: `${b.name} · due ${b.due}`,
        value: formatMoney(b.amountMinor),
      })),
      nextAction:
        "Open Bills in Services for a prepare-only review. Live biller validation and bank authorisation are unavailable; nothing will be paid.",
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
  // These bounded explanations do not substitute an unrelated merchant or infer a missing ledger.
  if (
    /\b(fee|fees|charges?|charged)\b/i.test(text) &&
    !/\b(suspicious|fraud|unusual|recognise|recognize|uber|send|transfer)\b/i.test(
      text
    )
  ) {
    return {
      intent: "insight",
      advisoryOnly: true,
      message: "Which charge or fee do you mean? No action has been taken.",
      card: {
        ...base,
        type: "clarification",
        title: "A fee needs its own evidence",
        summary:
          "Choose the entry and period you mean. The six sample statement rows contain principal amounts only, with no fee breakdown; I cannot attribute an unexplained charge to a merchant or a bank fee.",
        evidence: [
          {
            label: "Synthetic transfer-review fee",
            value:
              "₦52.50 per proposed simulator transfer; not a live bank tariff",
          },
          {
            label: "Sample statement fee fields",
            value: "Unavailable — do not interpret missing fees as zero",
          },
        ],
        limitations:
          "No bank fee schedule, recurring-charge history, tax breakdown or live ledger is connected.",
        nextAction:
          "Inspect the selected entry in Activity or review your own transfer case. Prepare an internal support summary if the charge remains unclear.",
      },
    };
  }
  if (
    /\b(lower|dropped|decreased|balance change|balance changed|less money)\b/i.test(
      text
    ) &&
    !/\b(send|transfer|pay)\b/i.test(text)
  ) {
    const debits = SANDBOX_ACTIVITY.filter(
      row => row.direction === "debit"
    ).reduce((total, row) => total + BigInt(row.amountMinor), BigInt(0));
    const credits = SANDBOX_ACTIVITY.filter(
      row => row.direction === "credit"
    ).reduce((total, row) => total + BigInt(row.amountMinor), BigInt(0));
    return {
      intent: "insight",
      advisoryOnly: true,
      message:
        "A lower-balance comparison needs two dated account balances. No action has been taken.",
      card: {
        ...base,
        type: "balance",
        title: "We cannot establish why a balance changed",
        summary:
          "Choose an account and two comparison dates with your bank. This preview has fixed sample balances and unassigned illustrative entries, not opening/closing balances. Sample activity does not reconcile to either account, so it cannot establish that your balance fell.",
        evidence: [
          {
            label: "Illustrative debits · 5–9 December 2026",
            value: formatMoney(String(debits)),
          },
          {
            label: "Illustrative credits · 5–9 December 2026",
            value: formatMoney(String(credits)),
          },
          {
            label: "Prior account balance / comparison period",
            value: "Unavailable",
          },
        ],
        limitations:
          "These totals are not a balance movement or account reconciliation. No pending holds, fees or live bank ledger are available.",
        nextAction:
          "Inspect Activity as unassigned samples, or ask for an official account history through your bank’s verified channel. Internal support can record a prototype question only.",
      },
    };
  }
  if (
    /\b(sav(?:e|ing|ings)|goal|contribution)\b/i.test(text) &&
    /\b(plan|goal|save|saving|weekly|month|contribution)\b/i.test(text) &&
    !/\b(send|transfer|pay)\b/i.test(text)
  ) {
    return {
      intent: "insight",
      advisoryOnly: true,
      message: "Review a savings suggestion, without creating a mandate.",
      card: {
        ...base,
        type: "balance",
        title: "Plan toward a savings goal",
        summary:
          "Use the Savings calculator in Services to enter a target, what you have already saved and a future date. It divides the remaining target into weekly contributions with exact kobo rounding.",
        evidence: [
          {
            label: "Assumptions",
            value:
              "Customer-entered target and savings; zero interest and no fees",
          },
          { label: "Automatic deduction / product opened", value: "None" },
        ],
        limitations:
          "A session-only arithmetic suggestion is not personalised investment advice, a savings product or a bank instruction. No affordability or live balance is inferred.",
        nextAction:
          "Open Savings in Services, review the assumptions and adjust or reset the suggestion. No mandate or transfer is submitted.",
      },
    };
  }
  if (
    /\b(send|transfer|pay)\b/i.test(text) &&
    !/\b(bill|bills|electricity|airtime|subscription)\b/i.test(text)
  ) {
    const amountMatch = text.match(
      /(?:₦|NGN\s*|naira\s*)?([0-9][0-9,]*(?:\.[0-9]{1,2})?)(\s*[km])?\b/i
    );
    let amount = amountMatch?.[1]?.replace(/,/g, "") ?? "";
    if (amount && amountMatch?.[2]) {
      const suffix = amountMatch[2].trim().toLowerCase();
      const multiplier = suffix === "k" ? 1000 : 1000000;
      amount = String(Number(amount) * multiplier);
    }
    const recipient =
      text
        .match(
          /\bto\s+(.+?)(?=\s+for\b|\s+on\b|\s+tomorrow\b|\s+today\b|[.!?]|$)/i
        )?.[1]
        ?.trim() ?? "";
    const beneficiaryQuery = recipient.replace(/\s+(?:now|please)$/i, "");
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
