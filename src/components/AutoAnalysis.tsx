"use client";

import {
  ANALYSIS_INTERVAL_MS,
  ANALYSIS_KEEPALIVE_MS,
  ANALYSIS_STATUS_POLL_MS,
  augmentRankedWithDeskLive,
  defaultCandidateSelection,
  displayRankedCandidates,
  hydrateCandidateSelection,
  isCandidateChecked,
  isLiveCandidate,
  isRuleSet,
  loadLastAnalysis,
  loadSelectedCandidateIds,
  mergePreferLocalStickies,
  promoteCandidates,
  promoteSuggested,
  saveLastAnalysis,
  saveSelectedCandidateIds,
  saveSignalRuleSet,
  selectAllAdopted,
  topDisplayedWinners,
  unionSelectionWithAdopted,
  type AnalysisLoopSnapshot,
  type AnalysisRunResult,
  type RankedCandidate,
} from "@/lib/analysis";
import type { SignalRuleSet } from "@/lib/signals";
import { useCallback, useEffect, useRef, useState } from "react";

type Props = {
  ruleSet: SignalRuleSet;
  onRuleSetChange: (next: SignalRuleSet) => void;
  /** Parent finished loading localStorage stickies (avoid DEFAULT PUT wipe). */
  rulesReady?: boolean;
};

type StatusPayload = {
  ok: boolean;
  loop: AnalysisLoopSnapshot & {
    intervalMs: number;
    schedulerStarted: boolean;
  };
  result: AnalysisRunResult | null;
};

function setsEqual(a: Set<string>, b: Set<string>) {
  if (a.size !== b.size) return false;
  for (const id of a) {
    if (!b.has(id)) return false;
  }
  return true;
}

function pct(n: number) {
  return `${(n * 100).toFixed(1)}%`;
}

function sourceLabel(s: RankedCandidate["source"]) {
  switch (s) {
    case "web":
      return "Web";
    case "search":
      return "探索";
    case "youtube":
      return "YouTube";
    default:
      return "シード";
  }
}

function formatTs(ms: number | null) {
  if (ms == null) return "—";
  try {
    return new Intl.DateTimeFormat("ja-JP", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toLocaleString("ja-JP");
  }
}

function stateLabel(state: AnalysisLoopSnapshot["state"]) {
  switch (state) {
    case "running":
      return "分析実行中";
    case "ok":
      return "稼働中（最新成功）";
    case "error":
      return "稼働中（直近エラー）";
    default:
      return "待機中";
  }
}

function ruleSetsEqual(a: SignalRuleSet, b: SignalRuleSet) {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function AutoAnalysis({
  ruleSet,
  onRuleSetChange,
  rulesReady = true,
}: Props) {
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AnalysisRunResult | null>(null);
  const [loop, setLoop] = useState<StatusPayload["loop"] | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [flash, setFlash] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const appliedAsOf = useRef<number | null>(null);
  /** Only re-seed checkboxes when the analysis result identity changes. */
  const selectedAsOf = useRef<number | null>(null);
  const ruleSetRef = useRef(ruleSet);
  const onRuleSetChangeRef = useRef(onRuleSetChange);
  /** Skip status auto-apply until desk stickies have been PUT once. */
  const deskSyncedRef = useRef(false);
  /** Hold server rule overwrite for the analysis asOf we just adopted against. */
  const holdServerRulesAsOf = useRef<number | null>(null);
  /** FX-137 one-shot: adopt visible top-12 once after deploy. */
  const adoptTopOnceRef = useRef(false);

  useEffect(() => {
    ruleSetRef.current = ruleSet;
  }, [ruleSet]);

  useEffect(() => {
    onRuleSetChangeRef.current = onRuleSetChange;
  }, [onRuleSetChange]);

  const showFlash = useCallback((msg: string) => {
    setFlash(msg);
    window.setTimeout(() => setFlash(null), 2400);
  }, []);

  const syncRulesToServer = useCallback(async (next: SignalRuleSet) => {
    try {
      const res = await fetch("/api/analysis/rules", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ruleSet: next }),
      });
      if (!res.ok) return false;
      deskSyncedRef.current = true;
      return true;
    } catch {
      // local stickies still apply on this device; server catch-up next poll
      return false;
    }
  }, []);

  const applyServerRules = useCallback(
    (snapshot: AnalysisLoopSnapshot, analysis: AnalysisRunResult | null) => {
      if (analysis) {
        setResult(analysis);
        saveLastAnalysis(analysis);
      }

      let liveRules = ruleSetRef.current;
      // Do not apply server pack until this desk has PUTed stickies once —
      // otherwise a cold DEFAULT in-memory store can wipe local adopt.
      if (
        deskSyncedRef.current &&
        snapshot.autoPromoted &&
        snapshot.asOf != null &&
        snapshot.asOf !== appliedAsOf.current
      ) {
        // Same analysis generation as a just-finished user adopt: keep local
        // stickies (status may still carry a pre-PUT activeRuleSet).
        if (
          holdServerRulesAsOf.current != null &&
          snapshot.asOf === holdServerRulesAsOf.current
        ) {
          appliedAsOf.current = snapshot.asOf;
        } else {
          holdServerRulesAsOf.current = null;
          // Hard reload race: status can still carry a thinner pack than the
          // desk localStorage stickies we just PUT — never drop those.
          liveRules = mergePreferLocalStickies(
            ruleSetRef.current,
            snapshot.activeRuleSet,
          );
          if (!ruleSetsEqual(liveRules, ruleSetRef.current)) {
            saveSignalRuleSet(liveRules);
            onRuleSetChangeRef.current(liveRules);
            showFlash(
              `常時分析がルールを更新 — ${snapshot.promotedCount} 件有効`,
            );
          }
          appliedAsOf.current = snapshot.asOf;
        }
      }

      // New asOf → full hydrate (stickies + visible 通過 + persisted).
      // Same asOf → only union stickies so user unchecks are not re-added.
      const ranked = analysis?.ranked ?? null;
      if (ranked) {
        const asOfChanged =
          analysis != null && analysis.asOf !== selectedAsOf.current;
        if (asOfChanged) selectedAsOf.current = analysis!.asOf;
        setSelected((prev) => {
          const next = asOfChanged
            ? hydrateCandidateSelection(ranked, liveRules, prev)
            : unionSelectionWithAdopted(
                prev,
                selectAllAdopted(ranked, liveRules),
              );
          if (next === prev || setsEqual(next, prev)) return prev;
          saveSelectedCandidateIds(next);
          return next;
        });
      }
    },
    [showFlash],
  );

  const refreshStatus = useCallback(async () => {
    try {
      const res = await fetch("/api/analysis/status", { cache: "no-store" });
      if (!res.ok) return;
      const json = (await res.json()) as StatusPayload;
      setLoop(json.loop);
      applyServerRules(json.loop, json.result);
      if (json.loop.lastError && json.loop.state === "error") {
        setError(json.loop.lastError);
      } else {
        setError(null);
      }
    } catch {
      // keep local cache
    }
  }, [applyServerRules]);

  const keepaliveTick = useCallback(async () => {
    try {
      const res = await fetch("/api/analysis/tick", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (res.status === 403) return;
      if (!res.ok) return;
      const json = (await res.json()) as {
        ran: boolean;
        loop: AnalysisLoopSnapshot;
      };
      setLoop((prev) =>
        prev
          ? {
              ...prev,
              ...json.loop,
              intervalMs: prev.intervalMs,
              schedulerStarted: prev.schedulerStarted,
            }
          : null,
      );
      if (json.ran) {
        await refreshStatus();
      }
    } catch {
      // ignore keepalive failures
    }
  }, [refreshStatus]);

  useEffect(() => {
    if (!rulesReady) return;

    const last = loadLastAnalysis();
    const persisted = loadSelectedCandidateIds();
    if (last) {
      setResult(last);
      selectedAsOf.current = last.asOf;
      // Hard reload: restore checked ids, then union every sticky.
      const next = hydrateCandidateSelection(
        last.ranked,
        ruleSetRef.current,
        persisted,
      );
      setSelected(next);
      saveSelectedCandidateIds(next);
    } else if (persisted.size > 0) {
      setSelected(persisted);
    }
    // Push local stickies first so status/auto-promote cannot clobber them
    // with a stale server pack from before this session. Wait until
    // rulesReady so we never PUT DEFAULT_RULE_SET before localStorage loads.
    void syncRulesToServer(ruleSetRef.current)
      .then(() => refreshStatus())
      .then(() => keepaliveTick());

    const statusId = window.setInterval(() => {
      void refreshStatus();
    }, ANALYSIS_STATUS_POLL_MS);
    const tickId = window.setInterval(() => {
      void keepaliveTick();
    }, ANALYSIS_KEEPALIVE_MS);
    const clockId = window.setInterval(() => setNow(Date.now()), 10_000);
    return () => {
      window.clearInterval(statusId);
      window.clearInterval(tickId);
      window.clearInterval(clockId);
    };
    // Arm once after localStorage hydrate; callbacks stay stable via refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rulesReady]);

  // Desk stickies change (hydrate / adopt): union into selection, never wipe.
  useEffect(() => {
    if (!rulesReady || !result) return;
    const adopted = selectAllAdopted(result.ranked, ruleSet);
    if (adopted.size === 0) return;
    setSelected((prev) => {
      const next = unionSelectionWithAdopted(prev, adopted);
      if (next === prev) return prev;
      saveSelectedCandidateIds(next);
      return next;
    });
  }, [rulesReady, ruleSet, result]);

  const runManual = async () => {
    setRunning(true);
    setError(null);
    try {
      const res = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          range: "3mo",
          interval: "1h",
          includeWeb: true,
          autoPromote: true,
        }),
      });
      if (!res.ok) {
        if (res.status === 403) {
          throw new Error("管理トークンが必要です（公開モード保護中）");
        }
        const j = (await res.json().catch(() => null)) as {
          error?: string;
          loop?: AnalysisLoopSnapshot;
        } | null;
        if (j?.loop) {
          setLoop((prev) =>
            prev
              ? {
                  ...prev,
                  ...j.loop!,
                  intervalMs: prev.intervalMs,
                  schedulerStarted: prev.schedulerStarted,
                }
              : null,
          );
        }
        throw new Error(j?.error ?? `分析に失敗しました (${res.status})`);
      }
      const json = (await res.json()) as AnalysisRunResult & {
        loop?: AnalysisLoopSnapshot;
        throttled?: boolean;
      };
      setResult(json);
      saveLastAnalysis(json);
      if (json.loop) {
        applyServerRules(json.loop, json);
        setLoop((prev) =>
          prev
            ? {
                ...prev,
                ...json.loop!,
                intervalMs: prev.intervalMs,
                schedulerStarted: prev.schedulerStarted,
              }
            : null,
        );
      } else {
        const next = promoteSuggested(json.suggestedRuleSet);
        onRuleSetChange(next);
        selectedAsOf.current = json.asOf;
        setSelected((prev) => {
          const seeded = defaultCandidateSelection(json.ranked, next);
          const merged = hydrateCandidateSelection(json.ranked, next, prev);
          for (const id of seeded) merged.add(id);
          saveSelectedCandidateIds(merged);
          return merged;
        });
      }
      showFlash(
        json.throttled
          ? "直近の分析結果を表示中（再実行クールダウン）"
          : `再分析完了 — ${json.ranked.filter((r) => r.passed).length} 件通過・自動採用`,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "分析エラー");
    } finally {
      setRunning(false);
      void refreshStatus();
    }
  };

  const toggle = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      saveSelectedCandidateIds(next);
      return next;
    });
  };

  const applyAdoptedWinners = useCallback(
    (
      winners: RankedCandidate[],
      opts?: { flashOk?: string; preferServer?: boolean },
    ) => {
      if (!result || winners.length === 0) return;
      const next = promoteCandidates(
        ruleSetRef.current,
        winners,
        result.ranked,
      );
      saveSignalRuleSet(next);
      onRuleSetChange(next);
      holdServerRulesAsOf.current = result.asOf;
      setSelected((prev) => {
        const live = hydrateCandidateSelection(result.ranked, next, prev);
        for (const w of winners) live.add(w.id);
        saveSelectedCandidateIds(live);
        return live;
      });

      const unique = new Set(winners.map((w) => w.ruleId)).size;
      const flashOk =
        opts?.flashOk ??
        `表示中 ${winners.length} 件を採用（ルール ${unique} 種・同種は最良パラメータ）`;

      if (opts?.preferServer) {
        void fetch("/api/analysis/adopt-top", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ limit: 12 }),
        })
          .then(async (res) => {
            if (!res.ok) throw new Error("adopt_top_failed");
            const json = (await res.json()) as {
              activeRuleSet?: SignalRuleSet;
              winnerCount?: number;
              uniqueRuleIds?: string[];
            };
            if (json.activeRuleSet && isRuleSet(json.activeRuleSet)) {
              saveSignalRuleSet(json.activeRuleSet);
              onRuleSetChange(json.activeRuleSet);
            }
            showFlash(
              `表示中 ${json.winnerCount ?? winners.length} 件をサーバー採用（ルール ${json.uniqueRuleIds?.length ?? unique} 種）`,
            );
            void refreshStatus();
          })
          .catch(() => {
            void syncRulesToServer(next).then((ok) => {
              showFlash(
                ok
                  ? flashOk
                  : `${winners.length} 件を端末に反映（サーバー保存に失敗 — 再試行されます）`,
              );
            });
          });
        return;
      }

      void syncRulesToServer(next).then((ok) => {
        showFlash(
          ok
            ? flashOk
            : `${winners.length} 件を端末に反映（サーバー保存に失敗 — 再試行されます）`,
        );
      });
    },
    [onRuleSetChange, refreshStatus, result, showFlash, syncRulesToServer],
  );

  const promoteSelected = () => {
    if (!result) return;
    // Include live sticky rows (incl. desk-live placeholders after reload).
    const pool = augmentRankedWithDeskLive(result.ranked, ruleSetRef.current);
    const winners = pool.filter(
      (r) => selected.has(r.id) || isLiveCandidate(r, ruleSetRef.current),
    );
    if (winners.length === 0) {
      showFlash("採用する候補を選んでください");
      return;
    }
    applyAdoptedWinners(winners, {
      flashOk: `${winners.length} 件のルールをシグナルに反映しました`,
    });
  };

  const promoteAllDisplayed = useCallback(() => {
    if (!result) return;
    const winners = topDisplayedWinners(result.ranked, ruleSetRef.current, 12);
    if (winners.length === 0) {
      showFlash("採用できる表示中候補がありません");
      return;
    }
    applyAdoptedWinners(winners, { preferServer: true });
  }, [applyAdoptedWinners, result, showFlash]);

  // FX-137: once after deploy, durable-adopt visible top-12 (「一旦全部使用」).
  useEffect(() => {
    if (!rulesReady || !result || adoptTopOnceRef.current) return;
    try {
      if (window.localStorage.getItem("enmyaku.adoptTop12.fx137") === "1") {
        adoptTopOnceRef.current = true;
        return;
      }
    } catch {
      // ignore quota / private mode
    }
    const winners = topDisplayedWinners(result.ranked, ruleSetRef.current, 12);
    if (winners.length === 0) return;
    adoptTopOnceRef.current = true;
    applyAdoptedWinners(winners, { preferServer: true });
    try {
      window.localStorage.setItem("enmyaku.adoptTop12.fx137", "1");
    } catch {
      // ignore
    }
  }, [rulesReady, result, applyAdoptedWinners]);

  const promotePack = () => {
    if (!result) return;
    const next = promoteSuggested(result.suggestedRuleSet);
    onRuleSetChange(next);
    holdServerRulesAsOf.current = result.asOf;
    const live = hydrateCandidateSelection(result.ranked, next, selected);
    saveSelectedCandidateIds(live);
    setSelected(live);
    void syncRulesToServer(next).then((ok) => {
      showFlash(
        ok
          ? "各ルール最良パラメータを一括採用しました"
          : "一括採用を端末に反映（サーバー保存に失敗 — 再試行されます）",
      );
    });
  };

  const top = result
    ? displayRankedCandidates(result.ranked, ruleSet, 12)
    : [];
  const activeSummary = ruleSet.rules
    .filter((r) => r.enabled)
    .map((r) => r.labelJa)
    .join(" · ");

  const intervalMs = loop?.intervalMs ?? ANALYSIS_INTERVAL_MS;
  const intervalMin = Math.max(1, Math.round(intervalMs / 60_000));
  const isBusy = running || loop?.state === "running";
  const nextLabel =
    loop?.nextRunAt != null
      ? loop.nextRunAt <= now
        ? "まもなく"
        : formatTs(loop.nextRunAt)
      : "—";

  return (
    <div className="auto">
      <div className="auto__loop" aria-live="polite">
        <div className="auto__loop-head">
          <span
            className={`auto__pulse ${isBusy ? "is-busy" : "is-on"}`}
            aria-hidden
          />
          <div>
            <strong className="auto__loop-title">常時分析</strong>
            <p className="auto__loop-state">
              {loop ? stateLabel(loop.state) : "接続中…"}
              {loop?.schedulerStarted ? " · サーバー周期あり" : ""}
            </p>
          </div>
        </div>
        <dl className="auto__loop-meta">
          <div>
            <dt>最終実行</dt>
            <dd>{formatTs(loop?.lastRunAt ?? result?.asOf ?? null)}</dd>
          </div>
          <div>
            <dt>次回予定</dt>
            <dd>{nextLabel}</dd>
          </div>
          <div>
            <dt>周期</dt>
            <dd>{intervalMin} 分</dd>
          </div>
          <div>
            <dt>自動採用</dt>
            <dd>
              {loop?.autoPromoted
                ? `${loop.promotedCount} 件反映済`
                : "待機"}
            </dd>
          </div>
        </dl>
      </div>

      <div className="auto__intro">
        <p>
          サーバーが約 {intervalMin}{" "}
          分ごとに USD/JPY の時間足履歴でバックテスト→スコアリング→通過ルール自動採用を回します（チャートの1分足ポーリングとは別周期）。常時稼働のため、ワンショットの「自動分析」ボタンはありません。
        </p>
        <button
          type="button"
          className="btn btn--ghost btn--sm auto__manual"
          onClick={runManual}
          disabled={isBusy}
          title="デバッグ用。通常は不要です"
        >
          {isBusy ? "分析中…" : "手動で再評価"}
        </button>
      </div>

      {flash && <p className="auto__flash">{flash}</p>}
      {error && <p className="auto__error">{error}</p>}

      <div className="auto__active">
        <span className="auto__label">現在のシグナルルール</span>
        <strong>{activeSummary || "（有効ルールなし）"}</strong>
      </div>

      {result && (
        <>
          <div className="auto__meta">
            <span>
              {result.barCount} 本 · {result.interval} ·{" "}
              {result.source === "twelve_data"
                ? "Twelve Data"
                : result.source === "oanda"
                  ? "OANDA デモ"
                  : result.source === "yahoo"
                    ? "市場データ"
                    : "サンプル"}
            </span>
            <span>
              下限: 取引≥{result.floors.minTrades} / DD≤
              {(result.floors.maxDrawdown * 100).toFixed(0)}% / 勝率≥
              {(result.floors.minWinRate * 100).toFixed(0)}% / リターン&gt;
              {(result.floors.minReturn * 100).toFixed(0)}%
            </span>
            <span>{result.extraction.noteJa}</span>
          </div>

          <div className="auto__actions">
            <button
              type="button"
              className="btn btn--primary"
              onClick={promoteAllDisplayed}
            >
              表示中をすべて採用
            </button>
            <button
              type="button"
              className="btn btn--ghost"
              onClick={promotePack}
            >
              推奨パックを再適用
            </button>
            <button
              type="button"
              className="btn btn--ghost"
              onClick={promoteSelected}
            >
              選択した候補を採用
            </button>
          </div>

          <ol className="auto__rank">
            {top.map((r, idx) => {
              const live = isLiveCandidate(r, ruleSet);
              return (
              <li
                key={r.id}
                className={`auto__row ${r.passed ? "is-pass" : "is-fail"}${live ? " is-live" : ""}`}
              >
                <label className="auto__check">
                  <input
                    type="checkbox"
                    checked={isCandidateChecked(r, ruleSet, selected)}
                    onChange={() => toggle(r.id)}
                    aria-label={
                      live
                        ? `${r.labelJa}（採用中・再採用候補）`
                        : `${r.labelJa}を採用候補に`
                    }
                  />
                  <span className="auto__rank-num">{idx + 1}</span>
                </label>
                <div className="auto__body">
                  <div className="auto__title-row">
                    <strong>{r.labelJa}</strong>
                    <span className="auto__badge">{sourceLabel(r.source)}</span>
                    {live ? (
                      <span className="auto__badge auto__badge--live">
                        採用中
                      </span>
                    ) : null}
                    {r.passed ? (
                      <span className="auto__badge auto__badge--ok">通過</span>
                    ) : (
                      <span className="auto__badge auto__badge--ng">未達</span>
                    )}
                  </div>
                  <p className="auto__note">{r.note ?? r.id}</p>
                  <dl className="auto__metrics">
                    <div>
                      <dt>スコア</dt>
                      <dd>{r.score.toFixed(3)}</dd>
                    </div>
                    <div>
                      <dt>リターン</dt>
                      <dd
                        className={
                          r.metrics.totalReturn >= 0 ? "is-up" : "is-down"
                        }
                      >
                        {pct(r.metrics.totalReturn)}
                      </dd>
                    </div>
                    <div>
                      <dt>最大DD</dt>
                      <dd>{pct(r.metrics.maxDrawdown)}</dd>
                    </div>
                    <div>
                      <dt>勝率</dt>
                      <dd>{pct(r.metrics.winRate)}</dd>
                    </div>
                    <div>
                      <dt>取引数</dt>
                      <dd>{r.metrics.tradeCount}</dd>
                    </div>
                  </dl>
                  {!r.passed && r.failReasons.length > 0 && (
                    <p className="auto__fail">{r.failReasons.join(" / ")}</p>
                  )}
                </div>
              </li>
              );
            })}
          </ol>
        </>
      )}

      {!result && !isBusy && (
        <p className="auto__empty">
          常時分析の初回実行を待っています。完了すると順位と自動採用ルールが表示されます。
        </p>
      )}
    </div>
  );
}
