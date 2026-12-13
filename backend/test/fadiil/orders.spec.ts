import { OrdersService } from '../../src/orders/orders.service';

function createFakeDatabase() {
  const database: any = {
    order: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    service: {
      findFirst: jest.fn(),
    },
    user: {
      findFirst: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    midtransPayment: {
      findUnique: jest.fn(),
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

const buyer: any = { id: 'buyer-1', name: 'Deva', email: 'deva@example.com', role: 'pencari' };

const designService = {
  id: 'service-1',
  ownerId: 'seller-1',
  title: 'Desain Logo',
  packages: [{ id: 'package-1', name: 'Basic', price: 100000 }],
};

const orderBody: any = {
  serviceId: 'service-1',
  packageId: 'package-1',
  brief: 'Buatkan logo toko kopi',
  paymentMethod: 'bca',
};

function unpaidOrder() {
  return {
    id: 'order-1',
    buyerId: 'buyer-1',
    sellerId: 'seller-1',
    status: 'menunggu_pembayaran',
    price: 100000,
    fee: 5000,
    total: 105000,
  };
}

describe('OrdersService', () => {
  let database: any;
  let orders: OrdersService;

  beforeEach(() => {
    database = createFakeDatabase();
    orders = new OrdersService(database);
    process.env.PAYMENT_DEMO_ENABLED = 'true';
  });

  describe('create', () => {
    it('adds a 5% service fee to the package price', async () => {
      database.service.findFirst.mockResolvedValue(designService);
      database.order.create.mockResolvedValue({ id: 'order-1' });

      await orders.create(buyer, orderBody);

      const saved = database.order.create.mock.calls[0][0].data;
      expect(saved.price).toBe(100000);
      expect(saved.fee).toBe(5000);
      expect(saved.total).toBe(105000);
    });

    it('uses the account name and email when the form leaves them empty', async () => {
      database.service.findFirst.mockResolvedValue(designService);
      database.order.create.mockResolvedValue({ id: 'order-1' });

      await orders.create(buyer, orderBody);

      const saved = database.order.create.mock.calls[0][0].data;
      expect(saved.buyerName).toBe('Deva');
      expect(saved.email).toBe('deva@example.com');
    });

    it('writes an activity log', async () => {
      database.service.findFirst.mockResolvedValue(designService);
      database.order.create.mockResolvedValue({ id: 'order-1' });

      await orders.create(buyer, orderBody);

      expect(database.activityLog.create).toHaveBeenCalledTimes(1);
    });

    it('refuses when the service does not exist', async () => {
      database.service.findFirst.mockResolvedValue(null);

      await expect(orders.create(buyer, orderBody)).rejects.toMatchObject({
        response: { code: 'NOT_FOUND' },
      });
    });

    it('refuses when buyers order their own service', async () => {
      database.service.findFirst.mockResolvedValue({ ...designService, ownerId: 'buyer-1' });

      await expect(orders.create(buyer, orderBody)).rejects.toMatchObject({
        response: { message: 'Tidak dapat memesan jasa sendiri.' },
      });
    });

    it('refuses a package that is not part of the service', async () => {
      database.service.findFirst.mockResolvedValue(designService);

      await expect(
        orders.create(buyer, { ...orderBody, packageId: 'package-x' }),
      ).rejects.toMatchObject({
        response: { message: 'Paket tidak tersedia.' },
      });
    });

    it('refuses a deadline in the past', async () => {
      await expect(
        orders.create(buyer, { ...orderBody, deadline: '2020-01-01' }),
      ).rejects.toMatchObject({
        response: { message: 'Deadline tidak valid atau sudah lewat.' },
      });
      expect(database.service.findFirst).not.toHaveBeenCalled();
    });
  });

  describe('payment with demo balance', () => {
    beforeEach(() => {
      database.order.findFirst.mockResolvedValue(unpaidOrder());
      database.midtransPayment.findUnique.mockResolvedValue(null);
      database.user.findFirst.mockResolvedValue({ id: 'seller-1' });
      database.order.update.mockResolvedValue({ id: 'order-1' });
    });

    it('takes the total from the buyer balance and marks the order paid', async () => {
      database.user.updateMany.mockResolvedValue({ count: 1 });

      await orders.payment('order-1', 'buyer-1', true);

      const balanceChange = database.user.updateMany.mock.calls[0][0];
      expect(balanceChange.data.balance.decrement).toBe(105000n);
      const ledger = database.balanceEntry.create.mock.calls[0][0].data;
      expect(ledger.amount).toBe(-105000n);
      const update = database.order.update.mock.calls[0][0].data;
      expect(update.status).toBe('dibayar');
      expect(update.paymentResult).toBe('berhasil');
    });

    it('refuses when the balance is not enough', async () => {
      database.user.updateMany.mockResolvedValue({ count: 0 });

      await expect(orders.payment('order-1', 'buyer-1', true)).rejects.toMatchObject({
        response: { message: 'Saldo demo tidak cukup.' },
      });
    });

    it('records a failed payment without touching the balance', async () => {
      await orders.payment('order-1', 'buyer-1', false);

      expect(database.user.updateMany).not.toHaveBeenCalled();
      const update = database.order.update.mock.calls[0][0].data;
      expect(update.status).toBeUndefined();
      expect(update.paymentResult).toBe('gagal');
    });

    it('refuses an order that already started a Midtrans payment', async () => {
      database.midtransPayment.findUnique.mockResolvedValue({ id: 'pay-1' });

      await expect(orders.payment('order-1', 'buyer-1', true)).rejects.toMatchObject({
        response: { code: 'STATE_CONFLICT' },
      });
    });

    it('refuses when demo payment is turned off', async () => {
      process.env.PAYMENT_DEMO_ENABLED = 'false';

      await expect(orders.payment('order-1', 'buyer-1', true)).rejects.toMatchObject({
        status: 403,
        response: { code: 'PAYMENT_UNAVAILABLE' },
      });
    });

    it('refuses an order that is already paid', async () => {
      database.order.findFirst.mockResolvedValue({ ...unpaidOrder(), status: 'dibayar' });

      await expect(orders.payment('order-1', 'buyer-1', true)).rejects.toMatchObject({
        status: 409,
      });
    });
  });

  describe('cancel', () => {
    it('cancels an unpaid order', async () => {
      database.order.findFirst.mockResolvedValue(unpaidOrder());
      database.midtransPayment.findUnique.mockResolvedValue(null);
      database.order.update.mockResolvedValue({ status: 'dibatalkan' });

      const result = await orders.cancel('order-1', 'buyer-1');

      expect(result.status).toBe('dibatalkan');
    });

    it('refuses while a Midtrans payment is still pending', async () => {
      database.order.findFirst.mockResolvedValue(unpaidOrder());
      database.midtransPayment.findUnique.mockResolvedValue({ status: 'pending' });

      await expect(orders.cancel('order-1', 'buyer-1')).rejects.toMatchObject({
        response: { code: 'STATE_CONFLICT' },
      });
    });

    it('allows cancelling after the Midtrans payment expired', async () => {
      database.order.findFirst.mockResolvedValue(unpaidOrder());
      database.midtransPayment.findUnique.mockResolvedValue({ status: 'expire' });
      database.order.update.mockResolvedValue({ status: 'dibatalkan' });

      const result = await orders.cancel('order-1', 'buyer-1');

      expect(result.status).toBe('dibatalkan');
    });
  });

  describe('deliver', () => {
    it('lets the seller send the result of a paid order', async () => {
      database.order.findFirst.mockResolvedValue({ ...unpaidOrder(), status: 'dibayar' });
      database.order.update.mockResolvedValue({ status: 'dikirim' });

      await orders.deliver('order-1', 'seller-1', 'https://drive.example.com/logo');

      const update = database.order.update.mock.calls[0][0].data;
      expect(update.status).toBe('dikirim');
      expect(update.resultUrl).toBe('https://drive.example.com/logo');
    });

    it('refuses an order that is not paid yet', async () => {
      database.order.findFirst.mockResolvedValue(unpaidOrder());

      await expect(
        orders.deliver('order-1', 'seller-1', 'https://drive.example.com/logo'),
      ).rejects.toMatchObject({
        status: 409,
      });
    });
  });

  describe('decide', () => {
    it('sends an accepted result to the admin', async () => {
      database.order.findFirst.mockResolvedValue({ ...unpaidOrder(), status: 'dikirim' });
      database.order.update.mockResolvedValue({ status: 'menunggu_admin' });

      await orders.decide('order-1', 'buyer-1', { accepted: true });

      const update = database.order.update.mock.calls[0][0].data;
      expect(update.status).toBe('menunggu_admin');
      expect(update.decision).toBe('diterima');
    });

    it('needs a complaint of at least 3 characters', async () => {
      await expect(
        orders.decide('order-1', 'buyer-1', { accepted: false, complaint: 'no' }),
      ).rejects.toMatchObject({
        response: { message: 'Alasan komplain minimal 3 karakter.' },
      });
    });

    it('saves the complaint text', async () => {
      database.order.findFirst.mockResolvedValue({ ...unpaidOrder(), status: 'dikirim' });
      database.order.update.mockResolvedValue({ status: 'menunggu_admin' });

      await orders.decide('order-1', 'buyer-1', { accepted: false, complaint: 'Warna salah' });

      const update = database.order.update.mock.calls[0][0].data;
      expect(update.decision).toBe('komplain');
      expect(update.complaint).toBe('Warna salah');
    });
  });

  describe('admin review', () => {
    beforeEach(() => {
      database.order.findUnique.mockResolvedValue({ ...unpaidOrder(), status: 'menunggu_admin' });
      database.order.update.mockResolvedValue({ status: 'selesai' });
    });

    it('pays the package price to the seller when approved', async () => {
      await orders.review('order-1', 'admin-1', true);

      const balance = database.user.update.mock.calls[0][0];
      expect(balance.where.id).toBe('seller-1');
      expect(balance.data.balance.increment).toBe(100000n);
    });

    it('returns the full total to the buyer when refunded', async () => {
      await orders.review('order-1', 'admin-1', false);

      const balance = database.user.update.mock.calls[0][0];
      expect(balance.where.id).toBe('buyer-1');
      expect(balance.data.balance.increment).toBe(105000n);
      const update = database.order.update.mock.calls[0][0].data;
      expect(update.status).toBe('direfund');
    });

    it('refuses an order that is not waiting for the admin', async () => {
      database.order.findUnique.mockResolvedValue(unpaidOrder());

      await expect(orders.review('order-1', 'admin-1', true)).rejects.toMatchObject({
        status: 409,
      });
    });
  });

  describe('hide from history', () => {
    it('hides a finished order', async () => {
      database.order.findFirst.mockResolvedValue({ ...unpaidOrder(), status: 'selesai' });

      await orders.hide('order-1', 'buyer-1');

      const update = database.order.update.mock.calls[0][0].data;
      expect(update.hiddenForBuyer).toBe(true);
    });

    it('refuses an order that is still running', async () => {
      database.order.findFirst.mockResolvedValue({ ...unpaidOrder(), status: 'dibayar' });

      await expect(orders.hide('order-1', 'buyer-1')).rejects.toMatchObject({
        response: { message: 'Hanya riwayat akhir yang dapat disembunyikan.' },
      });
    });
  });

  describe('list', () => {
    it('does not let a buyer see incoming orders', async () => {
      await expect(
        orders.list(buyer, { view: 'incoming', page: 1, pageSize: 10 } as any),
      ).rejects.toMatchObject({
        status: 403,
      });
    });
  });
});
