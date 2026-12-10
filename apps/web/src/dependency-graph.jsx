import React, { useEffect, useState } from "react";
import { useWorkspaceLanguage } from "./workspace-language";
import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";

function reachable(start, adjacency) {
  const seen = new Set([start]);
  const queue = [{ id: start, distance: 0 }];
  for (const { id, distance } of queue) {
    for (const next of adjacency.get(id) ?? []) {
      if (seen.has(next)) continue;
      seen.add(next);
      queue.push({ id: next, distance: distance + 1 });
    }
  }
  return queue.slice(1);
}

export function DependencyGraph({ request }) {
  const { errorText } = useWorkspaceLanguage();
  const [graph, setGraph] = useState(null);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    request("studio/dependency-graph").then(result => { if (active) setGraph(result); })
      .catch(err => { if (active) setError(err.message); });
    return () => { active = false; };
  }, [request]);

  const term = search.trim().toLowerCase();
  const nodes = new Map(graph?.nodes.map(node => [node.id, node]));
  const matches = [...nodes.values()].filter(node => [node.name, node.type, node.context].some(value => value?.toLowerCase().includes(term)));
  const focus = nodes.get(selected);
  const upstream = new Map();
  const downstream = new Map();
  for (const { from, to } of graph?.edges ?? []) {
    upstream.set(to, [...(upstream.get(to) ?? []), from]);
    downstream.set(from, [...(downstream.get(from) ?? []), to]);
  }
  function lane(title, adjacency) {
    const results = reachable(selected, adjacency);
    return <section className="panel" aria-label={title}>
      <h3 className="text-headline-medium">{title}</h3>
      {results.length ? <ul className="flex flex-col gap-2">
        {results.map(({ id, distance }) => {
          const node = nodes.get(id);
          return <li key={id} className="row-between">
            <div><p>{node.name}</p><p className="text-caption-1-regular text-text-secondary">
              {[node.type, node.context, node.status, distance === 1 ? "Direct" : `${distance} steps away`].filter(Boolean).join(" · ")}
            </p></div>
            <Button variant="secondary" size="small" onClick={() => select(id)} aria-label={`Explore ${node.name}, ${node.type}`}>Explore</Button>
          </li>;
        })}
      </ul> : <p>No tracked connections in this direction.</p>}
    </section>;
  }

  function select(id) {
    setSelected(id);
    requestAnimationFrame(() => document.getElementById("dependency-focus")?.focus());
  }

  return <div className="flex flex-col gap-4">
    <section className="panel">
      <Input label="Find a graph node" value={search} onChange={setSearch} placeholder="Search questions, models, tables or dashboards" />
      {error && <p role="alert" className="notice">{errorText(error)}</p>}
      {!graph && !error && <p role="status">Loading dependencies…</p>}
      {graph && <div className="flex flex-wrap gap-2" role="group" aria-label="Matching graph nodes">
        {matches.slice(0, 16).map(node => <Button key={node.id} variant="secondary" size="small"
          aria-pressed={node.id === selected} onClick={() => select(node.id)}>
          {node.name} · {node.type}{node.context ? ` · ${node.context}` : ""}
        </Button>)}
        {!matches.length && <p>No matching nodes.</p>}
        {matches.length > 16 && <p>Showing 16 of {matches.length}. Refine your search to find another node.</p>}
      </div>}
    </section>
    {focus && <>
      <h2 id="dependency-focus" tabIndex={-1} className="text-headline-medium">{focus.name} · {focus.type}</h2>
      {focus.status && <p className="notice">{focus.status}</p>}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {lane("Upstream dependencies", upstream)}
        {lane("Downstream impact", downstream)}
      </div>
    </>}
  </div>;
}
