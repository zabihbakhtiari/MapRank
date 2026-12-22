// Runs the real server on a throwaway database with a tiny in-process mail server.
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

const PORT = 4399;
const ORIGIN = 'http://localhost:3299';
const dir = mkdtempSync(join(tmpdir(), 'maprank-test-'));
const inbox: string[] = [];
let api: ChildProcess;

const smtp = createServer((s) => {
  let data = '';
  let reading = false;
  s.write('220 test\r\n');
  s.on('error', () => {});
  s.on('data', (d) => {
    const text = d.toString();
    if (reading) {
      data += text;
      if (!data.endsWith('\r\n.\r\n')) return;
      inbox.push(data.replace(/=\r\n/g, '').replace(/=3D/g, '='));
      data = '';
      reading = false;
      s.write('250 ok\r\n');
    } else if (/^DATA/i.test(text)) {
      reading = true;
      s.write('354 go\r\n');
    } else if (/^QUIT/i.test(text)) s.end('221 bye\r\n');
    else s.write('250 ok\r\n');
  });
});

class Client {
  cookie = '';
  ip: string;
  constructor(ip = '127.0.0.1') {
    this.ip = ip;
  }
  async call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const res = await fetch(`http://127.0.0.1:${PORT}${path}`, {
      method,
      headers: { origin: ORIGIN, 'x-forwarded-for': this.ip, ...(this.cookie ? { cookie: this.cookie } : {}), ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
      body: body ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.get('set-cookie');
    if (set) this.cookie = set.split(';')[0];
    return { status: res.status, setCookie: set, body: (await res.json().catch(() => null)) as any };
  }
  get = (path: string) => this.call('GET', path);
  post = (path: string, body: unknown = {}) => this.call('POST', path, body);
}

async function until<T>(fn: () => T | undefined | false | Promise<T | undefined | false>): Promise<T> {
  for (let i = 0; i < 100; i++) {
    const v = await fn();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('timed out');
}
const mailTo = (to: string, subject: string) => until(() => inbox.find((m) => m.includes(`To: ${to}`) && m.includes(subject)));
const tokenIn = (m: string) => m.match(/token=([\w-]{40,})/)![1];

const owner = new Client();
const OWNER = { name: 'Olive Owner', email: 'owner@example.test', password: 'first-Passphrase-1' };

before(async () => {
  await new Promise<void>((r) => smtp.listen(0, '127.0.0.1', r));
  api = spawn(process.execPath, ['src/server.ts'], {
    stdio: ['ignore', 'ignore', 'inherit'],
    env: { ...process.env, DATA_DIR: dir, PORT: String(PORT), WEB_ORIGIN: ORIGIN, SMTP_HOST: '127.0.0.1', SMTP_PORT: String((smtp.address() as AddressInfo).port), SKIP_WARMUP: '1', DATAFORSEO_LOGIN: '', DATAFORSEO_PASSWORD: '' },
  });
  await until(() => fetch(`http://127.0.0.1:${PORT}/auth/state`).then((r) => r.ok, () => false));
});
after(async () => {
  const gone = new Promise((r) => api.once('exit', r));
  api.kill();
  await gone;
  smtp.close();
  rmSync(dir, { recursive: true, force: true });
});

test('everything is closed without a session', async () => {
  const c = new Client();
  for (const p of ['/projects', '/health', '/projects/x/map', '/projects/x/events', '/projects/x/export/topics', '/users', '/log/activity', '/me/sessions']) assert.equal((await c.get(p)).status, 401, p);
  assert.equal((await c.post('/projects', { mode: 'new', seed: 'tea' })).status, 401);
});

test('first-run setup makes one owner and then closes', async () => {
  assert.equal((await owner.get('/auth/state')).body.needsSetup, true);
  assert.equal((await owner.post('/auth/setup', { ...OWNER, password: 'short' })).status, 400);
  const r = await owner.post('/auth/setup', OWNER);
  assert.equal(r.status, 200);
  assert.equal(r.body.user.role, 'owner');
  assert.match(r.setCookie!, /HttpOnly; SameSite=Lax/);
  assert.equal(JSON.stringify(r.body).includes('scrypt'), false);
  assert.equal((await new Client().post('/auth/setup', { ...OWNER, email: 'b@example.test' })).status, 409);
  assert.equal((await owner.get('/projects')).status, 200);
});

test('sign in, sign out, and wrong passwords', async () => {
  const c = new Client();
  assert.equal((await c.post('/auth/login', { email: OWNER.email, password: 'nope-nope-nope' })).status, 401);
  assert.equal((await c.post('/auth/login', { email: 'nobody@example.test', password: 'nope-nope-nope' })).status, 401);
  assert.equal((await c.post('/auth/login', { email: OWNER.email.toUpperCase(), password: OWNER.password })).status, 200);
  const old = c.cookie;
  assert.equal((await c.get('/projects')).status, 200);
  await c.post('/auth/logout');
  c.cookie = old;
  assert.equal((await c.get('/projects')).status, 401, 'a signed-out cookie is dead');
});

test('requests from another origin are refused', async () => {
  assert.equal((await owner.call('POST', '/projects', { mode: 'new', seed: 'tea', start: false }, { origin: 'http://localhost:9999' })).status, 403);
});

test('repeated failures lock the email, from any address', async () => {
  for (let i = 0; i < 8; i++) assert.equal((await new Client(`10.0.0.${i}`).post('/auth/login', { email: 'victim@example.test', password: 'wrong-wrong' })).status, 401);
  assert.equal((await new Client('10.0.1.1').post('/auth/login', { email: 'victim@example.test', password: 'wrong-wrong' })).status, 429);
});

test('password reset by email', async () => {
  const other = new Client();
  await other.post('/auth/login', { email: OWNER.email, password: OWNER.password });
  const c = new Client();
  const known = await c.post('/auth/forgot', { email: OWNER.email });
  const unknown = await c.post('/auth/forgot', { email: 'nobody@example.test' });
  assert.deepEqual([known.status, known.body], [unknown.status, unknown.body]);
  const token = tokenIn(await mailTo(OWNER.email, 'Reset your MapRank password'));
  assert.equal((await c.get(`/auth/token?token=${token}`)).body.email, OWNER.email);
  OWNER.password = 'second-Passphrase-2';
  assert.equal((await c.post('/auth/reset', { token, password: OWNER.password })).status, 200);
  assert.equal((await c.post('/auth/reset', { token, password: 'third-Passphrase-3' })).status, 404, 'link works once');
  assert.equal((await other.get('/projects')).status, 401, 'other sessions end');
  assert.equal((await owner.post('/auth/login', { email: OWNER.email, password: OWNER.password, remember: true })).status, 200);
});

test('invite, roles and archiving', async () => {
  const people: Record<string, Client> = {};
  for (const role of ['admin', 'editor', 'viewer']) {
    const email = `${role}@example.test`;
    const r = await owner.post('/users', { name: `Test ${role}`, email, role });
    assert.equal(r.body.mailed, true);
    assert.equal(r.body.link, null);
    const c = (people[role] = new Client());
    const token = tokenIn(await mailTo(email, 'invited you to MapRank'));
    assert.equal((await c.post('/auth/reset', { token, password: `${role}-Passphrase-9` })).status, 200);
  }
  const made = await people.editor.post('/projects', { mode: 'new', seed: 'green tea', start: false });
  assert.equal(made.status, 200);
  const id = made.body.id;
  assert.equal((await people.viewer.get('/projects')).body.projects.length, 1);
  assert.equal((await people.viewer.post('/projects', { mode: 'new', seed: 'tea', start: false })).status, 403);
  assert.equal((await people.viewer.post(`/projects/${id}/state`, { kind: 'topic', ids: ['a'], state: 'done' })).status, 403);
  assert.equal((await people.editor.post('/projects/bulk', { ids: [id], action: 'delete' })).status, 403);
  assert.equal((await people.editor.get('/users')).status, 403);
  assert.equal((await people.admin.get('/users')).body.total, 4);

  const users = (await owner.get('/users')).body.items as { id: string; role: string }[];
  const idOf = (role: string) => users.find((u) => u.role === role)!.id;
  assert.equal((await people.admin.post('/users/bulk', { ids: [idOf('owner')], action: 'archive' })).status, 403);
  assert.equal((await people.admin.call('PATCH', `/users/${idOf('editor')}`, { role: 'owner' })).status, 403);
  assert.equal((await owner.post('/users/bulk', { ids: [idOf('owner')], action: 'delete' })).status, 400);
  assert.equal((await owner.post('/users/bulk', { ids: [idOf('viewer')], action: 'archive' })).status, 200);
  assert.equal((await people.viewer.get('/projects')).status, 401, 'archiving signs a person out');

  await people.editor.post(`/projects/${id}/state`, { kind: 'topic', ids: ['a', 'b'], state: 'done' });
  await people.admin.post('/projects/bulk', { ids: [id], action: 'archive' });
  assert.equal((await owner.get('/projects')).body.projects.length, 0);
  assert.equal((await owner.get('/projects/list?tab=archived')).body.total, 1);
  await people.admin.post('/projects/bulk', { ids: [id], action: 'delete' });

  const log = (await owner.get('/log/activity')).body;
  const lines = log.items.map((r: any) => `${r.user}: ${r.action} ${r.entity} ${r.label}`);
  for (const l of ['Test editor: created project green tea', 'Test editor: marked done topic a', 'Test admin: archived project green tea', 'Test admin: deleted project green tea', 'Olive Owner: archived user Test viewer']) assert.ok(lines.includes(l), l + '\n' + lines.join('\n'));
  assert.equal(lines.some((l: string) => l.includes('restored topic')), false, 'deleting a project is one line');
  assert.equal(JSON.stringify(log).includes('scrypt'), false);
  assert.ok((await owner.get('/log/signins?tab=failed')).body.total >= 10);
});

test('changing your own password and email', async () => {
  assert.equal((await owner.post('/me/password', { current: 'wrong', next: 'fourth-Passphrase-4' })).status, 400);
  assert.equal((await owner.post('/me/password', { current: OWNER.password, next: 'fourth-Passphrase-4' })).status, 200);
  assert.equal((await owner.get('/me/sessions')).body.sessions.length, 1);
  assert.equal((await owner.call('PATCH', '/me', { email: 'new@example.test' })).status, 400);
  assert.equal((await owner.call('PATCH', '/me', { email: 'new@example.test', password: 'fourth-Passphrase-4' })).body.user.email, 'new@example.test');
  assert.equal((await owner.call('PATCH', '/me', { photo: 'data:image/svg+xml;base64,AAAA' })).status, 400);
});

test('notes: write, edit, delete, and the log', async () => {
  const { id } = (await owner.post('/projects', { mode: 'new', seed: 'tea', start: false })).body;
  const base = `/projects/${id}/notes`;
  assert.equal((await owner.post(base, { body: '   ' })).status, 400);
  assert.equal((await owner.post(base, { body: 'hello', nodeId: 'nope' })).status, 404);
  const note = (await owner.post(base, { body: 'Ask about oolong' })).body.id;
  assert.equal((await owner.call('PATCH', `${base}/${note}`, { body: 'Ask about green tea' })).status, 200);
  const list = (await owner.get(base)).body;
  assert.deepEqual([list.total, list.items[0].body, list.items[0].user], [1, 'Ask about green tea', OWNER.name]);
  assert.equal((await owner.get(`${base}?q=oolong`)).body.total, 0);

  const other = (await owner.post('/projects', { mode: 'new', seed: 'coffee', start: false })).body.id;
  assert.equal((await owner.call('DELETE', `/projects/${other}/notes/${note}`)).status, 404, 'a note is only reachable through its own project');
  assert.equal((await owner.call('DELETE', `${base}/${note}`)).status, 200);
  assert.equal((await owner.get(base)).body.total, 0);
  assert.deepEqual((await owner.get('/log/activity?tab=notes')).body.items.map((r: any) => r.action), ['deleted', 'edited', 'added']);
});

test('tools: paid ones ask for keys, addresses inside the network are refused', async () => {
  const { id } = (await owner.post('/projects', { mode: 'new', seed: 'tea', start: false })).body;
  for (const [tool, body] of [['overview', { q: 'green tea' }], ['backlinks', { q: 'example.com' }], ['keywords', { q: 'green tea', paid: true }]] as const) {
    const r = await owner.post(`/projects/${id}/tools/${tool}`, body);
    assert.equal(r.status, 400, tool);
    assert.match(r.body.error, /DataForSEO account/);
  }
  assert.equal((await owner.post(`/projects/${id}/tools/constructor`, {})).status, 404);
  for (const q of ['127.0.0.1', 'localhost', '10.0.0.5', '192.168.1.1:8080', '']) assert.equal((await owner.post(`/projects/${id}/tools/audit`, { q })).status, 400, q);

  // the page to check is this very server, so an unguarded fetch would answer
  const run = await owner.post(`/projects/${id}/tools/linkcheck`, { q: 'example.com', urls: `http://127.0.0.1:${PORT}/auth/state` });
  assert.equal(run.status, 200);
  const saved = (await owner.get(`/projects/${id}/runs/${run.body.id}`)).body;
  assert.deepEqual(saved.data.rows, [{ url: `http://127.0.0.1:${PORT}/auth/state`, status: null, links: [] }]);
  assert.equal((await owner.get(`/projects/${id}/runs?tool=linkcheck`)).body.total, 1);
  assert.equal((await owner.call('DELETE', `/projects/${id}/runs/${run.body.id}`)).status, 200);
  assert.equal((await owner.get(`/projects/${id}/runs?tool=linkcheck`)).body.total, 0);
});
