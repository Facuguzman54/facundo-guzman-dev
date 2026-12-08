import type { IncomingMessage, ServerResponse } from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { get as getBlob, put as putBlob } from '@vercel/blob';

interface ScoreEntry {
  name: string;
  score: number;
}

const MAX_NAME_LEN = 10;
const MAX_ENTRIES = 50;
const BLOB_PATH = 'scores.json';
const TMP_SCORES_PATH = path.join(os.tmpdir(), 'facu_enduro_scores.json');
const SEED_SCORES_PATH = path.resolve(process.cwd(), 'data', 'scores.json');

const DEFAULT_SCORES: ScoreEntry[] = [{ name: 'Facu', score: 1450 }];

function sanitizeEntry(raw: unknown): ScoreEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const rawName = typeof obj.name === 'string' ? obj.name.trim() : '';
  const cleanName = rawName.replace(/[^\p{L}\p{N}_\- .]/gu, '').slice(0, MAX_NAME_LEN).trim();
  const score = typeof obj.score === 'number' ? Math.floor(obj.score) : Number.NaN;
  if (!cleanName || !Number.isFinite(score) || score < 0 || score > 999999) return null;
  return { name: cleanName, score };
}

function normalizeList(raw: unknown): ScoreEntry[] {
  if (!Array.isArray(raw)) return [...DEFAULT_SCORES];
  return raw
    .map(sanitizeEntry)
    .filter((item): item is ScoreEntry => item !== null)
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_ENTRIES);
}

function hasVercelBlob(): boolean {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID);
}

async function readScoresFromBlob(): Promise<ScoreEntry[]> {
  try {
    const result = await getBlob(BLOB_PATH, { access: 'private', useCache: false });
    if (!result || result.statusCode !== 200 || !result.stream) {
      return [...DEFAULT_SCORES];
    }
    const parsed = await new Response(result.stream).json();
    return normalizeList(parsed);
  } catch (err) {
    // First read before scores.json exists in the store returns default seed
    console.warn('[api/scores] Blob read fallback:', err instanceof Error ? err.message : err);
    return [...DEFAULT_SCORES];
  }
}

async function writeScoresToBlob(scores: ScoreEntry[]): Promise<void> {
  await putBlob(BLOB_PATH, JSON.stringify(scores, null, 2), {
    access: 'private',
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: 'application/json'
  });
}

async function readScoresFromJsonBin(binId: string, apiKey: string): Promise<ScoreEntry[]> {
  const resp = await fetch(`https://api.jsonbin.io/v3/b/${binId}/latest`, {
    headers: {
      'X-Master-Key': apiKey,
      'X-Access-Key': apiKey
    }
  });
  if (!resp.ok) throw new Error(`JSONBin GET failed (${resp.status})`);
  const data = (await resp.json()) as { record?: unknown };
  const record = data.record;
  if (Array.isArray(record)) return normalizeList(record);
  if (record && typeof record === 'object' && Array.isArray((record as { scores?: unknown }).scores)) {
    return normalizeList((record as { scores: unknown[] }).scores);
  }
  return [...DEFAULT_SCORES];
}

async function writeScoresToJsonBin(binId: string, apiKey: string, scores: ScoreEntry[]): Promise<void> {
  const resp = await fetch(`https://api.jsonbin.io/v3/b/${binId}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      'X-Master-Key': apiKey,
      'X-Access-Key': apiKey
    },
    body: JSON.stringify(scores)
  });
  if (!resp.ok) throw new Error(`JSONBin PUT failed (${resp.status})`);
}

async function readScoresFallbackFile(): Promise<ScoreEntry[]> {
  for (const filePath of [TMP_SCORES_PATH, SEED_SCORES_PATH]) {
    try {
      const raw = await fs.readFile(filePath, 'utf-8');
      return normalizeList(JSON.parse(raw));
    } catch {
      // try next path
    }
  }
  return [...DEFAULT_SCORES];
}

async function writeScoresFallbackFile(scores: ScoreEntry[]): Promise<void> {
  await fs.writeFile(TMP_SCORES_PATH, JSON.stringify(scores, null, 2), 'utf-8');
}

async function loadScores(): Promise<ScoreEntry[]> {
  if (hasVercelBlob()) {
    return readScoresFromBlob();
  }
  const binId = process.env.JSONBIN_BIN_ID;
  const apiKey = process.env.JSONBIN_API_KEY;
  if (binId && apiKey) {
    return readScoresFromJsonBin(binId, apiKey);
  }
  return readScoresFallbackFile();
}

async function persistScores(scores: ScoreEntry[]): Promise<void> {
  if (hasVercelBlob()) {
    await writeScoresToBlob(scores);
    return;
  }
  const binId = process.env.JSONBIN_BIN_ID;
  const apiKey = process.env.JSONBIN_API_KEY;
  if (binId && apiKey) {
    await writeScoresToJsonBin(binId, apiKey, scores);
    return;
  }
  await writeScoresFallbackFile(scores);
}

async function parseJsonBody(req: IncomingMessage & { body?: unknown }): Promise<unknown> {
  if (req.body !== undefined) {
    return typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
  }
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 4096) reject(new Error('Body too large'));
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

export default async function handler(
  req: IncomingMessage & { body?: unknown },
  res: ServerResponse
): Promise<void> {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');

  try {
    if (req.method === 'GET') {
      const scores = await loadScores();
      res.statusCode = 200;
      res.end(JSON.stringify({ scores }));
      return;
    }

    if (req.method === 'POST') {
      const body = await parseJsonBody(req);
      const entry = sanitizeEntry(body);
      if (!entry) {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: 'Nombre (máx. 10) o puntaje inválido' }));
        return;
      }

      const current = await loadScores();
      current.push(entry);
      const sorted = current.sort((a, b) => b.score - a.score).slice(0, MAX_ENTRIES);
      await persistScores(sorted);

      res.statusCode = 201;
      res.end(JSON.stringify({ scores: sorted, saved: entry }));
      return;
    }

    res.statusCode = 405;
    res.end(JSON.stringify({ error: 'Method not allowed' }));
  } catch (err) {
    console.error('[api/scores] Error:', err);
    res.statusCode = 500;
    res.end(JSON.stringify({ error: 'Error al acceder al ranking' }));
  }
}
