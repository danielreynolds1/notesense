import assert from "node:assert/strict";
import { session } from "./fixture.mjs";

export async function lookup(page, query) {
  const account = await session(page);
  assert.ok(account);
  return page.evaluate(
    async ({ query, account }) => {
      const res = await fetch("/api/v1/search", {
        method: "POST",
        cache: "no-store",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          "X-Owner": account.owner,
          "X-Context": account.context,
          "X-CSRF": account.csrf,
        },
        body: JSON.stringify({ query }),
      });
      if (!res.ok) throw new Error("Search failed " + res.status);
      return (await res.json()).rows.map((r) => [r.id, r.field]);
    },
    { query, account },
  );
}
