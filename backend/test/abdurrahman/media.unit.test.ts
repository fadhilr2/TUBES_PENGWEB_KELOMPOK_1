import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import sharp from 'sharp';
import {
  ArgumentsHost,
  BadRequestException,
  HttpException,
  PayloadTooLargeException,
} from '@nestjs/common';
import { User } from '@prisma/client';
import { afterEach, beforeEach, describe, test, vi } from 'vitest';
import { MediaController, MediaUploadExceptionFilter } from '../../src/media/media.controller';
import { MediaService, storageDirectory } from '../../src/media/media.service';
import { DatabaseService } from '../../src/database/database.service';
import { AuthRequest } from '../../src/auth/access';

function makeFile(buffer: Buffer, mimetype = 'image/png'): Express.Multer.File {
  return {
    fieldname: 'file',
    originalname: 'test.png',
    encoding: '7bit',
    mimetype,
    size: buffer.length,
    buffer,
  } as Express.Multer.File;
}

function makeUser(id = 'user-1', role: User['role'] = 'penyedia'): User {
  return {
    id,
    name: 'Rizky',
    email: 'rizky@example.com',
    passwordHash: 'hash',
    role,
    status: 'aktif',
    location: 'Bandung',
    balance: 500000n,
    avatar: '',
    latitude: null,
    longitude: null,
    skills: '',
    experience: '',
    sessionVersion: 0,
    createdAt: new Date('2026-11-01T00:00:00Z'),
    updatedAt: new Date('2026-11-01T00:00:00Z'),
    deletedAt: null,
  };
}

function makeHost(path = '/api/v1/media/images', requestId = 'req-test-1') {
  let statusCode = 0;
  let jsonBody: unknown;
  const response = {
    getHeader(name: string) {
      return name.toLowerCase() === 'x-request-id' ? requestId : undefined;
    },
    status(code: number) {
      statusCode = code;
      return response;
    },
    json(payload: unknown) {
      jsonBody = payload;
      return response;
    },
  };
  const host = {
    switchToHttp: () => ({
      getResponse: () => response,
      getRequest: () => ({ path }),
    }),
  } as unknown as ArgumentsHost;
  return {
    host,
    result: () => ({ statusCode, body: jsonBody as Record<string, any> }),
  };
}

function createMockDatabase() {
  const tx = {
    media: {
      create: vi.fn(),
      findFirst: vi.fn(),
      update: vi.fn(),
    },
    service: { count: vi.fn().mockResolvedValue(0) },
    user: { count: vi.fn().mockResolvedValue(0) },
    activityLog: { create: vi.fn().mockResolvedValue({}) },
  };
  const database = {
    media: {
      findMany: vi.fn().mockResolvedValue([]),
      count: vi.fn().mockResolvedValue(0),
      findFirst: vi.fn().mockResolvedValue(null),
    },
    $transaction: vi.fn(async (operations: Array<Promise<unknown>>) => Promise.all(operations)),
    transaction: vi.fn(async (work: (transaction: typeof tx) => Promise<unknown>) => work(tx)),
    tx,
  };
  return database;
}

describe('MediaService & MediaController unit tests', () => {
  const originalStorageDir = process.env.STORAGE_DIR;
  let tempDir = '';
  let database: ReturnType<typeof createMockDatabase>;
  let service: MediaService;
  let controller: MediaController;

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'sewaskill-media-unit-'));
    process.env.STORAGE_DIR = tempDir;
    database = createMockDatabase();
    service = new MediaService(database as unknown as DatabaseService);
    controller = new MediaController(service);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    if (originalStorageDir === undefined) {
      delete process.env.STORAGE_DIR;
    } else {
      process.env.STORAGE_DIR = originalStorageDir;
    }
    if (tempDir) {
      await rm(tempDir, { recursive: true, force: true });
      tempDir = '';
    }
  });

  test('storageDirectory uses default path when STORAGE_DIR is unset', () => {
    delete process.env.STORAGE_DIR;
    assert.equal(storageDirectory(), resolve('storage/uploads'));
  });

  test('create rejects missing or empty files with MISSING_FILE', async () => {
    const request = { user: makeUser() } as AuthRequest;
    await assert.rejects(controller.upload(undefined, {}, request), (error: HttpException) => {
      assert.equal(error.getStatus(), 400);
      assert.deepEqual(error.getResponse(), {
        code: 'MISSING_FILE',
        message: 'Pilih gambar JPEG, PNG, atau WebP, maksimal 5 MB.',
      });
      return true;
    });

    await assert.rejects(
      controller.upload(makeFile(Buffer.alloc(0)), {}, request),
      (error: HttpException) => {
        assert.equal(error.getStatus(), 400);
        assert.deepEqual(error.getResponse(), {
          code: 'MISSING_FILE',
          message: 'Pilih gambar JPEG, PNG, atau WebP, maksimal 5 MB.',
        });
        return true;
      },
    );
  });

  test('create rejects non-image buffers with INVALID_IMAGE', async () => {
    await assert.rejects(
      service.create('user-1', makeFile(Buffer.from('bukan-gambar-valid'))),
      (error: HttpException) => {
        assert.equal(error.getStatus(), 400);
        assert.deepEqual(error.getResponse(), {
          code: 'INVALID_IMAGE',
          message: 'Gambar tidak valid. Gunakan JPEG, PNG, atau WebP maksimal 25 megapiksel.',
        });
        return true;
      },
    );
  });

  test('create preserves UNSUPPORTED_IMAGE_FORMAT for GIF buffers', async () => {
    const gifBuffer = Buffer.from(
      'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
      'base64',
    );
    await assert.rejects(
      service.create('user-1', makeFile(gifBuffer, 'image/gif')),
      (error: HttpException) => {
        assert.equal(error.getStatus(), 400);
        assert.deepEqual(error.getResponse(), {
          code: 'UNSUPPORTED_IMAGE_FORMAT',
          message: 'Format gambar harus JPEG, PNG, atau WebP.',
        });
        return true;
      },
    );
  });

  test('create converts PNG to WebP, saves file, and persists Media record in Prisma', async () => {
    const pngBuffer = await sharp({
      create: {
        width: 2000,
        height: 1000,
        channels: 3,
        background: { r: 36, g: 85, b: 244 },
      },
    })
      .png()
      .toBuffer();

    database.tx.media.create.mockImplementation(async ({ data }) => ({
      id: 'media-1',
      ...data,
      createdAt: new Date('2026-12-13T00:00:00Z'),
      updatedAt: new Date('2026-12-13T00:00:00Z'),
      deletedAt: null,
    }));

    const request = { user: makeUser('user-1') } as AuthRequest;
    const result = await controller.upload(
      makeFile(pngBuffer),
      { altText: 'Logo utama' },
      request,
    );

    assert.equal(result.id, 'media-1');
    assert.equal(result.ownerId, 'user-1');
    assert.equal(result.altText, 'Logo utama');
    assert.equal(result.mimeType, 'image/webp');
    assert.match(result.url, /^\/uploads\/[0-9a-f-]+\.webp$/);
    assert.equal(database.tx.activityLog.create.mock.calls.length, 1);

    const stored = await readFile(join(tempDir, result.filename));
    assert.equal(stored.length, result.size);
    const metadata = await sharp(stored).metadata();
    assert.equal(metadata.format, 'webp');
    assert.equal(metadata.width, 1600);
    assert.equal(metadata.height, 800);
  });

  test('create removes written file if Prisma transaction fails', async () => {
    const pngBuffer = await sharp({
      create: { width: 10, height: 10, channels: 3, background: { r: 0, g: 0, b: 0 } },
    })
      .png()
      .toBuffer();

    let savedFilename = '';
    database.tx.media.create.mockImplementation(async ({ data }) => {
      savedFilename = data.filename;
      throw new Error('DB down');
    });

    await assert.rejects(service.create('user-1', makeFile(pngBuffer)), { message: 'DB down' });
    assert(savedFilename);
    assert.equal(existsSync(join(tempDir, savedFilename)), false);
  });

  test('create returns STORAGE_ERROR when storage directory cannot be written', async () => {
    const blockedPath = join(tempDir, 'blocked');
    await writeFile(blockedPath, 'not-a-directory');
    process.env.STORAGE_DIR = blockedPath;

    const pngBuffer = await sharp({
      create: { width: 10, height: 10, channels: 3, background: { r: 0, g: 0, b: 0 } },
    })
      .png()
      .toBuffer();

    await assert.rejects(service.create('user-1', makeFile(pngBuffer)), (error: HttpException) => {
      assert.equal(error.getStatus(), 500);
      assert.deepEqual(error.getResponse(), {
        code: 'STORAGE_ERROR',
        message: 'Gagal menyimpan file gambar. Coba lagi.',
      });
      return true;
    });
  });

  test('list filters by ownerId for non-admin and skips ownerId filter for admin', async () => {
    const now = new Date();
    database.media.findMany.mockResolvedValue([
      {
        id: 'm1',
        ownerId: 'u1',
        filename: 'a.webp',
        url: '/uploads/a.webp',
        mimeType: 'image/webp',
        size: 100,
        altText: 'Banner',
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
    ]);
    database.media.count.mockResolvedValue(1);

    const providerResult = await controller.list(
      { page: 1, pageSize: 20, q: 'ban' },
      { user: makeUser('u1', 'penyedia') } as AuthRequest,
    );
    assert.equal(providerResult.meta.total, 1);
    assert.equal(providerResult.data[0].id, 'm1');
    const providerWhere = database.media.findMany.mock.calls[0][0].where;
    assert.equal(providerWhere.ownerId, 'u1');
    assert.equal(providerWhere.OR.length, 2);

    await controller.list(
      { page: 1, pageSize: 10 },
      { user: makeUser('admin-1', 'admin') } as AuthRequest,
    );
    const adminWhere = database.media.findMany.mock.calls[1][0].where;
    assert.equal(adminWhere.ownerId, undefined);
  });

  test('detail and update throw 404 when record is missing and update returns edited DTO', async () => {
    const request = { user: makeUser('u1') } as AuthRequest;
    await assert.rejects(controller.detail('missing-id', request), { status: 404 });
    await assert.rejects(controller.update('missing-id', { altText: 'Baru' }, request), {
      status: 404,
    });

    const now = new Date();
    database.tx.media.findFirst.mockResolvedValue({
      id: 'm1',
      ownerId: 'u1',
      filename: 'a.webp',
      url: '/uploads/a.webp',
      mimeType: 'image/webp',
      size: 100,
      altText: 'Lama',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });
    database.tx.media.update.mockResolvedValue({
      id: 'm1',
      ownerId: 'u1',
      filename: 'a.webp',
      url: '/uploads/a.webp',
      mimeType: 'image/webp',
      size: 100,
      altText: 'Baru',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });

    const updated = await controller.update('m1', { altText: 'Baru' }, request);
    assert.equal(updated.altText, 'Baru');
    assert.equal(database.tx.activityLog.create.mock.calls.length, 1);
  });

  test('remove rejects referenced images with 409 and soft-deletes unused images', async () => {
    const now = new Date();
    const record = {
      id: 'm1',
      ownerId: 'u1',
      filename: 'used.webp',
      url: '/uploads/used.webp',
      mimeType: 'image/webp',
      size: 100,
      altText: '',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };
    const filePath = join(tempDir, record.filename);
    await writeFile(filePath, 'webp-bytes');

    database.tx.media.findFirst.mockResolvedValue(record);
    database.tx.service.count.mockResolvedValue(1);
    const request = { user: makeUser('u1') } as AuthRequest;

    await assert.rejects(controller.remove('m1', request), (error: HttpException) => {
      assert.equal(error.getStatus(), 409);
      return true;
    });
    assert.equal(existsSync(filePath), true);

    database.tx.service.count.mockResolvedValue(0);
    database.tx.user.count.mockResolvedValue(0);
    database.tx.media.update.mockResolvedValue({ ...record, deletedAt: new Date() });

    await controller.remove('m1', request);
    assert.equal(existsSync(filePath), false);
    assert.equal(database.tx.media.update.mock.calls.length, 1);
  });
});

describe('MediaUploadExceptionFilter unit tests', () => {
  const filter = new MediaUploadExceptionFilter();

  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('maps PayloadTooLargeException to 413 FILE_TOO_LARGE', () => {
    const { host, result } = makeHost();
    filter.catch(new PayloadTooLargeException('File too large'), host);
    assert.deepEqual(result(), {
      statusCode: 413,
      body: {
        error: {
          code: 'FILE_TOO_LARGE',
          message: 'Ukuran gambar maksimal 5 MB.',
          fields: {},
        },
        requestId: 'req-test-1',
      },
    });
  });

  test('maps Multer BadRequestException and ValidationPipe array errors properly', () => {
    const cases: Array<[string, string]> = [
      ['Unexpected field', 'Nama field unggahan harus "file".'],
      ['Too many files', 'Hanya boleh mengunggah 1 gambar per permintaan.'],
      ['Too many fields', 'Permintaan hanya boleh berisi field file dan altText.'],
      ['Too many parts', 'Permintaan hanya boleh berisi field file dan altText.'],
      ['Other multer error', 'Permintaan unggah gambar tidak valid.'],
    ];

    for (const [rawMessage, expectedMessage] of cases) {
      const { host, result } = makeHost();
      filter.catch(new BadRequestException(rawMessage), host);
      assert.deepEqual(result(), {
        statusCode: 400,
        body: {
          error: {
            code: 'INVALID_UPLOAD',
            message: expectedMessage,
            fields: {},
          },
          requestId: 'req-test-1',
        },
      });
    }

    const dtoHost = makeHost();
    filter.catch(new BadRequestException(['altText must be shorter']), dtoHost.host);
    assert.deepEqual(dtoHost.result(), {
      statusCode: 400,
      body: {
        error: {
          code: 'INVALID_REQUEST',
          message: 'Periksa data yang dikirim.',
          fields: ['altText must be shorter'],
        },
        requestId: 'req-test-1',
      },
    });
  });

  test('preserves HttpException code, message, and validation fields', () => {
    const authHost = makeHost('/api/v1/media/images', 'req-test-2');
    filter.catch(new HttpException('Masuk terlebih dahulu.', 401), authHost.host);
    assert.deepEqual(authHost.result(), {
      statusCode: 401,
      body: {
        error: {
          code: 'UNAUTHENTICATED',
          message: 'Masuk terlebih dahulu.',
          fields: {},
        },
        requestId: 'req-test-2',
      },
    });
  });

  test('maps multipart boundary errors to 400 INVALID_UPLOAD and unknown errors to 500', () => {
    const { host, result } = makeHost();
    filter.catch(new Error('Multipart: Boundary not found'), host);
    assert.equal(result().statusCode, 400);
    assert.equal(result().body.error.code, 'INVALID_UPLOAD');

    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const errHost = makeHost();
    filter.catch(new TypeError('unexpected failure'), errHost.host);
    assert.equal(consoleSpy.mock.calls.length, 1);
    assert.equal(errHost.result().statusCode, 500);
    assert.equal(errHost.result().body.error.code, 'INTERNAL_ERROR');
  });
});
