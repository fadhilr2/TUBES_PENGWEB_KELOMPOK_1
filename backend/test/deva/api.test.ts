import { describe, test } from 'vitest';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createHmac } from 'node:crypto';
import { seed } from '../../prisma/seed';
import { boot, Client, database, environment, stop } from '../support/api';

function encode(value: unknown) {
  return Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)).toString(
    'base64url',
  );
}
function decode(token: string) {
  const [header, payload] = token.split('.');
  return {
    header: JSON.parse(Buffer.from(header, 'base64url').toString()),
    payload: JSON.parse(Buffer.from(payload, 'base64url').toString()),
  };
}
function forge(claims: Record<string, unknown>, options: { secret?: string; alg?: string } = {}) {
  const alg = options.alg || 'HS256';
  const header = encode({ alg, typ: 'JWT' });
  const payload = encode(claims);
  if (alg === 'none') {
    return `${header}.${payload}.`;
  }
  const digest = alg === 'HS512' ? 'sha512' : 'sha256';
  const signature = createHmac(digest, options.secret || environment.JWT_SECRET)
    .update(`${header}.${payload}`)
    .digest('base64url');
  return `${header}.${payload}.${signature}`;
}
function median(values: number[]) {
  return [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
}

test('Gemini brief endpoint enforces role and DTO before contacting the provider', async () => {
  const path = '/ai/brief-draft';
  const brief = 'Butuh logo kedai kopi bergaya minimalis.';
  const anonymous = new Client();
  assert.equal((await anonymous.mutate(path, 'POST', { brief })).status, 401);

  const admin = new Client();
  await admin.login('admin@example.com');
  assert.equal((await admin.mutate(path, 'POST', { brief })).status, 403);

  const buyer = new Client();
  await buyer.login();
  assert.equal((await buyer.mutate(path, 'POST', { brief: '   singkat   ' })).status, 400);
  assert.equal(
    (await buyer.mutate(path, 'POST', { brief, email: 'test@example.com' })).status,
    400,
  );
  assert.equal((await buyer.mutate(path, 'POST', { brief })).status, 503);
});

describe('Account and API foundations', () => {
  test('CSRF, origin, registration boundaries, cookie flags, and login', async () => {
    const buyer = new Client();
    assert.equal(
      (await buyer.send('/auth/login', 'POST', { email: 'deva@example.com', password: 'demo123' }))
        .status,
      403,
    );
    const csrf = await buyer.send('/auth/csrf');
    assert.equal(
      (
        await buyer.send(
          '/auth/login',
          'POST',
          { email: 'deva@example.com', password: 'demo123' },
          { Origin: 'https://untrusted.example', 'X-CSRF-Token': csrf.body.data.token },
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await buyer.mutate('/auth/register', 'POST', {
          name: 'Bad',
          email: 'bad@example.com',
          password: 'demo123',
          location: 'Kendari',
          role: 'admin',
        })
      ).status,
      400,
    );
    const buyerUser = await buyer.login();
    assert.equal(typeof buyerUser.balance, 'number');
    assert(!Object.hasOwn(buyerUser, 'passwordHash'));
    const session = await buyer.send('/auth/me');
    assert.equal(session.body.data.id, buyerUser.id);
    assert.equal((await buyer.send('/admin/users')).status, 403);
    const other = new Client();
    const registration = await other.mutate('/auth/register', 'POST', {
      name: 'New User',
      email: 'NEW@example.com',
      password: 'demo123',
      location: 'Kendari',
    });
    assert.equal(registration.status, 201);
    assert.equal(registration.body.data.role, 'pencari');
    assert.match(registration.headers.get('set-cookie')!, /HttpOnly/);
    assert.match(registration.headers.get('set-cookie')!, /SameSite=Lax/);
    assert.equal(
      (
        await new Client().mutate('/auth/register', 'POST', {
          name: 'Duplicate',
          email: 'new@example.com',
          password: 'demo123',
          location: 'Kendari',
        })
      ).status,
      409,
    );
    await other.mutate('/auth/logout', 'POST');
    assert.equal((await other.send('/auth/me')).status, 401);
    const registeredBuyer = await buyer.register('FlowBuyer');
    assert.equal(registeredBuyer.balance, 500000);
  });

  test('per-account authentication rate limits include request IDs', async () => {
    const client = new Client();
    const limit = Number(process.env.AUTH_ACCOUNT_LIMIT || 30);
    let result;
    for (let attempt = 0; attempt <= limit; attempt++)
      result = await client.mutate('/auth/login', 'POST', {
        email: 'rate-test@example.com',
        password: 'wrong-password',
      });
    assert.equal(result!.status, 429);
    assert.equal(result!.body.error.code, 'RATE_LIMIT');
    assert.equal(typeof result!.body.requestId, 'string');
  });

  test('seed is non-destructive; sessions and records survive API restart', async () => {
    const buyer = new Client();
    const account = await buyer.login();
    const count = await database.user.count();
    const balance = (await buyer.send('/auth/me')).body.data.balance;
    await seed(database);
    assert.equal(await database.user.count(), count);
    assert.equal((await buyer.send('/auth/me')).body.data.balance, balance);
    await stop();
    await boot();
    assert.equal((await buyer.send('/auth/me')).body.data.id, account.id);
  });
});

describe('JWT authentication: cookie flags, claims, forgery, revocation, and bearer mode', () => {
  async function bearerLogin(email = 'deva@example.com') {
    const client = new Client();
    const csrf = await client.send('/auth/csrf');
    const result = await client.send(
      '/auth/login',
      'POST',
      { email, password: 'demo123' },
      { 'X-CSRF-Token': csrf.body.data.token, 'X-Auth-Mode': 'bearer' },
    );
    assert.equal(result.status, 200, JSON.stringify(result.body));
    return result.body.data.token as string;
  }
  function me(token: string) {
    return new Client().send('/auth/me', 'GET', undefined, { Authorization: `Bearer ${token}` });
  }

  test('login issues an HttpOnly SameSite=Lax HS256 token with minimal claims', async () => {
    const client = new Client();
    const result = await client.mutate('/auth/login', 'POST', {
      email: 'deva@example.com',
      password: 'demo123',
    });
    assert.equal(result.status, 200);
    const cookie = result.headers.getSetCookie().find((c) => c.startsWith('sewaskill.token='));
    assert(cookie, 'token cookie missing');
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /SameSite=Lax/i);
    assert.match(cookie, /Path=\//);
    const { header, payload } = decode(client.cookies.get('sewaskill.token')!);
    assert.equal(header.alg, 'HS256');
    assert.equal(payload.iss, 'sewaskill');
    assert.equal(payload.aud, 'sewaskill-app');
    assert.equal(typeof payload.jti, 'string');
    assert.equal(typeof payload.sub, 'string');
    assert.equal(payload.exp - payload.iat, Number(7) * 86400);
    for (const key of ['role', 'email', 'balance', 'name', 'password']) {
      assert(!(key in payload), `${key} must not be in the token`);
    }
    assert.equal(result.body.data.token, undefined, 'cookie mode must not expose the token');
  });

  test('tampered, unsigned, confused-algorithm, and foreign tokens are rejected', async () => {
    const token = await bearerLogin();
    assert.equal((await me(token)).status, 200);
    const claims = decode(token).payload;
    const now = Math.floor(Date.now() / 1000);
    const parts = token.split('.');
    const withoutJti = { ...claims };
    delete withoutJti.jti;
    const cases: Record<string, string> = {
      'flipped signature': token.slice(0, -2) + (token.endsWith('A') ? 'BB' : 'AA'),
      'payload swapped to another user': `${parts[0]}.${encode({ ...claims, sub: 'admin' })}.${parts[2]}`,
      'alg none': forge(claims, { alg: 'none' }),
      'HS512 with the right secret': forge(claims, { alg: 'HS512' }),
      'HS256 with another secret': forge(claims, {
        secret: 'a-completely-different-secret-value-0123456789',
      }),
      expired: forge({ ...claims, iat: now - 200, exp: now - 100 }),
      'wrong audience': forge({ ...claims, aud: 'someone-else' }),
      'wrong issuer': forge({ ...claims, iss: 'someone-else' }),
      'missing jti': forge(withoutJti),
      'non-integer version': forge({ ...claims, ver: 'x' }),
      garbage: 'not.a.token',
    };
    for (const [name, forged] of Object.entries(cases)) {
      const result = await me(forged);
      assert.equal(result.status, 401, `${name} must be rejected, got ${result.status}`);
    }
    assert.equal(
      (await me(forge(claims))).status,
      200,
      'control: a token signed with the real secret is accepted',
    );
  });

  test('logout revokes the token on the server even when it is replayed', async () => {
    const client = new Client();
    await client.login();
    const stolen = client.cookies.get('sewaskill.token')!;
    assert.equal((await me(stolen)).status, 200);
    await database.revokedToken.create({
      data: { jti: 'expired-old-row', expiresAt: new Date(Date.now() - 1000) },
    });
    const result = await client.mutate('/auth/logout', 'POST');
    assert.equal(result.status, 200);
    assert.equal((await me(stolen)).status, 401, 'replayed token must be rejected after logout');
    assert.equal((await client.send('/auth/me')).status, 401);
    const jti = decode(stolen).payload.jti;
    assert(await database.revokedToken.findUnique({ where: { jti } }), 'jti must be stored');
    assert.equal(
      await database.revokedToken.findUnique({ where: { jti: 'expired-old-row' } }),
      null,
      'expired rows are purged',
    );
  });

  test('raising the account session version invalidates tokens immediately', async () => {
    const client = new Client();
    const user = await client.register('Jwtversion');
    const token = client.cookies.get('sewaskill.token')!;
    assert.equal((await me(token)).status, 200);
    await database.user.update({
      where: { id: user.id },
      data: { sessionVersion: { increment: 1 } },
    });
    assert.equal((await me(token)).status, 401);
  });

  test('bearer mode returns a token only on request and needs no CSRF token', async () => {
    const plain = new Client();
    const plainLogin = await plain.mutate('/auth/login', 'POST', {
      email: 'deva@example.com',
      password: 'demo123',
    });
    assert.equal(plainLogin.body.data.token, undefined);

    const token = await bearerLogin();
    const logout = await new Client().send('/auth/logout', 'POST', undefined, {
      Authorization: `Bearer ${token}`,
    });
    assert.equal(logout.status, 200, JSON.stringify(logout.body));
    assert.equal((await me(token)).status, 401, 'bearer logout revokes the token');
  });

  test('cookie clients still need CSRF, even with a bearer header present', async () => {
    const client = new Client();
    await client.login();
    const token = client.cookies.get('sewaskill.token')!;
    const noCsrf = await client.send('/auth/logout', 'POST');
    assert.equal(noCsrf.status, 403);
    assert.equal(noCsrf.body.error.code, 'CSRF_REJECTED');
    const withBearer = await client.send('/auth/logout', 'POST', undefined, {
      Authorization: `Bearer ${token}`,
    });
    assert.equal(withBearer.status, 403, 'a bearer header must not bypass CSRF for cookie clients');
  });

  test('login errors do not reveal which emails exist', async () => {
    const known: number[] = [];
    const unknown: number[] = [];
    let knownResult: any;
    let unknownResult: any;
    for (let round = 0; round < 5; round++) {
      let started = performance.now();
      knownResult = await new Client().mutate('/auth/login', 'POST', {
        email: 'deva@example.com',
        password: 'wrong-password',
      });
      known.push(performance.now() - started);
      started = performance.now();
      unknownResult = await new Client().mutate('/auth/login', 'POST', {
        email: `nobody${round}@example.com`,
        password: 'wrong-password',
      });
      unknown.push(performance.now() - started);
    }
    assert.equal(knownResult.status, 401);
    assert.equal(unknownResult.status, 401);
    assert.equal(knownResult.body.error.code, unknownResult.body.error.code);
    assert.equal(knownResult.body.error.message, unknownResult.body.error.message);
    assert(
      median(unknown) > median(known) * 0.5,
      `unknown-email logins answer much faster (${median(unknown).toFixed(0)}ms vs ${median(known).toFixed(0)}ms)`,
    );
  });

  test('startup refuses a missing, short, placeholder, or reused JWT_SECRET', async () => {
    const bad = [
      '',
      'short',
      'replace-with-another-random-secret-at-least-32-characters',
      environment.SESSION_SECRET,
    ];
    for (const secret of bad) {
      const child = spawn(process.execPath, ['dist/main.js'], {
        env: { ...environment, PORT: '0', JWT_SECRET: secret },
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      });
      let output = '';
      child.stderr?.on('data', (chunk) => (output += chunk));
      const [code] = await once(child, 'exit');
      assert.notEqual(code, 0, `secret "${secret.slice(0, 12)}" must stop startup`);
      assert.match(output, /JWT_SECRET/);
    }
  });
});
