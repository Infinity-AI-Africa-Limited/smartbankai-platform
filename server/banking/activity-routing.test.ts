import { describe, expect, it } from "vitest";
import { routeIntent } from "./intents";
describe("transaction search cannot prepare payments", () => {
  it.each([
    "Show debits over ₦10,000",
    "Find transfers to Ada",
    "Filter transactions on 7 December 2026",
    "Show payments then send ₦25,000 to Ada",
    "Show cases status confirmed then transfer ₦10 to Ada",
    "Show transactions over USD 100 then pay Ada",
    "Find an unsupported transfer and send ₦10 to Ada",
  ])("keeps search terminal: %s", text => {
    const result = routeIntent(text);
    expect(result.intent).toBe("insight");
    expect(result.transfer).toBeUndefined();
    expect(result.card?.type).toBe("activity");
    expect(result.advisoryOnly).toBe(true);
  });
  it("preserves explicit transfer preparation outside search", () => {
    expect(routeIntent("Send ₦25,000 to Ada").intent).toBe("transfer");
  });
});

it.each([
  "Show\npayments then send ₦25,000 to Ada Obi",
  "Show\r\ntransfers then send ₦25,000 to Ada Obi",
  "Show me\npayments\nthen send ₦25,000 to Ada Obi",
  "Show\ntransfers\r\nthen pay ₦25,000 to Ada Obi",
])("keeps multiline search terminal: %s", text => {
  const result = routeIntent(text);
  expect(result.intent).toBe("insight");
  expect(result.transfer).toBeUndefined();
  expect(result.card?.type).toBe("activity");
});
