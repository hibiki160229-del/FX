/**
 * Durable activeRuleSet round-trip (PGlite locally).
 * Run: npx tsx scripts/verify-durable-rules.ts
 */
import {
  loadDurableActiveRuleSet,
  saveDurableActiveRuleSet,
} from "../src/lib/analysis/durable-rules";
import { DEFAULT_RULE_SET } from "../src/lib/signals/definitions";

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(msg);
}

async function main() {
  const set = structuredClone(DEFAULT_RULE_SET);
  const ma = set.rules.find((r) => r.id === "ma_cross")!;
  ma.enabled = true;
  ma.params = { fast: 10, slow: 30 };

  await saveDurableActiveRuleSet(set);
  const loaded = await loadDurableActiveRuleSet();
  assert(loaded != null, "loaded rule set");
  const live = loaded!.rules.find((r) => r.id === "ma_cross")!;
  assert(live.enabled, "ma still enabled after durable reload");
  assert(
    (live.params as { fast: number }).fast === 10,
    "ma params survived durable reload",
  );
  console.log("verify-durable-rules: ok");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
