import 'dotenv/config';
import { afterAll, beforeAll } from 'vitest';
import assert from 'node:assert/strict';
import { spawn, execFileSync, ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { PrismaClient } from '@prisma/client';
import { seed } from '../../prisma/seed';

let base: string;
let child: ChildProcess;
export let database: PrismaClient;
export const origin = 'http://localhost:5173';
export const environment = {
  ...process.env,
  DATABASE_URL: process.env.TEST_DATABASE_URL,
  DIRECT_URL: process.env.TEST_DATABASE_URL,
  GEMINI_API_KEY: '',
  NODE_ENV: 'test',
  PAYMENT_DEMO_ENABLED: 'true',
  SESSION_SECRET: 'test-only-session-secret-with-more-than-32-characters',
  JWT_SECRET: 'test-only-jwt-secret-that-is-different-from-the-session-one',
  UPLOAD_LIMIT: '5',
};

export class Client {
  cookies = new Map<string, string>();
  async send(path: string, method = 'GET', body?: unknown, extra: Record<string, string> = {}) {
    const response = await fetch(base + path, {
      method,
      headers: {
        Origin: origin,
        Cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; '),
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...extra,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    for (const cookie of response.headers.getSetCookie()) {
      const pair = cookie.split(';')[0];
      const index = pair.indexOf('=');
      this.cookies.set(pair.slice(0, index), pair.slice(index + 1));
    }
    return {
      status: response.status,
      headers: response.headers,
      body: response.status === 204 ? null : await response.json(),
    };
  }
  async mutate(path: string, method: string, body?: unknown) {
    const csrf = await this.send('/auth/csrf');
    assert.equal(csrf.status, 200);
    return this.send(path, method, body, { 'X-CSRF-Token': csrf.body.data.token });
  }
  async login(email = 'deva@example.com') {
    const result = await this.mutate('/auth/login', 'POST', { email, password: 'demo123' });
    assert.equal(result.status, 200, JSON.stringify(result.body));
    return result.body.data;
  }
  async register(name: string) {
    const result = await this.mutate('/auth/register', 'POST', {
      name,
      email: `${name.toLowerCase()}@example.com`,
      password: 'demo123',
      location: 'Kendari',
    });
    assert.equal(result.status, 201, JSON.stringify(result.body));
    return result.body.data;
  }
}

export async function boot() {
  const socket = createServer();
  await new Promise<void>((resolve) => socket.listen(0, '127.0.0.1', resolve));
  const address = socket.address() as { port: number };
  await new Promise<void>((resolve) => socket.close(() => resolve()));
  const port = String(address.port);
  base = `http://127.0.0.1:${port}/api/v1`;
  child = spawn(process.execPath, ['dist/main.js'], {
    env: { ...environment, PORT: port },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  let errors = '';
  child.stderr?.on('data', (chunk) => {
    errors = (errors + chunk).slice(-2000);
  });
  for (let attempt = 0; attempt < 100; attempt++) {
    if (child.exitCode !== null) throw new Error(`API exited: ${errors}`);
    try {
      if ((await fetch(base + '/health')).ok) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`API did not become ready: ${errors}`);
}
export async function stop() {
  if (child && child.exitCode === null) {
    const closed = once(child, 'exit');
    child.kill();
    await closed;
  }
}

beforeAll(async () => {
  const target = new URL(environment.DATABASE_URL || '');
  assert(['localhost', '127.0.0.1', '[::1]'].includes(target.hostname));
  assert.equal(
    target.pathname,
    '/sewaskill_test',
    'Only the named local test database may be cleared',
  );
  assert.notEqual(environment.DATABASE_URL, process.env.DATABASE_URL);
  execFileSync(process.execPath, ['../node_modules/prisma/build/index.js', 'migrate', 'deploy'], {
    env: environment,
    stdio: 'pipe',
  });
  database = new PrismaClient({ datasourceUrl: environment.DATABASE_URL });
  await database.$executeRawUnsafe(
    'TRUNCATE "Media", "RevokedToken", "BalanceEntry", "ActivityLog", "RecentView", "Favorite", "Review", "Order", "ServicePackage", "Service", "User", "session" CASCADE',
  );
  await seed(database);
  await boot();
});
afterAll(async () => {
  await stop();
  await database?.$disconnect();
});
