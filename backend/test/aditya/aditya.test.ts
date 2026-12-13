import assert from 'node:assert/strict';
import { afterEach, beforeEach, test, vi } from 'vitest';
import { AdminController } from '../../src/admin/admin.controller';
import { AuthRequest } from '../../src/auth/access';
import { DatabaseService } from '../../src/database/database.service';
import { DashboardController } from '../../src/dashboard/dashboard.controller';
import { OrdersService } from '../../src/orders/orders.service';
import { ReviewsController } from '../../src/reviews/reviews.controller';
import { ServicesService } from '../../src/services/services.service';
import { UsersService } from '../../src/users/users.service';

const environment = { ...process.env };

beforeEach(() => {
  process.env.GEMINI_API_KEY = 'test-only';
  delete process.env.GEMINI_MODEL;
});

afterEach(() => {
  vi.restoreAllMocks();
  process.env = { ...environment };
});

test('Gemini summarizes service reviews using env configuration', async () => {
  const database = {
    service: {
      findFirst: vi.fn().mockResolvedValue({ id: 'svc-1', title: 'Desain Logo Minimalis' }),
    },
    review: {
      findMany: vi.fn().mockResolvedValue([
        { rating: 5, comment: 'Pengerjaan cepat dan hasil rapi.' },
        { rating: 4, comment: 'Komunikasi ramah, revisi sesuai brief.' },
      ]),
    },
  } as unknown as DatabaseService;

  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, options) => {
    assert.equal(
      url,
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent',
    );
    const headers = new Headers(options?.headers);
    assert.equal(headers.get('x-goog-api-key'), 'test-only');
    const request = JSON.parse(String(options?.body));
    assert.equal(request.generationConfig.responseMimeType, 'application/json');
    return Response.json({
      candidates: [
        {
          finishReason: 'STOP',
          content: {
            parts: [
              {
                text: JSON.stringify({
                  summary: 'Pelanggan menilai pengerjaan cepat, rapi, dan komunikasinya ramah.',
                }),
              },
            ],
          },
        },
      ],
    });
  });

  const controller = new ReviewsController(database);
  const result = await controller.summary('svc-1');
  assert.deepEqual(result, {
    serviceId: 'svc-1',
    reviewCount: 2,
    summary: 'Pelanggan menilai pengerjaan cepat, rapi, dan komunikasinya ramah.',
  });
});

test('review summary returns fallback message without calling Gemini when no reviews exist', async () => {
  const database = {
    service: { findFirst: vi.fn().mockResolvedValue({ id: 'svc-1', title: 'Desain Logo' }) },
    review: { findMany: vi.fn().mockResolvedValue([]) },
  } as unknown as DatabaseService;
  const fetchSpy = vi.spyOn(globalThis, 'fetch');
  const controller = new ReviewsController(database);
  const result = await controller.summary('svc-1');
  assert.equal(result.reviewCount, 0);
  assert.equal(fetchSpy.mock.calls.length, 0);
});

test('review summary rejects with 503 when GEMINI_API_KEY is missing', async () => {
  delete process.env.GEMINI_API_KEY;
  const database = {
    service: { findFirst: vi.fn().mockResolvedValue({ id: 'svc-1', title: 'Desain Logo' }) },
    review: { findMany: vi.fn().mockResolvedValue([{ rating: 5, comment: 'Mantap sekali.' }]) },
  } as unknown as DatabaseService;
  const fetchSpy = vi.spyOn(globalThis, 'fetch');
  const controller = new ReviewsController(database);
  await assert.rejects(controller.summary('svc-1'), { status: 503 });
  assert.equal(fetchSpy.mock.calls.length, 0);
});

test('review summary rejects with 502 when Gemini returns invalid text', async () => {
  const database = {
    service: { findFirst: vi.fn().mockResolvedValue({ id: 'svc-1', title: 'Desain Logo' }) },
    review: { findMany: vi.fn().mockResolvedValue([{ rating: 5, comment: 'Mantap sekali.' }]) },
  } as unknown as DatabaseService;
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(
    Response.json({
      candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '{"summary":"ok"}' }] } }],
    }),
  );
  const controller = new ReviewsController(database);
  await assert.rejects(controller.summary('svc-1'), { status: 502 });
});

test('review summary rejects with 503 on Gemini quota error', async () => {
  const database = {
    service: { findFirst: vi.fn().mockResolvedValue({ id: 'svc-1', title: 'Desain Logo' }) },
    review: { findMany: vi.fn().mockResolvedValue([{ rating: 5, comment: 'Mantap sekali.' }]) },
  } as unknown as DatabaseService;
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('', { status: 429 }));
  const controller = new ReviewsController(database);
  await assert.rejects(controller.summary('svc-1'), { status: 503 });
});

test('ReviewsController blocks reviewing own service', async () => {
  const tx = {
    service: {
      findFirst: vi.fn().mockResolvedValue({ id: 'svc-1', ownerId: 'user-1', title: 'Jasa' }),
    },
  };
  const database = {
    transaction: async (callback: (transaction: typeof tx) => Promise<unknown>) => callback(tx),
  } as unknown as DatabaseService;
  const controller = new ReviewsController(database);
  const request = { user: { id: 'user-1' } } as AuthRequest;
  await assert.rejects(controller.create('svc-1', { rating: 5, comment: 'Bagus' }, request), {
    status: 400,
  });
});

test('DashboardController computes provider revenue, counts, and rating distribution', async () => {
  const database = {
    service: { findMany: vi.fn().mockResolvedValue([]) },
    order: {
      findMany: vi.fn().mockResolvedValue([
        { serviceId: 'svc-1', status: 'selesai', price: 150000 },
        { serviceId: 'svc-1', status: 'direfund', price: 100000 },
        { serviceId: 'svc-1', status: 'dibatalkan', price: 50000 },
      ]),
    },
    review: {
      findMany: vi.fn().mockResolvedValue([
        {
          id: 'rev-1',
          rating: 5,
          comment: 'Bagus',
          user: {
            id: 'u-1',
            name: 'Budi',
            email: 'budi@example.com',
            role: 'pencari',
            deletedAt: null,
          },
        },
        {
          id: 'rev-2',
          rating: 3,
          comment: 'Cukup',
          user: {
            id: 'u-2',
            name: 'Sari',
            email: 'sari@example.com',
            role: 'pencari',
            deletedAt: null,
          },
        },
      ]),
    },
    $transaction: async (queries: Promise<unknown>[]) => Promise.all(queries),
  } as unknown as DatabaseService;

  const controller = new DashboardController(database);
  const result = await controller.provider({
    user: { id: 'prov-1', balance: 300000 },
  } as AuthRequest);
  assert.equal(result.balance, 300000);
  assert.equal(result.purchaseCount, 2);
  assert.equal(result.completedCount, 1);
  assert.equal(result.refundCount, 1);
  assert.equal(result.revenue, 150000);
  assert.equal(result.rating, 4);
  assert.equal(result.reviewCount, 2);
});

test('AdminController rejects invalid log date filter', async () => {
  const controller = new AdminController(
    {} as UsersService,
    {} as ServicesService,
    {} as OrdersService,
    {} as DatabaseService,
  );
  await assert.rejects(controller.logs({ from: '2026-99-99', page: 1, pageSize: 10 }), {
    status: 400,
  });
});
