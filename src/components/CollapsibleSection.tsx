"use client";

import { useId, useState, type ReactNode } from "react";

type Props = {
  title: string;
  /** One-line peek when collapsed. */
  summary?: string;
  defaultOpen?: boolean;
  badge?: ReactNode;
  children: ReactNode;
  className?: string;
  id?: string;
};

export function CollapsibleSection({
  title,
  summary,
  defaultOpen = false,
  badge,
  children,
  className,
  id,
}: Props) {
  const [open, setOpen] = useState(defaultOpen);
  const panelId = useId();

  return (
    <section
      id={id}
      className={`fold ${open ? "is-open" : ""} ${className ?? ""}`.trim()}
    >
      <button
        type="button"
        className="fold__toggle"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="fold__head">
          <span className="fold__title">{title}</span>
          {badge}
        </span>
        {!open && summary ? (
          <span className="fold__summary">{summary}</span>
        ) : null}
        <span className="fold__chevron" aria-hidden>
          {open ? "−" : "+"}
        </span>
      </button>
      {open ? (
        <div id={panelId} className="fold__body">
          {children}
        </div>
      ) : null}
    </section>
  );
}
