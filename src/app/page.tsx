import { DeskGate } from "@/components/DeskGate";
import { DeskSessionBar } from "@/components/DeskSessionBar";
import { HeroChartBackground } from "@/components/HeroChartBackground";
import { TradingDesk } from "@/components/TradingDesk";
import { fetchUsdJpyOhlcv } from "@/lib/data/fetch-ohlcv";
import { requireDeskAccess } from "@/lib/server/auth";
import { isDeskPasswordConfigured } from "@/lib/server/desk-session";
import { headers } from "next/headers";
import {
  DESK_OHLCV_INTERVAL,
  DESK_OHLCV_RANGE,
  HERO_OHLCV_INTERVAL,
  HERO_OHLCV_RANGE,
} from "@/lib/realtime/config";

/** Always fresh HTML after publish — avoid CDN shells that lag sticky PnL UI. */
export const dynamic = "force-dynamic";

export default async function Home() {
  // Nothing from the desk or the price feed is rendered before this passes.
  const auth = await requireDeskAccess(
    new Request("http://localhost/", { headers: new Headers(await headers()) }),
  );
  if (!auth.ok) {
    return (
      <main className="desk-login">
        <DeskGate passwordConfigured={isDeskPasswordConfigured()} />
      </main>
    );
  }

  const [deskInitial, heroInitial] = await Promise.all([
    fetchUsdJpyOhlcv(DESK_OHLCV_RANGE, DESK_OHLCV_INTERVAL),
    fetchUsdJpyOhlcv(HERO_OHLCV_RANGE, HERO_OHLCV_INTERVAL),
  ]);

  return (
    <main className="page">
      <section className="hero" aria-label="マネーゲーム">
        {/* Live chart plane — larger/brighter, moves under the mask */}
        <HeroChartBackground bars={heroInitial.bars} />
        <div className="hero__atmosphere" aria-hidden />
        {/*
          Transparent mask + MONEY-GAME titles + right-side copy.
          Voids let the animated chart read around/behind the mask.
        */}
        <div className="hero__cover" aria-hidden>
          <img
            className="hero__cover-mask"
            src="/hero-cover/money-game-mask.png"
            alt=""
            width={1200}
            height={1600}
            decoding="async"
            fetchPriority="high"
          />
        </div>
        <div className="hero__veil" aria-hidden />
        <div className="hero__grain" aria-hidden />
        <div className="hero__content">
          <h1 className="sr-only">
            マネーゲーム — このゲームには必勝法がある。チャートの流れを、静かに読む。
          </h1>
          <div className="hero__cta">
            <a className="btn btn--primary" href="#desk">
              デスクを開く
            </a>
            <a className="btn btn--ghost" href="#push-enable">
              スマホ通知
            </a>
          </div>
        </div>
      </section>

      <section id="desk" className="workspace">
        <DeskSessionBar canLogout={auth.via === "desk_password"} />
        <TradingDesk initial={deskInitial} />
      </section>

      <footer className="footer">
        <p>
          マネーゲーム — 学習・検証用のシグナル／仮損益。本口座の接続準備は可能ですが、自動発注はオフのままです。価格は
          Yahoo 準リアルタイム、足は Yahoo、分析用の足は Twelve Data（キー時）／Yahoo。
        </p>
      </footer>
    </main>
  );
}
