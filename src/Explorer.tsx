import { useState, type ReactNode } from "react";
export type Section = {
  key: string;
  title: string;
  subtitle: string;
  weight: number;
  meta: ReactNode;
};
export function Explorer({
  sections,
  detail,
}: {
  sections: Section[];
  detail: (key: string) => ReactNode;
}) {
  const [chosen, choose] = useState("");
  const [limit, more] = useState(40);
  const maximum=sections.reduce((n,s)=>Math.max(n,s.weight),1);
  const active = sections.find((s) => s.key === chosen) ?? sections[0];
  if (!active)
    return (
      <div className="blankState">
        No matches in this view. Try another scope or clear the search.
      </div>
    );
  return (
    <div className="explorer">
      <div className="rail">
        {sections.slice(0, limit).map((s) => (
          <button
            key={s.key}
            title={s.title}
            aria-pressed={s === active}
            onClick={() => choose(s.key)}
          >
            <b>{s.title}</b>
            <small>{s.subtitle}</small>
            <span>{s.meta}</span>
            <div
              style={{
                width: Math.max(2, (100 * s.weight) / maximum) + "%",
              }}
            />
          </button>
        ))}
        {sections.length > limit && (
          <button onClick={() => more(limit + 40)}>
            Show more · {sections.length - limit}
          </button>
        )}
      </div>
      <div className="items" key={active.key}>
        <h3>{active.title}</h3>
        {detail(active.key)}
      </div>
    </div>
  );
}
