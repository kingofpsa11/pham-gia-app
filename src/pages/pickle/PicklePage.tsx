import { useEffect, useMemo, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import {
  PLAYERS,
  SCHEDULE,
  pairLabel,
  playerName,
  type Match,
  type Pair,
} from '../../lib/pickleSchedule';

type Tab = 'lich' | 'bang';
type Score = { a: number; b: number };

const SAMPLE_SCORES: Record<number, Score> = {
  1: { a: 11, b: 7 },
  2: { a: 9, b: 11 },
  3: { a: 11, b: 5 },
  4: { a: 11, b: 8 },
};

const STORAGE_KEY = 'pickle-doi-scores';

function loadScores(): Record<number, Score> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<number, Score>;
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch {
    /* ignore */
  }
  return SAMPLE_SCORES;
}

function firstUnplayed(scores: Record<number, Score>) {
  return SCHEDULE.find((m) => !scores[m.id])?.id ?? SCHEDULE[0].id;
}

function PlayerChip({ id }: { id: number }) {
  const p = PLAYERS[id];
  return (
    <span
      className="inline-flex rounded-full px-2 py-0.5 text-xs font-bold text-slate-950"
      style={{ background: p.color }}
    >
      {p.name}
    </span>
  );
}

function PairChips({ pair }: { pair: Pair }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <PlayerChip id={pair[0]} />
      <PlayerChip id={pair[1]} />
    </span>
  );
}

function MatchPicker({
  match,
  scores,
  onChange,
}: {
  match: Match;
  scores: Record<number, Score>;
  onChange: (id: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const current = scores[match.id];

  function pick(id: number) {
    onChange(id);
    setOpen(false);
  }

  return (
    <div className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-2.5 rounded-2xl bg-black/45 px-3 py-2.5 text-left ring-1 ring-lime-300/30 backdrop-blur-md"
      >
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-lime-300 text-sm font-black text-slate-950">
          {match.id}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-1">
            <PairChips pair={match.a} />
            <span className="text-[10px] font-bold uppercase tracking-wide text-lime-300">vs</span>
            <PairChips pair={match.b} />
          </span>
          <span className="mt-0.5 block text-[11px] text-white/60">
            Ngồi {match.sit.map(playerName).join(' · ')}
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-1.5">
          {current ? (
            <span className="rounded-full bg-lime-300 px-2 py-0.5 text-xs font-black tabular-nums text-slate-950">
              {current.a}–{current.b}
            </span>
          ) : (
            <span className="text-[11px] text-white/45">Chưa</span>
          )}
          <ChevronDown
            size={18}
            className={`text-lime-300 transition ${open ? 'rotate-180' : ''}`}
          />
        </span>
      </button>

      {open ? (
        <>
          <button
            type="button"
            className="fixed inset-0 z-20 cursor-default bg-black/30"
            aria-label="Đóng danh sách trận"
            onClick={() => setOpen(false)}
          />
          <div className="absolute inset-x-0 top-[calc(100%+6px)] z-30 max-h-[46vh] overflow-y-auto rounded-2xl bg-[#0c2f22]/95 p-1.5 shadow-xl ring-1 ring-lime-300/25 backdrop-blur-md">
            {SCHEDULE.map((m) => {
              const s = scores[m.id];
              const active = m.id === match.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => pick(m.id)}
                  className={`mb-1 flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left last:mb-0 ${
                    active ? 'bg-lime-300/20 ring-1 ring-lime-300/50' : 'hover:bg-white/5'
                  }`}
                >
                  <span
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-xs font-black ${
                      active ? 'bg-lime-300 text-slate-950' : 'bg-white/10 text-lime-300'
                    }`}
                  >
                    {m.id}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-1">
                      <PairChips pair={m.a} />
                      <span className="text-[10px] font-bold text-lime-300">vs</span>
                      <PairChips pair={m.b} />
                    </span>
                    <span className="mt-0.5 block text-[10px] text-white/50">
                      Ngồi {m.sit.map(playerName).join(' · ')}
                    </span>
                  </span>
                  {s ? (
                    <span className="shrink-0 rounded-full bg-lime-300 px-2 py-0.5 text-[11px] font-black tabular-nums text-slate-950">
                      {s.a}–{s.b}
                    </span>
                  ) : (
                    <span className="shrink-0 text-[10px] text-white/35">Chưa</span>
                  )}
                </button>
              );
            })}
          </div>
        </>
      ) : null}
    </div>
  );
}

function ScoreField({
  pair,
  points,
  leading,
  onChange,
}: {
  pair: Pair;
  points: number;
  leading: boolean;
  onChange: (value: number) => void;
}) {
  const [draft, setDraft] = useState(String(points));

  useEffect(() => {
    setDraft(String(points));
  }, [points]);

  return (
    <div className="flex min-w-0 flex-1 flex-col items-center gap-2">
      <div className="flex flex-wrap justify-center gap-1">
        <PlayerChip id={pair[0]} />
        <PlayerChip id={pair[1]} />
      </div>
      <input
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        autoComplete="off"
        enterKeyHint="done"
        value={draft}
        onFocus={(e) => e.target.select()}
        onChange={(e) => {
          const raw = e.target.value.replace(/\D/g, '').slice(0, 2);
          setDraft(raw);
          if (raw !== '') onChange(Number(raw));
        }}
        onBlur={() => {
          if (draft === '') {
            setDraft('0');
            onChange(0);
          }
        }}
        className={`h-14 w-16 rounded-2xl text-center text-2xl font-black tabular-nums outline-none transition ${
          leading
            ? 'bg-lime-300 text-slate-950 ring-2 ring-white'
            : 'bg-white/95 text-slate-900 ring-1 ring-white/40'
        }`}
        aria-label={`Tỷ số ${pairLabel(pair)}`}
      />
    </div>
  );
}

export default function PicklePage() {
  const [tab, setTab] = useState<Tab>('lich');
  const [scores, setScores] = useState<Record<number, Score>>(loadScores);
  const [matchId, setMatchId] = useState(() => firstUnplayed(loadScores()));

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(scores));
  }, [scores]);

  const match = SCHEDULE.find((m) => m.id === matchId) ?? SCHEDULE[0];
  const live = scores[match.id] || { a: 0, b: 0 };
  const playedCount = SCHEDULE.filter((m) => scores[m.id]).length;

  const standings = useMemo(() => {
    const rows = PLAYERS.map((p) => ({
      id: p.id,
      name: p.name,
      color: p.color,
      w: 0,
      l: 0,
      pf: 0,
      pa: 0,
    }));
    for (const m of SCHEDULE) {
      const s = scores[m.id];
      if (!s) continue;
      const aWin = s.a > s.b;
      for (const id of m.a) {
        rows[id].pf += s.a;
        rows[id].pa += s.b;
        if (aWin) rows[id].w += 1;
        else rows[id].l += 1;
      }
      for (const id of m.b) {
        rows[id].pf += s.b;
        rows[id].pa += s.a;
        if (!aWin) rows[id].w += 1;
        else rows[id].l += 1;
      }
    }
    return rows.sort((x, y) => y.w - x.w || y.pf - y.pa - (x.pf - x.pa));
  }, [scores]);

  function setSide(side: 'a' | 'b', value: number) {
    const nextVal = Math.max(0, Math.min(99, Math.round(value)));
    setScores((prev) => ({
      ...prev,
      [match.id]: {
        ...(prev[match.id] || { a: 0, b: 0 }),
        [side]: nextVal,
      },
    }));
  }

  return (
    <div className="relative h-dvh overflow-hidden text-white">
      <div className="pointer-events-none fixed inset-0 z-0">
        <img
          src="/pickle/bg-court.png"
          alt=""
          className="h-full w-full object-cover object-[center_30%]"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-black/25 via-black/40 to-[#04150e]/80" />
      </div>

      <div className="relative z-[1] mx-auto flex h-dvh max-w-md flex-col px-3 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-[max(0.5rem,env(safe-area-inset-top))]">
        <header className="flex shrink-0 items-center justify-between gap-2 py-2">
          <div className="min-w-0">
            <h1 className="truncate text-lg font-black tracking-tight">Pickleball</h1>
            <p className="text-[11px] text-white/75">{playedCount}/15 trận đã ghi</p>
          </div>
          <div className="flex shrink-0 rounded-xl bg-black/40 p-1 ring-1 ring-white/15">
            <button
              type="button"
              onClick={() => setTab('lich')}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                tab === 'lich' ? 'bg-lime-300 text-slate-950' : 'text-white/70'
              }`}
            >
              Tỷ số
            </button>
            <button
              type="button"
              onClick={() => setTab('bang')}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                tab === 'bang' ? 'bg-lime-300 text-slate-950' : 'text-white/70'
              }`}
            >
              Bảng
            </button>
          </div>
        </header>

        {tab === 'lich' ? (
          <div className="flex min-h-0 flex-1 flex-col gap-2">
            <MatchPicker match={match} scores={scores} onChange={setMatchId} />

            <div className="shrink-0 rounded-3xl bg-black/40 px-4 py-4 ring-1 ring-lime-300/25 backdrop-blur-md">
              <div className="mb-3 flex items-center justify-center gap-1">
                <span className="h-px w-8 bg-lime-300/50" />
                <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-lime-300">
                  Tỷ số
                </p>
                <span className="h-px w-8 bg-lime-300/50" />
              </div>
              <div className="flex items-end justify-center gap-2">
                <ScoreField
                  pair={match.a}
                  points={live.a}
                  leading={live.a > live.b}
                  onChange={(v) => setSide('a', v)}
                />
                <div className="mb-1.5 flex flex-col items-center">
                  <img
                    src="/pickle/ball.png"
                    alt=""
                    className="h-8 w-8 rounded-full object-cover ring-2 ring-lime-300/80"
                  />
                </div>
                <ScoreField
                  pair={match.b}
                  points={live.b}
                  leading={live.b > live.a}
                  onChange={(v) => setSide('b', v)}
                />
              </div>
            </div>
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col gap-1.5">
            {standings.map((row, i) => (
              <div
                key={row.id}
                className="flex min-h-0 flex-1 items-center gap-2 rounded-xl bg-black/40 px-2.5 ring-1 ring-white/15 backdrop-blur-md"
              >
                <span className="w-5 text-center text-sm font-black text-lime-300">{i + 1}</span>
                <span
                  className="flex h-8 w-8 items-center justify-center rounded-full text-xs font-black text-slate-950"
                  style={{ background: row.color }}
                >
                  {row.name.slice(0, 1)}
                </span>
                <p className="flex-1 font-bold">{row.name}</p>
                <p className="text-sm font-black">
                  {row.w}W <span className="font-medium text-white/40">{row.l}L</span>
                </p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
