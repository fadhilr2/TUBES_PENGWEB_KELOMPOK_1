import { createHash } from 'node:crypto';
import { PaymentsController } from '../../src/payments/payments.controller';
import { PaymentsService } from '../../src/payments/payments.service';

const serverKey = 'SB-Mid-server-test-key';

function createFakeDatabase() {
  const database: any = {
    order: {
      findFirst: jest.fn(),
      findUniqueOrThrow: jest.fn(),
      update: jest.fn(),
    },
    midtransPayment: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      findUniqueOrThrow: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    balanceEntry: {
      create: jest.fn(),
    },
    activityLog: {
      create: jest.fn(),
    },
  };
  database.transaction = (work: any) => work(database);
  return database;
}

function midtransReplies(body: object) {
  return jest.spyOn(global, 'fetch').mockResolvedValue({
    ok: true,
    json: async () => body,
  } as Response);
}

function unpaidOrder() {
  return {
    id: 'order-1',
    buyerId: 'buyer-1',
    serviceId: 'service-1',
    packageId: 'package-1',
    serviceTitle: 'Desain Logo',
    buyerName: 'Deva',
    email: 'deva@example.com',
    whatsapp: '08123456789',
    status: 'menunggu_pembayaran',
    price: 100000,
    fee: 5000,
    total: 105000,
  };
}

function newPayment() {
  return { id: 'pay-1', orderId: 'order-1', amount: 105000, status: 'pending', token: null };
}

function settledStatus() {
  return {
    status_code: '200',
    order_id: 'pay-1',
    gross_amount: '105000.00',
    currency: 'IDR',
    transaction_status: 'settlement',
  };
}

describe('PaymentsService', () => {
  let database: any;
  let payments: PaymentsService;

  beforeEach(() => {
    database = createFakeDatabase();
    payments = new PaymentsService(database);
    process.env.MIDTRANS_SERVER_KEY = serverKey;
    process.env.MIDTRANS_IS_PRODUCTION = 'false';
    process.env.FRONTEND_ORIGIN = 'http://localhost:5173';
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('checkout', () => {
    it('refuses when the Midtrans key is missing', async () => {
      delete process.env.MIDTRANS_SERVER_KEY;

      await expect(payments.checkout('order-1', 'buyer-1')).rejects.toMatchObject({
        status: 503,
        response: { code: 'PAYMENT_UNAVAILABLE' },
      });
    });

    it('creates a Snap transaction and returns the payment link', async () => {
      database.order.findFirst.mockResolvedValue(unpaidOrder());
      database.midtransPayment.findUnique.mockResolvedValue(null);
      database.midtransPayment.create.mockResolvedValue(newPayment());
      database.order.findUniqueOrThrow.mockResolvedValue(unpaidOrder());
      database.midtransPayment.update.mockResolvedValue({
        token: 'snap-token',
        redirectUrl: 'https://app.sandbox.midtrans.com/snap/v4/redirection/snap-token',
      });
      const fetch = midtransReplies({
        token: 'snap-token',
        redirect_url: 'https://app.sandbox.midtrans.com/snap/v4/redirection/snap-token',
      });

      const result = await payments.checkout('order-1', 'buyer-1');

      expect(result.token).toBe('snap-token');
      expect(result.redirectUrl).toContain('app.sandbox.midtrans.com');
      const [url, options] = fetch.mock.calls[0] as [string, RequestInit];
      expect(url).toBe('https://app.sandbox.midtrans.com/snap/v1/transactions');
      const sent = JSON.parse(String(options.body));
      expect(sent.transaction_details.gross_amount).toBe(105000);
      expect(sent.callbacks.finish).toBe('http://localhost:5173/pembayaran/order-1');
    });

    it('sends the server key as Basic auth', async () => {
      database.order.findFirst.mockResolvedValue(unpaidOrder());
      database.midtransPayment.findUnique.mockResolvedValue(null);
      database.midtransPayment.create.mockResolvedValue(newPayment());
      database.order.findUniqueOrThrow.mockResolvedValue(unpaidOrder());
      database.midtransPayment.update.mockResolvedValue({ token: 'snap-token' });
      const fetch = midtransReplies({
        token: 'snap-token',
        redirect_url: 'https://app.sandbox.midtrans.com/snap/v4/redirection/snap-token',
      });

      await payments.checkout('order-1', 'buyer-1');

      const options = fetch.mock.calls[0][1] as any;
      const expected = 'Basic ' + Buffer.from(serverKey + ':').toString('base64');
      expect(options.headers.Authorization).toBe(expected);
    });

    it('reuses the saved token instead of calling Midtrans again', async () => {
      database.order.findFirst.mockResolvedValue(unpaidOrder());
      database.midtransPayment.findUnique.mockResolvedValue({
        ...newPayment(),
        token: 'old-token',
        redirectUrl: 'https://app.sandbox.midtrans.com/old',
      });
      const fetch = midtransReplies({});

      const result = await payments.checkout('order-1', 'buyer-1');

      expect(result.token).toBe('old-token');
      expect(fetch).not.toHaveBeenCalled();
    });

    it('refuses a payment link that does not point to Midtrans', async () => {
      database.order.findFirst.mockResolvedValue(unpaidOrder());
      database.midtransPayment.findUnique.mockResolvedValue(null);
      database.midtransPayment.create.mockResolvedValue(newPayment());
      database.order.findUniqueOrThrow.mockResolvedValue(unpaidOrder());
      midtransReplies({ token: 'snap-token', redirect_url: 'https://evil.example.com/pay' });

      await expect(payments.checkout('order-1', 'buyer-1')).rejects.toMatchObject({
        status: 502,
      });
      expect(database.midtransPayment.update).not.toHaveBeenCalled();
    });

    it('refuses an order that is already paid', async () => {
      database.order.findFirst.mockResolvedValue({ ...unpaidOrder(), status: 'dibayar' });

      await expect(payments.checkout('order-1', 'buyer-1')).rejects.toMatchObject({
        status: 409,
      });
    });

    it('refuses an order that belongs to someone else', async () => {
      database.order.findFirst.mockResolvedValue(null);

      await expect(payments.checkout('order-1', 'other-buyer')).rejects.toMatchObject({
        status: 404,
      });
    });

    it('explains when Midtrans cannot be reached', async () => {
      database.order.findFirst.mockResolvedValue(unpaidOrder());
      database.midtransPayment.findUnique.mockResolvedValue(null);
      database.midtransPayment.create.mockResolvedValue(newPayment());
      database.order.findUniqueOrThrow.mockResolvedValue(unpaidOrder());
      jest.spyOn(global, 'fetch').mockRejectedValue(new Error('offline'));

      await expect(payments.checkout('order-1', 'buyer-1')).rejects.toMatchObject({
        status: 503,
        response: { code: 'PAYMENT_UNAVAILABLE' },
      });
    });
  });

  describe('sync', () => {
    beforeEach(() => {
      database.midtransPayment.findFirst.mockResolvedValue(newPayment());
      database.midtransPayment.findUnique.mockResolvedValue(newPayment());
      database.midtransPayment.findUniqueOrThrow.mockResolvedValue(newPayment());
      database.order.findUniqueOrThrow.mockResolvedValue(unpaidOrder());
    });

    it('marks the order paid after a settlement', async () => {
      midtransReplies(settledStatus());

      const result = await payments.sync('order-1', 'buyer-1');

      expect(result).toEqual({ status: 'dibayar', paymentStatus: 'settlement' });
      const update = database.order.update.mock.calls[0][0].data;
      expect(update.status).toBe('dibayar');
      expect(update.paymentResult).toBe('midtrans');
    });

    it('does not take money from the demo balance', async () => {
      midtransReplies(settledStatus());

      await payments.sync('order-1', 'buyer-1');

      const ledger = database.balanceEntry.create.mock.calls[0][0].data;
      expect(ledger.amount).toBe(0n);
      expect(ledger.kind).toBe('midtrans_escrow');
    });

    it('treats status code 404 as still waiting for payment', async () => {
      midtransReplies({ status_code: '404' });

      const result = await payments.sync('order-1', 'buyer-1');

      expect(result).toEqual({ status: 'menunggu_pembayaran', paymentStatus: 'pending' });
      expect(database.order.update).not.toHaveBeenCalled();
    });

    it('keeps the order unpaid while the payment is pending', async () => {
      midtransReplies({ ...settledStatus(), transaction_status: 'pending' });

      const result = await payments.sync('order-1', 'buyer-1');

      expect(result.status).toBe('menunggu_pembayaran');
      expect(result.paymentStatus).toBe('pending');
      expect(database.order.update).not.toHaveBeenCalled();
    });

    it('accepts a card capture only when the fraud check passes', async () => {
      midtransReplies({ ...settledStatus(), transaction_status: 'capture', fraud_status: 'deny' });

      const result = await payments.sync('order-1', 'buyer-1');

      expect(result.status).toBe('menunggu_pembayaran');
    });

    it('refuses when the paid amount does not match', async () => {
      midtransReplies({ ...settledStatus(), gross_amount: '1000.00' });

      await expect(payments.sync('order-1', 'buyer-1')).rejects.toMatchObject({
        status: 409,
        response: { code: 'PAYMENT_AMOUNT_MISMATCH' },
      });
    });

    it('does not pay twice for the same payment', async () => {
      database.midtransPayment.findUniqueOrThrow.mockResolvedValue({
        ...newPayment(),
        status: 'settlement',
        paidAt: new Date(),
      });
      database.order.findUniqueOrThrow.mockResolvedValue({ ...unpaidOrder(), status: 'dibayar' });
      midtransReplies(settledStatus());

      const result = await payments.sync('order-1', 'buyer-1');

      expect(result.status).toBe('dibayar');
      expect(database.order.update).not.toHaveBeenCalled();
      expect(database.balanceEntry.create).not.toHaveBeenCalled();
    });

    it('refuses when the order has no Midtrans payment', async () => {
      database.midtransPayment.findFirst.mockResolvedValue(null);

      await expect(payments.sync('order-1', 'buyer-1')).rejects.toMatchObject({
        status: 404,
      });
    });
  });

  describe('notification from Midtrans', () => {
    function signedNotification() {
      const body = { order_id: 'pay-1', status_code: '200', gross_amount: '105000.00' };
      const signature = createHash('sha512')
        .update(body.order_id + body.status_code + body.gross_amount + serverKey)
        .digest('hex');
      return { ...body, signature_key: signature };
    }

    it('accepts a correctly signed notification', async () => {
      database.midtransPayment.findUnique.mockResolvedValue(newPayment());
      database.midtransPayment.findUniqueOrThrow.mockResolvedValue(newPayment());
      database.order.findUniqueOrThrow.mockResolvedValue(unpaidOrder());
      midtransReplies(settledStatus());

      const result = await payments.notification(signedNotification());

      expect(result).toEqual({ received: true });
      expect(database.order.update).toHaveBeenCalled();
    });

    it('rejects a wrong signature', async () => {
      const body = { ...signedNotification(), signature_key: 'a'.repeat(128) };

      await expect(payments.notification(body)).rejects.toMatchObject({
        status: 403,
        response: { code: 'PAYMENT_SIGNATURE_REJECTED' },
      });
    });

    it('rejects a notification with missing fields', async () => {
      await expect(payments.notification({ order_id: 'pay-1' })).rejects.toMatchObject({
        status: 400,
      });
    });
  });
});

describe('PaymentsController config', () => {
  it('tells the frontend which payment options are on', () => {
    process.env.MIDTRANS_SERVER_KEY = serverKey;
    process.env.PAYMENT_DEMO_ENABLED = 'true';
    process.env.MIDTRANS_IS_PRODUCTION = 'false';
    const controller = new PaymentsController({} as any);

    expect(controller.config()).toEqual({
      midtransEnabled: true,
      demoEnabled: true,
      sandbox: true,
    });
  });

  it('reports Midtrans as off without a key', () => {
    delete process.env.MIDTRANS_SERVER_KEY;
    const controller = new PaymentsController({} as any);

    expect(controller.config().midtransEnabled).toBe(false);
  });
});
