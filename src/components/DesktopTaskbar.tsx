const LINKS = [
  { href: "#top", label: "トップ" },
  { href: "#desk", label: "デスク" },
  { href: "#notices", label: "お知らせ" },
  { href: "#signal-pnl", label: "シグナル損益" },
  { href: "#fixed-pnl", label: "固定損益" },
  { href: "#push-enable", label: "通知" },
] as const;

/** Fixed bottom nav for desktop PC — hidden on narrow / mobile layouts. */
export function DesktopTaskbar() {
  return (
    <nav className="taskbar" aria-label="マネーゲーム タスクバー">
      <a className="taskbar__brand" href="#top">
        マネーゲーム
      </a>
      <ul className="taskbar__links">
        {LINKS.map((link) => (
          <li key={link.href}>
            <a className="taskbar__link" href={link.href}>
              {link.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
