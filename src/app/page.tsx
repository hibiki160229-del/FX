import { HeroChartBackground } from "@/components/HeroChartBackground";
import { TradingDesk } from "@/components/TradingDesk";
import { fetchUsdJpyOhlcv } from "@/lib/data/fetch-ohlcv";
import {
  DESK_OHLCV_INTERVAL,
  DESK_OHLCV_RANGE,
  HERO_OHLCV_INTERVAL,
  HERO_OHLCV_RANGE,
} from "@/lib/realtime/config";

export default async function Home() {
  const [deskInitial, heroInitial] = await Promise.all([
    fetchUsdJpyOhlcv(DESK_OHLCV_RANGE, DESK_OHLCV_INTERVAL),
    fetchUsdJpyOhlcv(HERO_OHLCV_RANGE, HERO_OHLCV_INTERVAL),
  ]);

  return (
    <main className="page">
      <section className="hero" aria-label="円脈">
        <HeroChartBackground bars={heroInitial.bars} />
        <div className="hero__atmosphere" aria-hidden />
        <div className="hero__veil" aria-hidden />
        <div className="hero__grain" aria-hidden />
        <div className="hero__content">
          <p className="hero__brand">
            <span className="hero__brand-ja">円脈</span>
            <span className="hero__brand-en">ENMYAKU</span>
          </p>
          <h1 className="hero__headline">
            ドル円の流れを、静かに読む。
          </h1>
          <p className="hero__lead">
            準リアルタイムのチャートと、通過したテクニカルだけが残るデスク。
          </p>
          <div className="hero__cta">
            <a className="btn btn--primary" href="#desk">
              デスクを開く
            </a>
            <a className="btn btn--ghost" href="#entry-alerts">
              エントリーを見る
            </a>
          </div>
        </div>
      </section>

      <section id="desk" className="workspace">
        <TradingDesk initial={deskInitial} />
      </section>

      <footer className="footer">
        <p>
          円脈 ENMYAKU — 学習・検証用のペーパー取引。リアルマネー・ブローカー自動発注は対象外。価格は
          Yahoo 準リアルタイム、足は Twelve Data（キー時）／Yahoo。
        </p>
      </footer>
    </main>
  );
}
