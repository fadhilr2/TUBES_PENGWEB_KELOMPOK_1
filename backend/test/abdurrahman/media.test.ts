import 'dotenv/config';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, test } from 'vitest';
import { seed } from '../../prisma/seed';

const origin = 'http://localhost:5173';
const originalEnv = { ...process.env };
const uploadLimit = 25;

let app: INestApplication;
let database: PrismaClient;
let rootUrl = '';
let tempDir = '';

class MediaClient {
  cookies = new Map<string, string>();

  private cookieHeader() {
    return [...this.cookies].map(([key, value]) => `${key}=${value}`).join('; ');
  }

  private storeCookies(response: Response) {
    for (const cookie of response.headers.getSetCookie()) {
      const pair = cookie.split(';')[0];
      const index = pair.indexOf('=');
      if (index > 0) {
        this.cookies.set(pair.slice(0, index), pair.slice(index + 1));
      }
    }
  }

  async json(path: string, method = 'GET', body?: unknown, extra: Record<string, string> = {}) {
    const response = await fetch(`${rootUrl}/api/v1${path}`, {
      method,
      headers: {
        Origin: origin,
        Cookie: this.cookieHeader(),
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...extra,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    this.storeCookies(response);
    return {
      status: response.status,
      headers: response.headers,
      body: response.status === 204 ? null : await response.json(),
    };
  }

  async mutate(path: string, method: string, body?: unknown) {
    const csrf = await this.json('/auth/csrf');
    assert.equal(csrf.status, 200);
    return this.json(path, method, body, { 'X-CSRF-Token': csrf.body.data.token });
  }

  async login(email = 'rizky@example.com') {
    const result = await this.mutate('/auth/login', 'POST', { email, password: 'demo123' });
    assert.equal(result.status, 200, JSON.stringify(result.body));
    return result.body.data;
  }

  async upload(formData: FormData, useCsrf = true) {
    const headers: Record<string, string> = {
      Origin: origin,
    };
    if (useCsrf) {
      const csrf = await this.json('/auth/csrf');
      assert.equal(csrf.status, 200);
      headers['X-CSRF-Token'] = csrf.body.data.token;
    }
    headers.Cookie = this.cookieHeader();
    const response = await fetch(`${rootUrl}/api/v1/media/images`, {
      method: 'POST',
      headers,
      body: formData,
    });
    this.storeCookies(response);
    return {
      status: response.status,
      headers: response.headers,
      body: await response.json(),
    };
  }
}

beforeAll(async () => {
  const testUrl = originalEnv.TEST_DATABASE_URL || '';
  const target = new URL(testUrl);
  assert(['localhost', '127.0.0.1', '[::1]'].includes(target.hostname));
  assert.equal(target.pathname, '/sewaskill_test');
  assert.notEqual(testUrl, originalEnv.DATABASE_URL);

  tempDir = await mkdtemp(join(tmpdir(), 'sewaskill-media-int-'));
  process.env.DATABASE_URL = testUrl;
  process.env.DIRECT_URL = testUrl;
  process.env.NODE_ENV = 'test';
  process.env.SESSION_SECRET = 'test-only-session-secret-with-more-than-32-characters';
  process.env.JWT_SECRET = 'test-only-jwt-secret-that-is-different-from-the-session-one';
  process.env.UPLOAD_LIMIT = String(uploadLimit);
  process.env.STORAGE_DIR = tempDir;

  execFileSync(process.execPath, ['../node_modules/prisma/build/index.js', 'migrate', 'deploy'], {
    env: process.env,
    stdio: 'pipe',
  });
  database = new PrismaClient({ datasourceUrl: testUrl });
  await database.$executeRawUnsafe(
    'TRUNCATE "Media", "RevokedToken", "BalanceEntry", "ActivityLog", "RecentView", "Favorite", "Review", "Order", "ServicePackage", "Service", "User", "session" CASCADE',
  );
  await seed(database);

  const { createApp } = await import('../../src/main');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  const address = app.getHttpServer().address() as { port: number };
  rootUrl = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  await app?.close();
  await database?.$disconnect();
  process.env = { ...originalEnv };
  if (tempDir) {
    await rm(tempDir, { recursive: true, force: true });
  }
});

describe('/api/v1/media/images REST, DTO, and Prisma CRUD integration tests', () => {
  test('enforces auth, CSRF, DTO validation, Prisma CRUD, conflict guard, and rate limit', async () => {
    let mediaRequestCount = 0;
    const validPng = await sharp({
      create: {
        width: 32,
        height: 32,
        channels: 3,
        background: { r: 36, g: 85, b: 244 },
      },
    })
      .png()
      .toBuffer();

    const anonymous = new MediaClient();
    const anonForm = new FormData();
    anonForm.append(
      'file',
      new Blob([new Uint8Array(validPng)], { type: 'image/png' }),
      'test.png',
    );
    mediaRequestCount++;
    assert.equal((await anonymous.upload(anonForm, true)).status, 401);
    mediaRequestCount++;
    assert.equal((await anonymous.json('/media/images')).status, 401);

    const provider = new MediaClient();
    await provider.login('rizky@example.com');
    const buyer = new MediaClient();
    await buyer.login('deva@example.com');
    const admin = new MediaClient();
    await admin.login('admin@example.com');

    const noCsrfForm = new FormData();
    noCsrfForm.append(
      'file',
      new Blob([new Uint8Array(validPng)], { type: 'image/png' }),
      'test.png',
    );
    mediaRequestCount++;
    const noCsrf = await provider.upload(noCsrfForm, false);
    assert.equal(noCsrf.status, 403);
    assert.equal(noCsrf.body.error.code, 'CSRF_REJECTED');

    const wrongFieldForm = new FormData();
    wrongFieldForm.append(
      'avatar',
      new Blob([new Uint8Array(validPng)], { type: 'image/png' }),
      'test.png',
    );
    mediaRequestCount++;
    const wrongField = await provider.upload(wrongFieldForm);
    assert.equal(wrongField.status, 400);
    assert.equal(wrongField.body.error.code, 'INVALID_UPLOAD');

    mediaRequestCount++;
    const missingFile = await provider.upload(new FormData());
    assert.equal(missingFile.status, 400);
    assert.equal(missingFile.body.error.code, 'MISSING_FILE');

    const textForm = new FormData();
    textForm.append('file', new Blob(['bukan-gambar'], { type: 'text/plain' }), 'bad.txt');
    mediaRequestCount++;
    const invalidImage = await provider.upload(textForm);
    assert.equal(invalidImage.status, 400);
    assert.equal(invalidImage.body.error.code, 'INVALID_IMAGE');

    const gifBytes = Buffer.from(
      'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
      'base64',
    );
    const gifForm = new FormData();
    gifForm.append('file', new Blob([new Uint8Array(gifBytes)], { type: 'image/gif' }), 'anim.gif');
    mediaRequestCount++;
    const unsupportedFormat = await provider.upload(gifForm);
    assert.equal(unsupportedFormat.status, 400);
    assert.equal(unsupportedFormat.body.error.code, 'UNSUPPORTED_IMAGE_FORMAT');

    const oversized = Buffer.alloc(5 * 1024 * 1024 + 16, 1);
    const largeForm = new FormData();
    largeForm.append(
      'file',
      new Blob([new Uint8Array(oversized)], { type: 'image/png' }),
      'big.png',
    );
    mediaRequestCount++;
    const tooLarge = await provider.upload(largeForm);
    assert.equal(tooLarge.status, 413);
    assert.equal(tooLarge.body.error.code, 'FILE_TOO_LARGE');

    const invalidDtoForm = new FormData();
    invalidDtoForm.append(
      'file',
      new Blob([new Uint8Array(validPng)], { type: 'image/png' }),
      'cover.png',
    );
    invalidDtoForm.append('altText', 'a'.repeat(201));
    mediaRequestCount++;
    const invalidAlt = await provider.upload(invalidDtoForm);
    assert.equal(invalidAlt.status, 400);

    const validForm = new FormData();
    validForm.append(
      'file',
      new Blob([new Uint8Array(validPng)], { type: 'image/png' }),
      'cover.png',
    );
    validForm.append('altText', '  Cover desain logo  ');
    mediaRequestCount++;
    const uploaded = await provider.upload(validForm);
    assert.equal(uploaded.status, 201, JSON.stringify(uploaded.body));
    const created = uploaded.body.data;
    assert.equal(typeof created.id, 'string');
    assert.equal(created.altText, 'Cover desain logo');
    assert.match(created.url, /^\/uploads\/[0-9a-f-]+\.webp$/);
    assert.equal(created.mimeType, 'image/webp');
    assert(created.size > 0);

    const dbRow = await database.media.findUniqueOrThrow({ where: { id: created.id } });
    assert.equal(dbRow.url, created.url);
    assert.equal(dbRow.altText, 'Cover desain logo');

    const served = await fetch(`${rootUrl}${created.url}`);
    assert.equal(served.status, 200);
    assert.equal(served.headers.get('content-type'), 'image/webp');
    assert.equal(served.headers.get('x-content-type-options'), 'nosniff');

    mediaRequestCount++;
    const providerList = await provider.json('/media/images?q=cover');
    assert.equal(providerList.status, 200);
    assert.equal(providerList.body.meta.total, 1);
    assert.equal(providerList.body.data[0].id, created.id);

    mediaRequestCount++;
    const buyerList = await buyer.json('/media/images');
    assert.equal(buyerList.status, 200);
    assert.equal(buyerList.body.meta.total, 0);

    mediaRequestCount++;
    assert.equal((await buyer.json(`/media/images/${created.id}`)).status, 404);
    mediaRequestCount++;
    assert.equal((await admin.json(`/media/images/${created.id}`)).status, 200);

    mediaRequestCount++;
    assert.equal(
      (await provider.mutate(`/media/images/${created.id}`, 'PATCH', { extra: true })).status,
      400,
    );
    mediaRequestCount++;
    const updated = await provider.mutate(`/media/images/${created.id}`, 'PATCH', {
      altText: '  Cover diperbarui  ',
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.body.data.altText, 'Cover diperbarui');

    const createdService = await provider.mutate('/services', 'POST', {
      title: 'Jasa dengan gambar',
      category: 'desain',
      description: 'Deskripsi jasa untuk uji referensi media.',
      days: 2,
      image: created.url,
      packages: [{ name: 'Dasar', description: 'Paket dasar', price: 50000 }],
    });
    assert.equal(createdService.status, 201);

    mediaRequestCount++;
    const deleteBlocked = await provider.mutate(`/media/images/${created.id}`, 'DELETE');
    assert.equal(deleteBlocked.status, 409);

    assert.equal(
      (await provider.mutate(`/services/${createdService.body.data.id}`, 'DELETE')).status,
      204,
    );

    mediaRequestCount++;
    const deleted = await provider.mutate(`/media/images/${created.id}`, 'DELETE');
    assert.equal(deleted.status, 204);

    const softDeletedRow = await database.media.findUniqueOrThrow({ where: { id: created.id } });
    assert.notEqual(softDeletedRow.deletedAt, null);

    mediaRequestCount++;
    assert.equal((await provider.json(`/media/images/${created.id}`)).status, 404);
    assert.equal((await fetch(`${rootUrl}${created.url}`)).status, 404);

    while (mediaRequestCount < uploadLimit) {
      mediaRequestCount++;
      assert.equal((await provider.json('/media/images')).status, 200);
    }

    const throttledForm = new FormData();
    throttledForm.append(
      'file',
      new Blob([new Uint8Array(validPng)], { type: 'image/png' }),
      'limit.png',
    );
    const limited = await provider.upload(throttledForm);
    assert.equal(limited.status, 429);
    assert.equal(limited.body.error.code, 'RATE_LIMIT');
    assert.equal(typeof limited.body.requestId, 'string');
  });
});
