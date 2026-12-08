"use client";

import { useEffect, useState } from "react";
import type { Snapshot } from "./workspace";
import { Button } from "./ui/button";

type Card = Snapshot["cards"][number];
const activeStatuses = new Set(["In Progress", "Fixing", "Review", "Verify"]);

export function TeamWork({snapshot, preview, open}: {snapshot: Snapshot; preview: boolean; open: (card: Card) => void}) {
  const [scope, setScope] = useState("open");
  const [developer, setDeveloper] = useState("");
  const [search, setSearch] = useState("");
  const [people, setPeople] = useState<Record<string, string>>({});
  const [nameError, setNameError] = useState(false);
  const product = snapshot.product;
  useEffect(() => {
    if (preview) return;
    const controller = new AbortController();
    async function loadPeople() {
      const response = await fetch("/api/collaboration?product=" + encodeURIComponent(product.id), {signal: controller.signal, cache: "no-store"});
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (!controller.signal.aborted) setPeople(data.people);
    }
    loadPeople().catch(() => { if (!controller.signal.aborted) setNameError(true); });
    return () => controller.abort();
  }, [product.id, preview]);

  const rows = snapshot.cards.map(card => {
    const accountId = card.execution?.work?.assigneeId;
    const label = card.responsible?.trim();
    const owner = accountId ? people[accountId] || label || "Account " + accountId.slice(0, 8) : label || "Unassigned";
    const ownerKey = accountId ? "account/" + accountId : label ? "name/" + label.toLowerCase() : "unassigned";
    const link = card.roadmapAssignment;
    const release = product.releases.find(item => item.id === link?.releaseId);
    const roadmap = [release?.name, link?.phase, link?.milestone].filter(Boolean).join(" › ");
    return {card, owner, ownerKey, roadmap};
  });
  const developers = new Map(rows.map(row => [row.ownerKey, row.owner] as const));
  const query = search.trim().toLowerCase();
  const visible = rows.filter(({card, ownerKey, roadmap}) => {
    if (developer && developer !== ownerKey) return false;
    if (scope === "active" && !activeStatuses.has(card.status)) return false;
    if (scope === "open" && ["Done", "Closed"].includes(card.status)) return false;
    return [card.title, roadmap, ...card.tags].some(value => value.toLowerCase().includes(query));
  }).sort((a,b) => Number(activeStatuses.has(b.card.status)) - Number(activeStatuses.has(a.card.status)) || a.owner.localeCompare(b.owner) || a.card.title.localeCompare(b.card.title));

  return <section className="history">
    <h3>{product.name}</h3>
    <label>Developer<select value={developer} onChange={e => setDeveloper(e.target.value)}><option value="">Everyone</option>{Array.from(developers).sort((a,b) => a[1].localeCompare(b[1])).map(([key,name]) => <option key={key} value={key}>{name}</option>)}</select></label>
    <label>Work status<select value={scope} onChange={e => setScope(e.target.value)}><option value="open">Open work</option><option value="active">In progress or review</option><option value="all">All statuses</option></select></label>
    <label>Find functionality or roadmap item<input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Card title, topic tag, release, phase, or milestone"/></label>
    {nameError && <p role="status">Some account names could not be loaded.</p>}
    {!visible.length && <p>No cards match this view.</p>}
    {visible.map(({card,owner,roadmap}) => <article key={card.id}>
      <small>{owner} · {card.kind === "bug" ? "Bug fix" : "Development"} · {card.status}</small>
      <h4><Button variant="ghost" onClick={() => open(card)}>{card.title}</Button></h4>
      <p>{roadmap || "No roadmap link"}</p>
      {card.tags.length > 0 && <div className="tags">{card.tags.map(tag => <span key={tag}>{tag}</span>)}</div>}
    </article>)}
  </section>;
}
