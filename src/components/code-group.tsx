'use client';

import * as React from 'react';

export type CodeGroupItemProps = {
  title: string;
  children: React.ReactNode;
};

export function CodeGroupItem({ children }: CodeGroupItemProps) {
  return <>{children}</>;
}

export function CodeGroup({ children }: { children: React.ReactNode }) {
  const items = React.Children.toArray(children).filter(Boolean) as React.ReactElement<CodeGroupItemProps>[];

  const titles = items.map((child) => child.props.title);
  const [active, setActive] = React.useState(0);

  const activeItem = items[active];

  return (
    <div className="my-6 overflow-hidden rounded-xl border bg-fd-card">
      <div className="flex flex-wrap items-center gap-1 border-b bg-fd-background/60 px-2 py-2 text-sm">
        {titles.map((title, i) => {
          const isActive = i === active;
          return (
            <button
              key={title}
              type="button"
              onClick={() => setActive(i)}
              className={[
                'rounded-lg px-3 py-1.5 font-medium transition',
                isActive
                  ? 'bg-fd-background text-fd-foreground ring-1 ring-black/10 dark:ring-white/10'
                  : 'text-fd-muted-foreground hover:bg-fd-background/80 hover:text-fd-foreground',
              ].join(' ')}
              aria-pressed={isActive}
            >
              {title}
            </button>
          );
        })}
      </div>
      <div className="px-4 py-3 [&_pre]:my-0 [&_pre]:rounded-lg">{activeItem ?? null}</div>
    </div>
  );
}

