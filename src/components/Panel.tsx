import type { ReactNode } from "react";

export function Panel({
  title,
  right,
  children,
  className = "",
  bodyClassName = "",
}: {
  title: string;
  right?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section className={`border border-line bg-panel ${className}`}>
      <header className="flex h-9 items-center justify-between border-b border-line px-3">
        <h2 className="text-[11px] font-semibold tracking-[0.14em] text-mut uppercase">{title}</h2>
        {right}
      </header>
      <div className={bodyClassName}>{children}</div>
    </section>
  );
}
