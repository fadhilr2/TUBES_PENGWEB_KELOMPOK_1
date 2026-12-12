import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { HttpException } from '@nestjs/common';
import { PaymentsService } from '../src/payments/payments.service';

const SERVER_KEY = 'SB-Mid-server-unit-test-key';
const PAYMENT_ID = 'payment-1';
const ORDER_ID = 'ORDER-1';

type Row = Record<string, unknown>;

function makeDatabase() {
  const state = {
    payment: {
      id: PAYMENT_ID,
      orderId: ORDER_ID,
      amount: 105000,
      token: '',
      redirectUrl: '',
      status: 'creating',
      paidAt: null as Date | null,
    } as Row,
    order: {
      id: ORDER_ID,
      buyerId: 'buyer-1',
      sellerId: 'seller-1',
      serviceId: 'service-1',
      packageId: 'package-1',
      serviceTitle: 'Desain Logo',
      buyerName: 'Deva',
      email: 'deva@example.com',
      whatsapp: '081234567890',
      price: 100000,
      fee: 5000,
      total: 105000,
      status: 'menunggu_pembayaran',
    } as Row,
    entries: [] as Row[],
    logs: [] as Row[],
  };
  const database = {
    state,
    midtransPayment: {
      findUnique: async () => state.payment,
      findUniqueOrThrow: async () => state.payment,
      findFirst: async () => state.payment,
      create: async () => state.payment,
      update: async ({ data }: { data: Row }) => Object.assign(state.payment, data),
    },
    order: {
      findFirst: async () => state.order,
      findUnique: async () => state.order,
      findUniqueOrThrow: async () => state.order,
      update: async ({ data }: { data: Row }) => Object.assign(state.order, data),
    },
    balanceEntry: {
      create: async ({ data }: { data: Row }) => state.entries.push(data),
    },
    activityLog: {
      create: async ({ data }: { data: Row }) => state.logs.push(data),
    },
    transaction: async <T>(work: (transaction: unknown) => Promise<T>) => work(database),
  };
  return database;
}

type Call = { url: string; init: RequestInit };

const originalFetch = globalThis.fetch;
const originalEnvironment = { ...process.env };
let calls: Call[];
let reply: (url: string) => { status?: number; body: unknown };

function installFetch() {
  calls = [];
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const address = String(url);
    calls.push({ url: address, init: init || {} });
    const result = reply(address);
    return new Response(JSON.stringify(result.body), {
      status: result.status || 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;
}

function signature(orderId: string, statusCode: string, amount: string) {
  return createHash('sha512').update(`${orderId}${statusCode}${amount}${SERVER_KEY}`).digest('hex');
}

function notificationBody(overrides: Row = {}) {
  return {
    order_id: PAYMENT_ID,
    status_code: '200',
    gross_amount: '105000.00',
    signature_key: signature(PAYMENT_ID, '200', '105000.00'),
    ...overrides,
  };
}

function statusReply(overrides: Row = {}) {
  return {
    order_id: PAYMENT_ID,
    gross_amount: '105000.00',
    currency: 'IDR',
    transaction_status: 'settlement',
    fraud_status: 'accept',
    ...overrides,
  };
}

async function rejectsWith(promise: Promise<unknown>, status: number, code: string) {
  await assert.rejects(promise, (error: unknown) => {
    assert.ok(error instanceof HttpException, 'harus HttpException');
    assert.equal(error.getStatus(), status);
    assert.equal((error.getResponse() as { code: string }).code, code);
    return true;
  });
}

beforeEach(() => {
  process.env.MIDTRANS_SERVER_KEY = SERVER_KEY;
  process.env.MIDTRANS_IS_PRODUCTION = 'false';
  process.env.FRONTEND_ORIGIN = 'http://localhost:5173,http://127.0.0.1:5173';
  reply = () => ({ body: {} });
  installFetch();
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  process.env = { ...originalEnvironment };
});

test('checkout ditolak 503 bila server key Midtrans belum diisi', async () => {
  process.env.MIDTRANS_SERVER_KEY = '';
  const service = new PaymentsService(makeDatabase() as never);
  await rejectsWith(service.checkout(ORDER_ID, 'buyer-1'), 503, 'PAYMENT_UNAVAILABLE');
  assert.equal(calls.length, 0);
});

test('checkout membuat transaksi Snap di host sandbox dengan callback finish', async () => {
  reply = () => ({
    status: 201,
    body: {
      token: 'snap-token',
      redirect_url: 'https://app.sandbox.midtrans.com/snap/v4/redirection/snap-token',
    },
  });
  const database = makeDatabase();
  const service = new PaymentsService(database as never);
  const result = await service.checkout(ORDER_ID, 'buyer-1');

  assert.deepEqual(result, {
    token: 'snap-token',
    redirectUrl: 'https://app.sandbox.midtrans.com/snap/v4/redirection/snap-token',
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://app.sandbox.midtrans.com/snap/v1/transactions');
  const headers = calls[0].init.headers as Record<string, string>;
  assert.equal(headers.Authorization, `Basic ${Buffer.from(SERVER_KEY + ':').toString('base64')}`);
  const sent = JSON.parse(String(calls[0].init.body));
  assert.equal(sent.transaction_details.order_id, PAYMENT_ID);
  assert.equal(sent.transaction_details.gross_amount, 105000);
  assert.equal(sent.callbacks.finish, 'http://localhost:5173/pembayaran/ORDER-1');
  const itemTotal = sent.item_details.reduce(
    (sum: number, item: { price: number; quantity: number }) => sum + item.price * item.quantity,
    0,
  );
  assert.equal(itemTotal, sent.transaction_details.gross_amount);
  assert.equal(database.state.payment.token, 'snap-token');
});

test('checkout memakai ulang token yang sudah ada tanpa memanggil Midtrans lagi', async () => {
  const database = makeDatabase();
  Object.assign(database.state.payment, {
    token: 'existing-token',
    redirectUrl: 'https://app.sandbox.midtrans.com/snap/v4/redirection/existing-token',
    status: 'pending',
  });
  const service = new PaymentsService(database as never);
  const result = await service.checkout(ORDER_ID, 'buyer-1');
  assert.equal(result.token, 'existing-token');
  assert.equal(calls.length, 0);
});

test('checkout menolak pembayaran yang sudah ditutup (expire)', async () => {
  const database = makeDatabase();
  Object.assign(database.state.payment, { token: 'old', status: 'expire' });
  const service = new PaymentsService(database as never);
  await rejectsWith(service.checkout(ORDER_ID, 'buyer-1'), 409, 'STATE_CONFLICT');
});

test('checkout menolak redirect_url yang bukan host sandbox Midtrans', async () => {
  reply = () => ({
    status: 201,
    body: { token: 't', redirect_url: 'https://evil.example.com/pay' },
  });
  const service = new PaymentsService(makeDatabase() as never);
  await rejectsWith(service.checkout(ORDER_ID, 'buyer-1'), 502, 'PAYMENT_PROVIDER_ERROR');
});

test('checkout memetakan penolakan Midtrans menjadi 502', async () => {
  reply = () => ({ status: 401, body: { error_messages: ['Access denied'] } });
  const service = new PaymentsService(makeDatabase() as never);
  await rejectsWith(service.checkout(ORDER_ID, 'buyer-1'), 502, 'PAYMENT_PROVIDER_ERROR');
});

test('checkout menolak pesanan yang tidak lagi menunggu pembayaran', async () => {
  const database = makeDatabase();
  database.state.order.status = 'dibayar';
  const service = new PaymentsService(database as never);
  await rejectsWith(service.checkout(ORDER_ID, 'buyer-1'), 409, 'STATE_CONFLICT');
});

test('notifikasi dengan signature salah ditolak 403 dan tidak menghubungi Midtrans', async () => {
  const service = new PaymentsService(makeDatabase() as never);
  const bad = notificationBody({ signature_key: signature(PAYMENT_ID, '200', '999.00') });
  await rejectsWith(service.notification(bad), 403, 'PAYMENT_SIGNATURE_REJECTED');
  assert.equal(calls.length, 0);
});

test('notifikasi dengan field hilang atau bukan teks ditolak 400', async () => {
  const service = new PaymentsService(makeDatabase() as never);
  await rejectsWith(service.notification({ order_id: PAYMENT_ID }), 400, 'INVALID_REQUEST');
  await rejectsWith(
    service.notification(notificationBody({ gross_amount: 105000 })),
    400,
    'INVALID_REQUEST',
  );
});

test('notifikasi settlement valid mengubah pesanan menjadi dibayar tepat satu kali', async () => {
  reply = () => ({ body: statusReply() });
  const database = makeDatabase();
  const service = new PaymentsService(database as never);

  assert.deepEqual(await service.notification(notificationBody()), { received: true });
  assert.equal(database.state.order.status, 'dibayar');
  assert.equal(database.state.order.paymentResult, 'midtrans');
  assert.equal(database.state.entries.length, 1);
  assert.equal(database.state.logs.length, 1);
  assert.ok(database.state.payment.paidAt instanceof Date);
  assert.equal(calls[0].url, `https://api.sandbox.midtrans.com/v2/${PAYMENT_ID}/status`);

  await service.notification(notificationBody());
  assert.equal(
    database.state.entries.length,
    1,
    'notifikasi ulang tidak boleh menggandakan ledger',
  );
  assert.equal(database.state.logs.length, 1);
});

test('status capture dihitung lunas hanya bila fraud_status accept', async () => {
  reply = () => ({
    body: statusReply({ transaction_status: 'capture', fraud_status: 'challenge' }),
  });
  const challenged = makeDatabase();
  await new PaymentsService(challenged as never).notification(notificationBody());
  assert.equal(challenged.state.order.status, 'menunggu_pembayaran');

  reply = () => ({ body: statusReply({ transaction_status: 'capture', fraud_status: 'accept' }) });
  const accepted = makeDatabase();
  await new PaymentsService(accepted as never).notification(notificationBody());
  assert.equal(accepted.state.order.status, 'dibayar');
});

for (const outcome of ['pending', 'deny', 'cancel', 'expire']) {
  test(`status ${outcome} mencatat status pembayaran tetapi pesanan tetap menunggu pembayaran`, async () => {
    reply = () => ({ body: statusReply({ transaction_status: outcome }) });
    const database = makeDatabase();
    await new PaymentsService(database as never).notification(notificationBody());
    assert.equal(database.state.order.status, 'menunggu_pembayaran');
    assert.equal(database.state.payment.status, outcome);
    assert.equal(database.state.payment.paidAt, null);
    assert.equal(database.state.entries.length, 0);
  });
}

test('nominal atau mata uang dari Midtrans yang tidak cocok ditolak 409', async () => {
  reply = () => ({ body: statusReply({ gross_amount: '1000.00' }) });
  const database = makeDatabase();
  await rejectsWith(
    new PaymentsService(database as never).notification(notificationBody()),
    409,
    'PAYMENT_AMOUNT_MISMATCH',
  );
  assert.equal(database.state.order.status, 'menunggu_pembayaran');

  reply = () => ({ body: statusReply({ currency: 'USD' }) });
  await rejectsWith(
    new PaymentsService(makeDatabase() as never).notification(notificationBody()),
    409,
    'PAYMENT_AMOUNT_MISMATCH',
  );
});

test('sync sebelum pembeli memilih metode bayar (Midtrans 404 di badan respons) dianggap pending', async () => {
  reply = () => ({
    body: { status_code: '404', status_message: "Transaction doesn't exist.", id: 'x' },
  });
  const database = makeDatabase();
  const result = await new PaymentsService(database as never).sync(ORDER_ID, 'buyer-1');
  assert.deepEqual(result, { status: 'menunggu_pembayaran', paymentStatus: 'pending' });
  assert.equal(database.state.order.status, 'menunggu_pembayaran');
  assert.equal(database.state.entries.length, 0);
  assert.equal(database.state.payment.paidAt, null);
});

test('sync memeriksa status ke Midtrans dan melunasi pesanan milik pembeli', async () => {
  reply = () => ({ body: statusReply() });
  const database = makeDatabase();
  const result = await new PaymentsService(database as never).sync(ORDER_ID, 'buyer-1');
  assert.deepEqual(result, { status: 'dibayar', paymentStatus: 'settlement' });
  assert.equal(database.state.order.status, 'dibayar');
});

test('pesanan yang sudah berubah status tidak dilunasi dua kali oleh settlement susulan', async () => {
  reply = () => ({ body: statusReply() });
  const database = makeDatabase();
  database.state.order.status = 'dibatalkan';
  await rejectsWith(
    new PaymentsService(database as never).sync(ORDER_ID, 'buyer-1'),
    409,
    'STATE_CONFLICT',
  );
  assert.equal(database.state.entries.length, 0);
});
