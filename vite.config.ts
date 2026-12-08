import { defineConfig, type Plugin } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import fs from 'node:fs/promises';
import path from 'node:path';

interface ScoreEntry {
  name: string;
  score: number;
}

const MAX_NAME_LEN = 10;
const MAX_ENTRIES = 50;
const SCORES_PATH = path.resolve(process.cwd(), 'data', 'scores.json');

function sanitizeEntry(raw: unknown): ScoreEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const rawName = typeof obj.name === 'string' ? obj.name.trim() : '';
  const cleanName = rawName.replace(/[^\p{L}\p{N}_\- .]/gu, '').slice(0, MAX_NAME_LEN).trim();
  const score = typeof obj.score === 'number' ? Math.floor(obj.score) : Number.NaN;
  if (!cleanName || !Number.isFinite(score) || score < 0 || score > 999999) return null;
  return { name: cleanName, score };
}

async function readLocalScores(): Promise<ScoreEntry[]> {
  try {
    const raw = await fs.readFile(SCORES_PATH, 'utf-8');
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(sanitizeEntry)
      .filter((e): e is ScoreEntry => e !== null)
      .sort((a, b) => b.score - a.score)
      .slice(0, MAX_ENTRIES);
  } catch {
    return [];
  }
}

async function writeLocalScores(entries: ScoreEntry[]): Promise<void> {
  await fs.mkdir(path.dirname(SCORES_PATH), { recursive: true });
  await fs.writeFile(SCORES_PATH, JSON.stringify(entries, null, 2) + '\n', 'utf-8');
}

function localScoresApiPlugin(): Plugin {
  return {
    name: 'local-scores-json-api',
    configureServer(server) {
      server.middlewares.use('/api/scores', async (req, res) => {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');

        if (req.method === 'GET') {
          const scores = await readLocalScores();
          res.statusCode = 200;
          res.end(JSON.stringify({ scores }));
          return;
        }

        if (req.method === 'POST') {
          let body = '';
          req.on('data', (chunk) => {
            body += chunk;
            if (body.length > 4096) req.destroy();
          });
          req.on('end', async () => {
            try {
              const entry = sanitizeEntry(JSON.parse(body));
              if (!entry) {
                res.statusCode = 400;
                res.end(JSON.stringify({ error: 'Nombre (máx. 10) o puntaje inválido' }));
                return;
              }
              const current = await readLocalScores();
              current.push(entry);
              const sorted = current.sort((a, b) => b.score - a.score).slice(0, MAX_ENTRIES);
              await writeLocalScores(sorted);
              res.statusCode = 201;
              res.end(JSON.stringify({ scores: sorted, saved: entry }));
            } catch {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: 'JSON inválido' }));
            }
          });
          return;
        }

        res.statusCode = 405;
        res.end(JSON.stringify({ error: 'Method not allowed' }));
      });
    }
  };
}

export default defineConfig({
  plugins: [tailwindcss(), localScoresApiPlugin()],
  build: {
    target: 'es2020',
    rollupOptions: {
      output: {
        manualChunks: {
          three: ['three']
        }
      }
    }
  }
});
