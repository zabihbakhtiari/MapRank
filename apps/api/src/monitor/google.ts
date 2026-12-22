import { createCipheriv, createDecipheriv, createHash, createSign, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DATA_DIR, WEB_ORIGIN } from '../config.ts';
import { JobError, dropSetting, putSetting, setting, type Row } from './core.ts';

// ── Secrets at rest ───────────────────────────────────────────────────────────
// The key lives beside the database, not in it, so a copy of the database alone gives nothing away.
const KEY_FILE = join(DATA_DIR, 'secret.key');
let cached: Buffer | null = null;
function key(): Buffer {
  if (cached) return cached;
  if (process.env.APP_SECRET) return (cached = createHash('sha256').update(process.env.APP_SECRET).digest());
  if (!existsSync(KEY_FILE)) writeFileSync(KEY_FILE, randomBytes(32).toString('base64'), { mode: 0o600, flag: 'wx' });
  return (cached = Buffer.from(readFileSync(KEY_FILE, 'utf8'), 'base64'));
}
export function seal(value: unknown): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key(), iv);
  const body = Buffer.concat([c.update(JSON.stringify(value), 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), body].map((b) => b.toString('base64')).join('.');
}
export function unseal<T>(text: string): T | null {
  try {
    const [iv, tag, body] = text.split('.').map((s) => Buffer.from(s, 'base64'));
    const d = createDecipheriv('aes-256-gcm', key(), iv);
    d.setAuthTag(tag);
    return JSON.parse(Buffer.concat([d.update(body), d.final()]).toString('utf8')) as T;
  } catch {
    return null;
  }
}

// ── Connection ────────────────────────────────────────────────────────────────
interface Link {
  kind: 'oauth' | 'service';
  clientId?: string;
  clientSecret?: string;
  refreshToken?: string;
  email?: string;
  privateKey?: string;
}
const SETTING = 'google.connection';
const PROBLEM = 'google.problem';
const SCOPES = ['https://www.googleapis.com/auth/webmasters.readonly', 'https://www.googleapis.com/auth/analytics.readonly'];
export const REDIRECT = `${WEB_ORIGIN}/api/google/callback`;
/** Sends every Google call to one address instead, for tests and for networks that need a gateway. */
const GATEWAY = process.env.GOOGLE_GATEWAY ?? '';
const at = (host: string, path: string) => (GATEWAY ? `${GATEWAY}/${host}${path}` : `https://${host}${path}`);

const link = (): Link | null => {
  const s = setting<string | null>(SETTING, null);
  return s ? unseal<Link>(s) : null;
};
let token: { value: string; until: number } | null = null;
const save = (l: Link) => {
  token = null;
  putSetting(SETTING, seal(l));
  dropSetting(PROBLEM);
};

export type GoogleState = { state: 'none' | 'client' | 'connected' | 'broken'; kind: Link['kind'] | null; account: string | null; problem: string | null; redirect: string };
export function googleState(): GoogleState {
  const l = link();
  const problem = setting<string | null>(PROBLEM, null);
  const ready = l && (l.kind === 'service' || l.refreshToken);
  return { state: !l ? 'none' : !ready ? 'client' : problem ? 'broken' : 'connected', kind: l?.kind ?? null, account: l?.kind === 'service' ? (l.email ?? null) : null, problem, redirect: REDIRECT };
}
export const googleReady = () => ['connected', 'broken'].includes(googleState().state);

export function saveClient(clientId: string, clientSecret: string) {
  if (!/^[\w.-]+\.apps\.googleusercontent\.com$/.test(clientId) || clientSecret.length < 8) throw new JobError('That does not look like a Google client ID and secret. The ID ends in .apps.googleusercontent.com.');
  save({ kind: 'oauth', clientId, clientSecret });
}
export function saveServiceAccount(text: string) {
  let j: Row;
  try {
    j = JSON.parse(text);
  } catch {
    throw new JobError('That is not a service account file. Paste the whole JSON file from Google Cloud.');
  }
  if (j.type !== 'service_account' || !j.client_email || !String(j.private_key).includes('PRIVATE KEY')) throw new JobError('That is not a service account file. Paste the whole JSON file from Google Cloud.');
  save({ kind: 'service', email: String(j.client_email), privateKey: String(j.private_key) });
}
export async function disconnect() {
  const l = link();
  // Google is told as well, so the permission does not stay behind
  if (l?.refreshToken) await fetch(at('oauth2.googleapis.com', '/revoke'), { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: l.refreshToken }), signal: AbortSignal.timeout(8000) }).catch(() => {});
  token = null;
  dropSetting(SETTING);
  dropSetting(PROBLEM);
}

const waiting = new Map<string, { user: string; verifier: string; until: number }>();
export function startSignIn(user: string): string {
  const l = link();
  if (l?.kind !== 'oauth') throw new JobError('Add the Google client ID and secret first.');
  for (const [k, v] of waiting) if (v.until < Date.now()) waiting.delete(k);
  const state = randomBytes(24).toString('base64url');
  const verifier = randomBytes(48).toString('base64url');
  waiting.set(state, { user, verifier, until: Date.now() + 10 * 60_000 });
  return `${at('accounts.google.com', '/o/oauth2/v2/auth')}?${new URLSearchParams({
    client_id: l.clientId!, redirect_uri: REDIRECT, response_type: 'code', scope: SCOPES.join(' '), access_type: 'offline', prompt: 'consent', state,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
  })}`;
}
export async function finishSignIn(user: string, state: string, code: string) {
  const w = waiting.get(state);
  waiting.delete(state);
  const l = link();
  if (!w || w.user !== user || w.until < Date.now() || l?.kind !== 'oauth') throw new JobError('The sign-in took too long or was started somewhere else. Try again.');
  const t = await exchange({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT, client_id: l.clientId!, client_secret: l.clientSecret!, code_verifier: w.verifier });
  if (!t.refresh_token) throw new JobError('Google did not give lasting access. Try again and allow both permissions.');
  save({ ...l, refreshToken: t.refresh_token });
}

async function exchange(form: Record<string, string>): Promise<Row> {
  let res: Response;
  try {
    res = await fetch(at('oauth2.googleapis.com', '/token'), { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(form), signal: AbortSignal.timeout(20_000) });
  } catch {
    throw new JobError('Google did not answer. Check the internet connection.', true);
  }
  const j = (await res.json().catch(() => ({}))) as Row;
  if (res.ok && j.access_token) return j;
  if (res.status >= 500 || res.status === 429) throw new JobError(`Google sign-in is having trouble (${res.status}).`, true);
  // the token itself is never put in a message or a log
  const why = j.error === 'invalid_grant' ? 'Google access has expired or was removed. Connect Google again.' : `Google refused the sign-in: ${String(j.error_description ?? j.error ?? res.status).slice(0, 160)}`;
  putSetting(PROBLEM, why);
  throw new JobError(why);
}

async function accessToken(): Promise<string> {
  if (token && token.until > Date.now()) return token.value;
  const l = link();
  if (!l || (l.kind === 'oauth' && !l.refreshToken)) throw new JobError('Google is not connected.');
  let t: Row;
  if (l.kind === 'oauth') t = await exchange({ grant_type: 'refresh_token', refresh_token: l.refreshToken!, client_id: l.clientId!, client_secret: l.clientSecret! });
  else {
    const now = Math.floor(Date.now() / 1000);
    const part = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const body = `${part({ alg: 'RS256', typ: 'JWT' })}.${part({ iss: l.email, scope: SCOPES.join(' '), aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 })}`;
    let signed: string;
    try {
      signed = createSign('RSA-SHA256').update(body).sign(l.privateKey!, 'base64url');
    } catch {
      throw new JobError('The private key in the service account file cannot be used. Download a new file from Google Cloud.');
    }
    t = await exchange({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${body}.${signed}` });
  }
  if (setting(PROBLEM, null)) dropSetting(PROBLEM);
  token = { value: t.access_token, until: Date.now() + (Number(t.expires_in ?? 3600) - 120) * 1000 };
  return token.value;
}

async function call(host: string, path: string, body?: unknown): Promise<Row> {
  const auth = await accessToken();
  let res: Response;
  try {
    res = await fetch(at(host, path), { method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${auth}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(90_000) });
  } catch {
    throw new JobError('Google did not answer. Check the internet connection.', true);
  }
  if (res.ok) return (await res.json()) as Row;
  const e = ((await res.json().catch(() => ({}))) as Row).error;
  const why = String(e?.message ?? res.statusText).slice(0, 220);
  if (res.status === 401) {
    token = null; // a fresh one is worth one more try
    throw new JobError(`Google did not accept the access: ${why}`, true);
  }
  // Search Console reports a used-up quota as 403
  if (res.status === 429 || res.status >= 500 || /quota|rate.?limit/i.test(why)) throw new JobError(`Google is limiting requests right now: ${why}`, true);
  if (res.status === 403) throw new JobError(`Google says this account has no access: ${why}`);
  throw new JobError(`Google answered ${res.status}: ${why}`);
}

// ── What can be read ──────────────────────────────────────────────────────────
export async function properties(): Promise<{ search: { id: string; label: string; ok: boolean }[]; analytics: { id: string; label: string }[]; problems: string[] }> {
  const problems: string[] = [];
  const attempt = async <T,>(what: string, fn: () => Promise<T[]>): Promise<T[]> => {
    try {
      return await fn();
    } catch (e) {
      problems.push(`${what}: ${(e as Error).message}`);
      return [];
    }
  };
  const [search, analytics] = await Promise.all([
    attempt('Search Console', async () => ((await call('www.googleapis.com', '/webmasters/v3/sites')).siteEntry ?? []).map((s: Row) => ({ id: String(s.siteUrl), label: String(s.siteUrl).replace(/^sc-domain:(.*)$/, '$1 (whole domain)'), ok: s.permissionLevel !== 'siteUnverifiedUser' }))),
    attempt('Analytics', async () => {
      const out: { id: string; label: string }[] = [];
      let page = '';
      do {
        const r = await call('analyticsadmin.googleapis.com', `/v1beta/accountSummaries?pageSize=200${page ? `&pageToken=${encodeURIComponent(page)}` : ''}`);
        for (const a of r.accountSummaries ?? []) for (const p of a.propertySummaries ?? []) out.push({ id: p.property, label: `${p.displayName} (${a.displayName})` });
        page = r.nextPageToken ?? '';
      } while (page && out.length < 2000);
      return out;
    }),
  ]);
  return { search: search as { id: string; label: string; ok: boolean }[], analytics, problems };
}

export interface SearchRow {
  keys: string[];
  clicks: number;
  impressions: number;
  position: number;
}
const PER_CALL = 25_000;
/** Finished days only: the newest two or three days still change, so Google leaves them out of "final". */
export async function searchAnalytics(property: string, from: string, to: string, dimensions: string[], max = 200_000): Promise<SearchRow[]> {
  const rows: SearchRow[] = [];
  for (let start = 0; start < max; start += PER_CALL) {
    const r = await call('www.googleapis.com', `/webmasters/v3/sites/${encodeURIComponent(property)}/searchAnalytics/query`, { startDate: from, endDate: to, dimensions, type: 'web', dataState: 'final', rowLimit: PER_CALL, startRow: start });
    const got = (r.rows ?? []) as SearchRow[];
    rows.push(...got);
    if (got.length < PER_CALL) break;
  }
  return rows;
}

export async function analyticsReport(property: string, from: string, to: string, dimensions: string[], metrics: string[]): Promise<{ keys: string[]; values: number[] }[]> {
  const rows: { keys: string[]; values: number[] }[] = [];
  for (let offset = 0; ; offset += 100_000) {
    const r = await call('analyticsdata.googleapis.com', `/v1beta/${property}:runReport`, {
      dateRanges: [{ startDate: from, endDate: to }],
      dimensions: dimensions.map((name) => ({ name })),
      metrics: metrics.map((name) => ({ name })),
      dimensionFilter: { filter: { fieldName: 'sessionDefaultChannelGroup', stringFilter: { matchType: 'EXACT', value: 'Organic Search' } } },
      limit: '100000',
      offset: String(offset),
    });
    for (const x of (r.rows ?? []) as Row[]) rows.push({ keys: (x.dimensionValues ?? []).map((v: Row) => String(v.value)), values: (x.metricValues ?? []).map((v: Row) => Number(v.value) || 0) });
    if (!r.rows?.length || rows.length >= Number(r.rowCount ?? 0)) return rows;
  }
}

// ── Core Web Vitals from real Chrome visitors ─────────────────────────────────
export const vitalsKey = () => Boolean(process.env.GOOGLE_API_KEY);
export async function fieldVitals(origin: string, form: 'PHONE' | 'DESKTOP'): Promise<{ date: string; lcp: number | null; inp: number | null; cls: number | null } | null> {
  let res: Response;
  try {
    res = await fetch(at('chromeuxreport.googleapis.com', `/v1/records:queryRecord?key=${encodeURIComponent(process.env.GOOGLE_API_KEY!)}`), {
      method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(20_000),
      body: JSON.stringify({ origin, formFactor: form, metrics: ['largest_contentful_paint', 'interaction_to_next_paint', 'cumulative_layout_shift'] }),
    });
  } catch {
    throw new JobError('The Chrome speed report did not answer.', true);
  }
  if (res.status === 404) return null; // not enough visitors for Google to publish numbers
  if (!res.ok) throw new JobError(`The Chrome speed report answered ${res.status}.`, res.status === 429 || res.status >= 500);
  const r = ((await res.json()) as Row).record;
  const p75 = (m: string) => {
    const v = Number(r?.metrics?.[m]?.percentiles?.p75);
    return Number.isFinite(v) ? v : null;
  };
  const d = r?.collectionPeriod?.lastDate;
  if (!d) return null;
  return { date: `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`, lcp: p75('largest_contentful_paint'), inp: p75('interaction_to_next_paint'), cls: p75('cumulative_layout_shift') };
}
