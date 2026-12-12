"use client";

import { useEffect, useState } from "react";
import { Button } from "./ui/button";

type SeatSummary = { count: number; exceedsFour: boolean; observedAt: string };

export function InstallationSeats({ productId }: { productId: string }) {
  const [summary, setSummary] = useState<SeatSummary | null>(null);
  const [failed, setFailed] = useState(false);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      const response = await fetch("/api/installation-seats?product=" + encodeURIComponent(productId), {
        cache: "no-store", signal: controller.signal,
      });
      if (response.status === 401 || response.status === 404) return;
      if (!response.ok) throw new Error("Seat report unavailable");
      const result = await response.json();
      if (!controller.signal.aborted) setSummary(result);
    }
    load().catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => controller.abort();
  }, [productId, refresh]);

  if (!summary && !failed) return null;
  return <article>
    <strong>Community seats across this installation</strong>
    {summary ? <>
      <p role="status">{summary.count} of 4 seats used{summary.exceedsFour && " · Above the Community allowance"}</p>
      <p>Each active person counts once across all products, including owners. Agents and pending invitations are excluded.</p>
      <p>Report only · Checked {new Date(summary.observedAt).toLocaleString()}</p>
    </> : <p role="status">Seat usage is unavailable.</p>}
    <Button variant="outline" onClick={() => {
      setSummary(null);
      setFailed(false);
      setRefresh(value => value + 1);
    }}>Refresh seat usage</Button>
  </article>;
}
