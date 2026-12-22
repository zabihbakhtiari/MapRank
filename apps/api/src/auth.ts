import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { WEB_ORIGIN } from './config.ts';
import { runAs } from './context.ts';
import { db, tx } from './db.ts';
import { mail } from './mail.ts';

export type Role = 'owner' | 'admin' | 'editor' | 'viewer';
const RANK: Record<Role, number> = { viewer: 0, editor: 1, admin: 2, owner: 3 };
const ROLES = Object.keys(RANK) as Role[];

export interface User {
  id: string;
  email: string;
  name: string;
  role: Role;
  photo: string | null;
  active: boolean;
  notify: boolean;
  createdAt: number;
  lastSeenAt: number | null;
  pending: boolean;
}

declare module 'fastify' {
  interface FastifyRequest {
    user: User | null;
    sessionHash: string;
  }
  interface FastifyContextConfig {
    /** Lowest role that may call the route, or "public". Defaults: reads need viewer, writes need editor. */
    access?: Role | 'public';
  }
}

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const COOKIE = 'maprank_session';
const RESET_TTL = HOUR;
const INVITE_TTL = 7 * DAY;

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const newToken = () => randomBytes(32).toString('base64url');

// ── Passwords ─────────────────────────────────────────────────────────────────
const SCRYPT = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const derive = (password: string, salt: Buffer) =>
  new Promise<Buffer>((ok, fail) => scrypt(password.normalize('NFKC'), salt, 32, SCRYPT, (e, key) => (e ? fail(e) : ok(key))));

async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString('base64')}$${(await derive(password, salt)).toString('base64')}`;
}

async function verifyPassword(password: string, stored: string | null): Promise<boolean> {
  // an unknown email does the same work as a real one, so response time gives nothing away
  const [, salt, key] = (stored ?? `scrypt$${Buffer.alloc(16).toString('base64')}$${Buffer.alloc(32).toString('base64')}`).split('$');
  const same = timingSafeEqual(await derive(password, Buffer.from(salt, 'base64')), Buffer.from(key, 'base64'));
  return same && stored !== null;
}

function passwordProblem(password: string, user: { email: string; name: string }): string | null {
  if (password.length < 10) return 'Use at least 10 characters.';
  if (password.length > 200) return 'Use 200 characters or fewer.';
  const lower = password.toLowerCase();
  if (new Set(lower).size < 5 || /^(?:password|qwerty|letmein|maprank|admin|welcome|1234567890)[\d!.]*$/.test(lower)) return 'That password is too easy to guess.';
  if (lower === user.email.toLowerCase() || lower === user.name.toLowerCase()) return 'Do not use your name or email as the password.';
  return null;
}

// ── Queries ───────────────────────────────────────────────────────────────────
type Row = Record<string, any>;
const q = {
  countUsers: db.prepare('SELECT COUNT(*) AS n FROM users'),
  byEmail: db.prepare('SELECT * FROM users WHERE email = ?'),
  byId: db.prepare('SELECT * FROM users WHERE id = ?'),
  users: db.prepare('SELECT * FROM users ORDER BY name COLLATE NOCASE'),
  addUser: db.prepare('INSERT INTO users (id, email, name, role, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)'),
  setPassword: db.prepare('UPDATE users SET password_hash = ? WHERE id = ?'),
  setProfile: db.prepare('UPDATE users SET name = ?, email = ?, photo = ?, notify = ? WHERE id = ?'),
  setRole: db.prepare('UPDATE users SET role = ? WHERE id = ?'),
  setActive: db.prepare('UPDATE users SET active = ? WHERE id = ?'),
  delUser: db.prepare('DELETE FROM users WHERE id = ?'),
  otherOwners: db.prepare(`SELECT COUNT(*) AS n FROM users WHERE role = 'owner' AND active = 1 AND password_hash IS NOT NULL AND id <> ?`),
  seen: db.prepare('UPDATE users SET last_seen_at = ? WHERE id = ?'),
  addSession: db.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at, ip, device) VALUES (?, ?, ?, ?, ?, ?)'),
  session: db.prepare('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ? AND u.active = 1'),
  sessions: db.prepare('SELECT * FROM sessions WHERE user_id = ? AND expires_at > ? ORDER BY created_at DESC'),
  delSession: db.prepare('DELETE FROM sessions WHERE token_hash = ?'),
  delSessions: db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?'),
  delExpired: db.prepare('DELETE FROM sessions WHERE expires_at <= ?'),
  delExpiredTokens: db.prepare('DELETE FROM email_tokens WHERE expires_at <= ?'),
  addToken: db.prepare('INSERT INTO email_tokens (token_hash, user_id, kind, created_at, expires_at) VALUES (?, ?, ?, ?, ?)'),
  token: db.prepare('SELECT t.kind, u.* FROM email_tokens t JOIN users u ON u.id = t.user_id WHERE t.token_hash = ? AND t.expires_at > ? AND u.active = 1'),
  delTokens: db.prepare('DELETE FROM email_tokens WHERE user_id = ?'),
  recentTokens: db.prepare(`SELECT COUNT(*) AS n FROM email_tokens WHERE user_id = ? AND kind = 'reset' AND created_at > ?`),
  logSignin: db.prepare('INSERT INTO signins (at, email, user_id, ok, reason, ip, location, device) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'),
  // failures since the last success, so signing in properly resets the counter
  failsByEmail: db.prepare('SELECT COUNT(*) AS n FROM signins WHERE email = ? AND ok = 0 AND at > MAX(?, COALESCE((SELECT MAX(at) FROM signins WHERE email = ? AND ok = 1), 0))'),
  failsByIp: db.prepare('SELECT COUNT(*) AS n FROM signins WHERE ip = ? AND ok = 0 AND at > ?'),
};
const count = (r: unknown) => (r as { n: number }).n;

const toUser = (r: Row): User => ({
  id: r.id,
  email: r.email,
  name: r.name,
  role: r.role,
  photo: r.photo ?? null,
  active: r.active === 1,
  notify: r.notify === 1,
  createdAt: r.created_at,
  lastSeenAt: r.last_seen_at ?? null,
  pending: r.password_hash === null,
});

export const usersToNotify = (): User[] => (q.users.all() as Row[]).map(toUser).filter((u) => u.active && u.notify && !u.pending);

// ── Request details ───────────────────────────────────────────────────────────
// The API only listens on this machine, behind the web app, which passes the visitor's address on.
function clientIp(req: FastifyRequest): string {
  const forwarded = String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim();
  return (forwarded || req.ip).replace(/^::ffff:/, '').slice(0, 64);
}

function roughLocation(ip: string): string {
  if (ip === '::1' || ip.startsWith('127.')) return 'This computer';
  if (/^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|f[cd]|fe80:)/i.test(ip)) return 'Local network';
  return 'Internet';
}

function device(req: FastifyRequest): string {
  const ua = String(req.headers['user-agent'] ?? '');
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Unknown browser';
  const os = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Mac OS/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : 'unknown system';
  return `${browser} on ${os}`;
}

function readCookie(req: FastifyRequest): string {
  for (const part of String(req.headers.cookie ?? '').split(';')) {
    const at = part.indexOf('=');
    if (at > 0 && part.slice(0, at).trim() === COOKIE) return part.slice(at + 1).trim();
  }
  return '';
}

const cookieFlags = `Path=/; HttpOnly; SameSite=Lax${WEB_ORIGIN.startsWith('https:') ? '; Secure' : ''}`;

function startSession(req: FastifyRequest, reply: FastifyReply, userId: string, remember: boolean): void {
  const token = newToken();
  const now = Date.now();
  q.delExpired.run(now);
  q.addSession.run(sha(token), userId, now, now + (remember ? 30 * DAY : 12 * HOUR), clientIp(req), device(req));
  reply.header('set-cookie', `${COOKIE}=${token}; ${cookieFlags}${remember ? `; Max-Age=${(30 * DAY) / 1000}` : ''}`);
}

function logSignin(req: FastifyRequest, email: string, userId: string | null, ok: boolean, reason: string): void {
  const ip = clientIp(req);
  q.logSignin.run(Date.now(), email.slice(0, 200), userId, ok ? 1 : 0, reason, ip, roughLocation(ip), device(req));
}

function issueToken(userId: string, kind: 'reset' | 'invite'): string {
  const token = newToken();
  const now = Date.now();
  q.delExpiredTokens.run(now);
  q.addToken.run(sha(token), userId, kind, now, now + (kind === 'reset' ? RESET_TTL : INVITE_TTL));
  return token;
}

const EMAIL = /^[^\s@<>"']+@[^\s@<>"']+$/;
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const pass = (v: unknown) => (typeof v === 'string' ? v.slice(0, 1000) : '');
const body = (req: FastifyRequest) => (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;

export function registerAuth(app: FastifyInstance): void {
  app.decorateRequest('user', null);
  app.decorateRequest('sessionHash', '');

  app.addHook('preHandler', (req, reply, done) => {
    // Another site, or another app on this machine, must not be able to act with the visitor's cookie.
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.headers.origin && req.headers.origin !== WEB_ORIGIN) {
      reply.code(403).send({ error: `Open MapRank at ${WEB_ORIGIN} to make changes.` });
      return;
    }
    const token = readCookie(req);
    if (token) {
      const hash = sha(token);
      const row = q.session.get(hash, Date.now()) as Row | undefined;
      if (row) {
        req.user = toUser(row);
        req.sessionHash = hash;
        if (Date.now() - (row.last_seen_at ?? 0) > MIN) q.seen.run(Date.now(), row.id);
      }
    }
    const access = req.routeOptions.config.access ?? (req.method === 'GET' || req.method === 'HEAD' ? 'viewer' : 'editor');
    if (access !== 'public') {
      if (!req.user) {
        reply.code(401).send({ error: 'Sign in to continue.' });
        return;
      }
      if (RANK[req.user.role] < RANK[access]) {
        reply.code(403).send({ error: `Your role (${req.user.role}) cannot do this.` });
        return;
      }
    }
    runAs({ id: req.user?.id ?? null, name: req.user?.name ?? 'Visitor', ip: clientIp(req) }, done);
  });

  const open = { config: { access: 'public' as const } };
  const self = { config: { access: 'viewer' as const } };
  const admin = { config: { access: 'admin' as const } };

  app.get('/auth/state', open, async (req) => ({ needsSetup: count(q.countUsers.get()) === 0, user: req.user }));

  // Only works while there are no accounts at all.
  app.post('/auth/setup', open, async (req, reply) => {
    const b = body(req);
    const email = str(b.email, 200);
    const name = str(b.name, 80);
    const password = pass(b.password);
    if (!name) return reply.code(400).send({ error: 'Enter your name.' });
    if (!EMAIL.test(email)) return reply.code(400).send({ error: 'Enter a valid email address.' });
    const problem = passwordProblem(password, { email, name });
    if (problem) return reply.code(400).send({ error: problem });
    if (count(q.countUsers.get()) > 0) return reply.code(409).send({ error: 'MapRank is already set up. Sign in instead.' });
    const hash = await hashPassword(password);
    const id = randomUUID();
    const created = tx(() => {
      if (count(q.countUsers.get()) > 0) return false;
      runAs({ id, name, ip: clientIp(req) }, () => q.addUser.run(id, email, name, 'owner', hash, Date.now()));
      return true;
    });
    if (!created) return reply.code(409).send({ error: 'MapRank is already set up. Sign in instead.' });
    logSignin(req, email, id, true, 'Account created');
    startSession(req, reply, id, true);
    return { user: toUser(q.byId.get(id) as Row) };
  });

  app.post('/auth/login', open, async (req, reply) => {
    const b = body(req);
    const email = str(b.email, 200);
    const password = pass(b.password);
    if (!email || !password) return reply.code(400).send({ error: 'Enter your email and password.' });
    const since = Date.now() - 15 * MIN;
    if (count(q.failsByEmail.get(email, since, email)) >= 8 || count(q.failsByIp.get(clientIp(req), since)) >= 30) {
      return reply.code(429).send({ error: 'Too many failed attempts. Wait 15 minutes, or reset your password.' });
    }
    const row = q.byEmail.get(email) as Row | undefined;
    const ok = await verifyPassword(password, row?.password_hash ?? null);
    if (!row || !ok || row.active !== 1) {
      logSignin(req, email, row?.id ?? null, false, !row ? 'No such account' : !ok ? 'Wrong password' : 'Account archived');
      return reply.code(401).send({ error: 'That email and password do not match an account.' });
    }
    logSignin(req, email, row.id, true, 'Signed in');
    startSession(req, reply, row.id, b.remember === true);
    return { user: toUser(row) };
  });

  app.post('/auth/logout', open, async (req, reply) => {
    if (req.sessionHash) q.delSession.run(req.sessionHash);
    reply.header('set-cookie', `${COOKIE}=; ${cookieFlags}; Max-Age=0`);
    return { ok: true };
  });

  app.post('/auth/forgot', open, async (req, reply) => {
    const email = str(body(req).email, 200);
    if (!EMAIL.test(email)) return reply.code(400).send({ error: 'Enter a valid email address.' });
    const row = q.byEmail.get(email) as Row | undefined;
    if (row && row.active === 1 && count(q.recentTokens.get(row.id, Date.now() - 15 * MIN)) < 3) {
      // not awaited: the answer must look the same whether or not the account exists
      void mail.reset(row.email, row.name, issueToken(row.id, 'reset'));
    }
    return { ok: true };
  });

  app.get<{ Querystring: { token?: string } }>('/auth/token', open, async (req, reply) => {
    const row = q.token.get(sha(String(req.query.token ?? '')), Date.now()) as Row | undefined;
    if (!row) return reply.code(404).send({ error: 'This link has expired or was already used.' });
    return { kind: row.kind, email: row.email, name: row.name };
  });

  app.post('/auth/reset', open, async (req, reply) => {
    const b = body(req);
    const password = pass(b.password);
    const hash = sha(pass(b.token));
    const row = q.token.get(hash, Date.now()) as Row | undefined;
    if (!row) return reply.code(404).send({ error: 'This link has expired or was already used.' });
    const problem = passwordProblem(password, { email: row.email, name: row.name });
    if (problem) return reply.code(400).send({ error: problem });
    const next = await hashPassword(password);
    const used = tx(() => {
      if (!q.token.get(hash, Date.now())) return false;
      runAs({ id: row.id, name: row.name, ip: clientIp(req) }, () => q.setPassword.run(next, row.id));
      q.delTokens.run(row.id);
      q.delSessions.run(row.id, '');
      return true;
    });
    if (!used) return reply.code(404).send({ error: 'This link has expired or was already used.' });
    if (row.kind === 'reset') void mail.passwordChanged(row.email, row.name);
    logSignin(req, row.email, row.id, true, row.kind === 'invite' ? 'Accepted invitation' : 'Reset password');
    startSession(req, reply, row.id, false);
    return { user: toUser(q.byId.get(row.id) as Row) };
  });

  // ── Your own account ────────────────────────────────────────────────────────
  app.patch('/me', self, async (req, reply) => {
    const me = req.user!;
    const b = body(req);
    const name = b.name === undefined ? me.name : str(b.name, 80);
    const email = b.email === undefined ? me.email : str(b.email, 200);
    if (!name) return reply.code(400).send({ error: 'Enter your name.' });
    if (!EMAIL.test(email)) return reply.code(400).send({ error: 'Enter a valid email address.' });
    if (email.toLowerCase() !== me.email.toLowerCase()) {
      // the email address can reset the password, so changing it needs the password
      if (!(await verifyPassword(pass(b.password), (q.byId.get(me.id) as Row).password_hash))) return reply.code(400).send({ error: 'Enter your current password to change your email.' });
      if (q.byEmail.get(email)) return reply.code(409).send({ error: 'Another account already uses that email.' });
    }
    let photo = me.photo;
    if (b.photo === null) photo = null;
    else if (b.photo !== undefined) {
      const p = String(b.photo);
      if (p.length > 200_000 || !/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(p)) return reply.code(400).send({ error: 'Use a PNG, JPG or WebP photo.' });
      photo = p;
    }
    q.setProfile.run(name, email, photo, (typeof b.notify === 'boolean' ? b.notify : me.notify) ? 1 : 0, me.id);
    return { user: toUser(q.byId.get(me.id) as Row) };
  });

  app.post('/me/password', self, async (req, reply) => {
    const me = req.user!;
    const b = body(req);
    if (!(await verifyPassword(pass(b.current), (q.byId.get(me.id) as Row).password_hash))) return reply.code(400).send({ error: 'Your current password is not right.' });
    const problem = passwordProblem(pass(b.next), me);
    if (problem) return reply.code(400).send({ error: problem });
    q.setPassword.run(await hashPassword(pass(b.next)), me.id);
    q.delSessions.run(me.id, req.sessionHash);
    q.delTokens.run(me.id);
    void mail.passwordChanged(me.email, me.name);
    return { ok: true };
  });

  app.get('/me/sessions', self, async (req) => ({
    sessions: (q.sessions.all(req.user!.id, Date.now()) as Row[]).map((s) => ({ id: s.token_hash.slice(0, 12), createdAt: s.created_at, ip: s.ip, location: roughLocation(s.ip), device: s.device, current: s.token_hash === req.sessionHash })),
  }));

  app.post('/me/sessions/clear', self, async (req) => {
    q.delSessions.run(req.user!.id, req.sessionHash);
    return { ok: true };
  });

  // ── Team ────────────────────────────────────────────────────────────────────
  type TeamQuery = { Querystring: Record<string, string | undefined> };
  const page = <T,>(items: T[], raw: unknown) => {
    const pages = Math.max(1, Math.ceil(items.length / 20));
    const n = Math.min(pages, Math.max(1, Number(raw) || 1));
    return { items: items.slice((n - 1) * 20, n * 20), page: n, pages, total: items.length, perPage: 20 };
  };

  app.get<TeamQuery>('/users', admin, async (req) => {
    const all = (q.users.all() as Row[]).map(toUser);
    const tabs = { active: 0, invited: 0, archived: 0, all: all.length };
    const tabOf = (u: User) => (!u.active ? 'archived' : u.pending ? 'invited' : 'active');
    for (const u of all) tabs[tabOf(u)]++;
    const tab = req.query.tab ?? 'all';
    const needle = (req.query.q ?? '').trim().toLowerCase();
    return { ...page(all.filter((u) => (tab === 'all' || tabOf(u) === tab) && (!needle || `${u.name} ${u.email} ${u.role}`.toLowerCase().includes(needle))), req.query.page), tabs };
  });

  app.post('/users', admin, async (req, reply) => {
    const b = body(req);
    const email = str(b.email, 200);
    const name = str(b.name, 80);
    const role = b.role as Role;
    if (!name) return reply.code(400).send({ error: 'Enter their name.' });
    if (!EMAIL.test(email)) return reply.code(400).send({ error: 'Enter a valid email address.' });
    if (!ROLES.includes(role)) return reply.code(400).send({ error: 'Choose a role.' });
    if (RANK[role] > RANK[req.user!.role]) return reply.code(403).send({ error: 'You cannot give someone a higher role than your own.' });
    if (q.byEmail.get(email)) return reply.code(409).send({ error: 'Someone with that email already has an account.' });
    const id = randomUUID();
    q.addUser.run(id, email, name, role, null, Date.now());
    return sendInvite(req, q.byId.get(id) as Row);
  });

  async function sendInvite(req: FastifyRequest, row: Row) {
    const token = issueToken(row.id, 'invite');
    const mailed = await mail.invite(row.email, row.name, req.user!.name, row.role, token);
    // when email is down the inviter can pass the link on by hand
    return { user: toUser(row), mailed, link: mailed ? null : `${WEB_ORIGIN}/reset?token=${token}&invite=1` };
  }

  app.post<{ Params: { id: string } }>('/users/:id/invite', admin, async (req, reply) => {
    const row = q.byId.get(req.params.id) as Row | undefined;
    if (!row || row.password_hash !== null || row.active !== 1) return reply.code(400).send({ error: 'This person has already set a password or is archived.' });
    if (RANK[row.role as Role] > RANK[req.user!.role]) return reply.code(403).send({ error: 'You cannot invite someone with a higher role than your own.' });
    q.delTokens.run(row.id);
    return sendInvite(req, row);
  });

  app.patch<{ Params: { id: string } }>('/users/:id', admin, async (req, reply) => {
    const me = req.user!;
    const row = q.byId.get(req.params.id) as Row | undefined;
    const role = body(req).role as Role;
    if (!row) return reply.code(404).send({ error: 'Person not found.' });
    if (!ROLES.includes(role)) return reply.code(400).send({ error: 'Choose a role.' });
    if (row.id === me.id) return reply.code(400).send({ error: 'You cannot change your own role.' });
    if (RANK[row.role as Role] > RANK[me.role] || RANK[role] > RANK[me.role]) return reply.code(403).send({ error: 'Only an owner can change or create owners.' });
    q.setRole.run(role, row.id);
    return { user: toUser(q.byId.get(row.id) as Row) };
  });

  app.post('/users/bulk', admin, async (req, reply) => {
    const me = req.user!;
    const b = body(req);
    const action = String(b.action);
    const ids = (Array.isArray(b.ids) ? b.ids : []).filter((x): x is string => typeof x === 'string').slice(0, 500);
    if (!['archive', 'restore', 'delete'].includes(action)) return reply.code(400).send({ error: 'Unknown action.' });
    if (!ids.length) return reply.code(400).send({ error: 'Nobody selected.' });
    if (action !== 'restore' && ids.includes(me.id)) return reply.code(400).send({ error: `You cannot ${action} your own account.` });
    const rows = ids.map((id) => q.byId.get(id) as Row | undefined).filter((r): r is Row => Boolean(r));
    if (rows.some((r) => RANK[r.role as Role] > RANK[me.role])) return reply.code(403).send({ error: 'Only an owner can change an owner.' });
    tx(() => {
      for (const r of rows) {
        if (action === 'delete') q.delUser.run(r.id);
        else {
          q.setActive.run(action === 'restore' ? 1 : 0, r.id);
          if (action === 'archive') {
            q.delSessions.run(r.id, '');
            q.delTokens.run(r.id);
          }
        }
      }
    });
    return { ok: true, changed: rows.length };
  });

  // ── Logs ────────────────────────────────────────────────────────────────────
  function logPage(table: 'signins' | 'activity', where: string[], args: (string | number)[], raw: unknown) {
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = count(db.prepare(`SELECT COUNT(*) AS n FROM ${table} ${clause}`).get(...args));
    const pages = Math.max(1, Math.ceil(total / 20));
    const n = Math.min(pages, Math.max(1, Number(raw) || 1));
    const items = db.prepare(`SELECT * FROM ${table} ${clause} ORDER BY id DESC LIMIT 20 OFFSET ?`).all(...args, (n - 1) * 20) as Row[];
    return { items, page: n, pages, total, perPage: 20 };
  }
  const like = (s: string) => `%${s.replace(/[\\%_]/g, '\\$&')}%`;

  app.get<TeamQuery>('/log/signins', admin, async (req) => {
    const { tab = 'all', q: text = '' } = req.query;
    const tabs = db.prepare('SELECT COUNT(*) AS "all", COALESCE(SUM(ok), 0) AS ok, COALESCE(SUM(1 - ok), 0) AS failed FROM signins').get();
    const where: string[] = [];
    const args: string[] = [];
    if (tab === 'ok' || tab === 'failed') where.push(`ok = ${tab === 'ok' ? 1 : 0}`);
    if (text.trim()) {
      where.push(`(email LIKE ? ESCAPE '\\' OR ip LIKE ? ESCAPE '\\' OR device LIKE ? ESCAPE '\\')`);
      args.push(...Array(3).fill(like(text.trim())));
    }
    const p = logPage('signins', where, args, req.query.page);
    return { ...p, items: p.items.map((r) => ({ id: String(r.id), at: r.at, email: r.email, ok: r.ok === 1, reason: r.reason, ip: r.ip, location: r.location, device: r.device })), tabs };
  });

  app.get<TeamQuery>('/log/activity', admin, async (req) => {
    const { tab = 'all', q: text = '' } = req.query;
    const kinds: Record<string, string> = { projects: `entity = 'project'`, suggestions: `entity IN ('topic', 'link', 'merge', 'fix', 'rival')`, notes: `entity IN ('note', 'tool')`, monitoring: `entity IN ('monitoring', 'setting', 'keyword', 'issue', 'plan', 'recommendation', 'task', 'report')`, people: `entity = 'user'` };
    const tabs = db
      .prepare(`SELECT COUNT(*) AS "all", ${Object.entries(kinds).map(([k, c]) => `COALESCE(SUM(${c}), 0) AS ${k}`).join(', ')} FROM activity`)
      .get();
    const where: string[] = [];
    const args: string[] = [];
    if (kinds[tab]) where.push(kinds[tab]);
    if (text.trim()) {
      where.push(`(user_name LIKE ? ESCAPE '\\' OR label LIKE ? ESCAPE '\\' OR action LIKE ? ESCAPE '\\')`);
      args.push(...Array(3).fill(like(text.trim())));
    }
    const p = logPage('activity', where, args, req.query.page);
    return { ...p, items: p.items.map((r) => ({ id: String(r.id), at: r.at, user: r.user_name, ip: r.ip, action: r.action, entity: r.entity, projectId: r.project_id, label: r.label, detail: r.detail })), tabs };
  });
}
