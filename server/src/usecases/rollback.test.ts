import { expect, test } from "bun:test";
import { fail } from "../models/common/fail";
import type { Context } from "./context";
import { usecase } from "./runner";

for (const phase of ["write", "finish"] as const) {
  test(`${phase}: Fail aborts only its own transaction`, async () => {
    const events: string[] = [];
    const db = {
      async transaction(run: (tx: unknown) => Promise<unknown>) {
        try {
          const value = await run(db);
          events.push("commit");
          return value;
        } catch (error) {
          events.push("rollback");
          throw error;
        }
      },
    };
    const ctx = {
      db,
      rawRepos: {},
      now: new Date(),
      logger: console,
    } as unknown as Context;
    const failure = fail("NOT_FOUND", "missing");
    const result = await usecase({
      write: () => (phase === "write" ? failure : {}),
      finish: () => failure,
    }).run(ctx);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe(failure);
    expect(events).toEqual(
      phase === "write" ? ["rollback"] : ["commit", "rollback"],
    );
  });
}
