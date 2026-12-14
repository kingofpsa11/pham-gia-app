export const PLAYERS = [
  { id: 0, name: 'Hà', color: '#E8C547' },
  { id: 1, name: 'Hải', color: '#2EE59D' },
  { id: 2, name: 'Tùng', color: '#5B9DFF' },
  { id: 3, name: 'Đông', color: '#FF8A4C' },
  { id: 4, name: 'Đức', color: '#C084FC' },
  { id: 5, name: 'Trung', color: '#FB7185' },
] as const;

export type Pair = [number, number];

export type Match = {
  id: number;
  a: Pair;
  b: Pair;
  sit: number[];
};

function pairKey(x: number, y: number) {
  return x < y ? `${x}-${y}` : `${y}-${x}`;
}

function foursomes(): number[][] {
  const out: number[][] = [];
  for (let a = 0; a < 6; a++) {
    for (let b = a + 1; b < 6; b++) {
      for (let c = b + 1; c < 6; c++) {
        for (let d = c + 1; d < 6; d++) {
          out.push([a, b, c, d]);
        }
      }
    }
  }
  return out;
}

function splits(four: number[]): [Pair, Pair][] {
  const [a, b, c, d] = four;
  return [
    [
      [a, b],
      [c, d],
    ],
    [
      [a, c],
      [b, d],
    ],
    [
      [a, d],
      [b, c],
    ],
  ];
}

export function buildSchedule(): Match[] {
  const partnerCount = new Map<string, number>();
  return foursomes().map((four, i) => {
    let best = splits(four)[0];
    let bestScore = Infinity;
    for (const opt of splits(four)) {
      const p1 = pairKey(opt[0][0], opt[0][1]);
      const p2 = pairKey(opt[1][0], opt[1][1]);
      const score = (partnerCount.get(p1) || 0) + (partnerCount.get(p2) || 0);
      if (score < bestScore) {
        bestScore = score;
        best = opt;
      }
    }
    const p1 = pairKey(best[0][0], best[0][1]);
    const p2 = pairKey(best[1][0], best[1][1]);
    partnerCount.set(p1, (partnerCount.get(p1) || 0) + 1);
    partnerCount.set(p2, (partnerCount.get(p2) || 0) + 1);
    const sit = [0, 1, 2, 3, 4, 5].filter((id) => !four.includes(id));
    return { id: i + 1, a: best[0], b: best[1], sit };
  });
}

export const SCHEDULE = buildSchedule();

export function playerName(id: number) {
  return PLAYERS[id].name;
}

export function pairLabel(pair: Pair) {
  return `${playerName(pair[0])} / ${playerName(pair[1])}`;
}
