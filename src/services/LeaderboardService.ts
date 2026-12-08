export interface ScoreEntry {
  name: string;
  score: number;
}

const STORAGE_KEY = 'facu_enduro_scores_v1';
const API_ENDPOINT = '/api/scores';
const MAX_NAME_LEN = 10;
const MAX_DISPLAY = 20;

const FALLBACK_SCORES: ScoreEntry[] = [
  { name: 'Facu', score: 1450 },
  { name: 'Santi', score: 1180 },
  { name: 'Cami', score: 1020 },
  { name: 'Nico', score: 890 }
];

function sanitizeName(raw: string): string {
  const clean = raw.trim().replace(/[^\p{L}\p{N}_\- .]/gu, '').slice(0, MAX_NAME_LEN).trim();
  return clean || 'Invitado';
}

function sortAndLimit(list: ScoreEntry[]): ScoreEntry[] {
  return [...list]
    .filter((e) => e && typeof e.name === 'string' && Number.isFinite(e.score))
    .map((e) => ({ name: e.name.slice(0, MAX_NAME_LEN), score: Math.max(0, Math.floor(e.score)) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_DISPLAY);
}

export class LeaderboardService {
  private readLocal(): ScoreEntry[] {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return [...FALLBACK_SCORES];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? sortAndLimit(parsed) : [...FALLBACK_SCORES];
    } catch {
      return [...FALLBACK_SCORES];
    }
  }

  private writeLocal(list: ScoreEntry[]): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(sortAndLimit(list)));
    } catch {
      // Ignore storage quota errors
    }
  }

  async fetchScores(): Promise<ScoreEntry[]> {
    try {
      const resp = await fetch(API_ENDPOINT, {
        headers: { Accept: 'application/json' }
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = (await resp.json()) as { scores?: ScoreEntry[] };
      if (Array.isArray(data.scores)) {
        const sorted = sortAndLimit(data.scores);
        this.writeLocal(sorted);
        return sorted;
      }
      throw new Error('Invalid payload');
    } catch {
      return this.readLocal();
    }
  }

  async submitScore(rawName: string, score: number): Promise<{ scores: ScoreEntry[]; synced: boolean }> {
    const entry: ScoreEntry = {
      name: sanitizeName(rawName),
      score: Math.max(0, Math.floor(score))
    };

    try {
      const resp = await fetch(API_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(entry)
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = (await resp.json()) as { scores?: ScoreEntry[] };
      const sorted = sortAndLimit(Array.isArray(data.scores) ? data.scores : [...this.readLocal(), entry]);
      this.writeLocal(sorted);
      return { scores: sorted, synced: true };
    } catch {
      const local = sortAndLimit([...this.readLocal(), entry]);
      this.writeLocal(local);
      return { scores: local, synced: false };
    }
  }
}
