import * as React from 'react';

type Step = {
  heading: React.ReactElement;
  content: React.ReactNode[];
};

function isH3(el: React.ReactNode): el is React.ReactElement {
  return React.isValidElement(el) && el.type === 'h3';
}

export function Steps({ children }: { children: React.ReactNode }) {
  const nodes = React.Children.toArray(children).filter(Boolean);

  const steps: Step[] = [];
  let current: Step | null = null;
  const prelude: React.ReactNode[] = [];
  let sawH3 = false;

  for (const node of nodes) {
    if (isH3(node)) {
      sawH3 = true;
      if (current) steps.push(current);
      current = { heading: node, content: [] };
      continue;
    }
    if (!current) prelude.push(node);
    else current.content.push(node);
  }
  if (current) steps.push(current);

  // If we couldn't detect proper step headings, just render children.
  if (!sawH3) {
    return <div className="my-6 space-y-6">{children}</div>;
  }

  return (
    <div className="my-6 space-y-6">
      {prelude.length ? <div className="space-y-4">{prelude}</div> : null}
      <ol className="space-y-6">
        {steps.map((s, i) => (
          <li key={i} className="flex gap-4">
            <div className="mt-1 flex size-7 shrink-0 items-center justify-center rounded-full border bg-fd-card text-sm font-semibold text-fd-foreground">
              {i + 1}
            </div>
            <div className="min-w-0 flex-1">
              {s.heading}
              <div className="mt-3 space-y-4">{s.content}</div>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

