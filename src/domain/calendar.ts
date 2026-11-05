/**
 * Spalten für überlappende Termine eines Tages: Termine ohne Überschneidung nutzen die volle Breite,
 * gleichzeitige Termine teilen sich die Breite (wie in üblichen Kalendern).
 */
export type LaneInput = { id: string; start: number; end: number };
export type LaneOutput = { id: string; lane: number; lanes: number };

export function layoutLanes(items: LaneInput[]): Map<string, LaneOutput> {
  const sorted = [...items].sort((a, b) => a.start - b.start || b.end - a.end);
  const out = new Map<string, LaneOutput>();
  let cluster: { id: string; lane: number }[] = [];
  let clusterEnd = -Infinity;
  let laneEnds: number[] = [];

  const flush = () => {
    const lanes = Math.max(1, laneEnds.length);
    for (const c of cluster) out.set(c.id, { id: c.id, lane: c.lane, lanes });
    cluster = [];
    laneEnds = [];
  };

  for (const it of sorted) {
    if (it.start >= clusterEnd) flush();
    let lane = laneEnds.findIndex((end) => end <= it.start);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(it.end);
    } else laneEnds[lane] = it.end;
    cluster.push({ id: it.id, lane });
    clusterEnd = Math.max(clusterEnd === -Infinity ? it.end : clusterEnd, it.end);
  }
  flush();
  return out;
}
