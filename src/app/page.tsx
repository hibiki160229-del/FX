import { TradingDesk } from "@/components/TradingDesk";
import { fetchUsdJpyOhlcv } from "@/lib/data/fetch-ohlcv";
import {
  DESK_OHLCV_INTERVAL,
  DESK_OHLCV_RANGE,
} from "@/lib/realtime/config";

export default async function Home() {
  const deskInitial = await fetchUsdJpyOhlcv(
    DESK_OHLCV_RANGE,
    DESK_OHLCV_INTERVAL,
  );

  return (
    <main className="page">
      <section className="hero" aria-label="マネーゲーム">
        {/* Full-bleed MONEY GAME cover: mask over chart, brand-first titles */}
        <div className="hero__cover" aria-hidden>
          <picture>
            <source
              media="(min-width: 900px)"
              srcSet="/hero-cover/money-game-cover-wide.jpg"
            />
            <img
              className="hero__cover-img"
              src="/hero-cover/money-game-cover.jpg"
              alt=""
              width={1200}
              height={1600}
              decoding="async"
              fetchPriority="high"
            />
          </picture>
        </div>
        <div className="hero__atmosphere" aria-hidden />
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
        <TradingDesk initial={deskInitial} />
      </section>

      <footer className="footer">
        <p>
          マネーゲーム — 学習・検証用のペーパー取引。リアルマネー・ブローカー自動発注は対象外。価格は
          Yahoo 準リアルタイム、足は Twelve Data（キー時）／Yahoo。
        </p>
      </footer>
    </main>
  );
}
