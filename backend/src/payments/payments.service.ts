import { Injectable } from '@nestjs/common';
import { createHash, timingSafeEqual } from 'node:crypto';
import { DatabaseService } from '../database/database.service';
import { conflict, entry, fail, log, missing } from '../common/domain';

@Injectable()
export class PaymentsService {
  constructor(private readonly database: DatabaseService) {}
  private key() {
    const key = process.env.MIDTRANS_SERVER_KEY;
    if (!key) {
      fail('Midtrans belum dikonfigurasi di backend.', 'PAYMENT_UNAVAILABLE', 503);
    }
    return key;
  }
  private frontendOrigin() {
    const origins = process.env.FRONTEND_ORIGIN || 'http://localhost:5173';
    return origins.split(',')[0].trim().replace(/\/+$/, '');
  }
  private async request(path: string, body?: unknown) {
    const production = process.env.MIDTRANS_IS_PRODUCTION === 'true';
    const host = body
      ? production
        ? 'https://app.midtrans.com'
        : 'https://app.sandbox.midtrans.com'
      : production
        ? 'https://api.midtrans.com'
        : 'https://api.sandbox.midtrans.com';
    let response: Response;
    try {
      response = await fetch(host + path, {
        method: body ? 'POST' : 'GET',
        headers: {
          Authorization: `Basic ${Buffer.from(this.key() + ':').toString('base64')}`,
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(15000),
      });
    } catch {
      fail(
        'Midtrans tidak dapat dihubungi. Cek status sebelum mencoba lagi.',
        'PAYMENT_UNAVAILABLE',
        503,
      );
    }
    if (!response!.ok) {
      fail(
        'Midtrans menolak request. Periksa konfigurasi atau status pembayaran.',
        'PAYMENT_PROVIDER_ERROR',
        502,
      );
    }
    return response!.json();
  }
  async checkout(orderId: string, buyerId: string) {
    this.key();
    const payment = await this.database.transaction(async (transaction) => {
      const order = await transaction.order.findFirst({ where: { id: orderId, buyerId } });
      if (!order) {
        missing();
      }
      if (order.status !== 'menunggu_pembayaran') {
        conflict();
      }
      const existing = await transaction.midtransPayment.findUnique({ where: { orderId } });
      if (existing) {
        return existing;
      }
      return transaction.midtransPayment.create({ data: { orderId, amount: order.total } });
    });
    if (payment.token) {
      if (['deny', 'expire', 'cancel', 'failure'].includes(payment.status)) {
        conflict('Pembayaran ditutup. Buat pesanan baru.');
      }
      return { token: payment.token, redirectUrl: payment.redirectUrl };
    }
    const order = await this.database.order.findUniqueOrThrow({ where: { id: orderId } });
    const result = await this.request('/snap/v1/transactions', {
      transaction_details: { order_id: payment.id, gross_amount: payment.amount },
      callbacks: { finish: `${this.frontendOrigin()}/pembayaran/${encodeURIComponent(orderId)}` },
      customer_details: {
        first_name: order.buyerName.slice(0, 50),
        email: order.email,
        phone: order.whatsapp,
      },
      item_details: [
        {
          id: order.serviceId || order.packageId,
          price: order.price,
          quantity: 1,
          name: order.serviceTitle.slice(0, 50),
        },
        { id: 'fee', price: order.fee, quantity: 1, name: 'Biaya layanan' },
      ],
    });
    const expectedHost =
      process.env.MIDTRANS_IS_PRODUCTION === 'true'
        ? 'app.midtrans.com'
        : 'app.sandbox.midtrans.com';
    if (
      typeof result.token !== 'string' ||
      new URL(result.redirect_url).hostname !== expectedHost ||
      !result.redirect_url.startsWith('https://')
    ) {
      fail('Respons Midtrans tidak valid.', 'PAYMENT_PROVIDER_ERROR', 502);
    }
    const saved = await this.database.midtransPayment.update({
      where: { id: payment.id },
      data: { token: result.token, redirectUrl: result.redirect_url },
    });
    return { token: saved.token, redirectUrl: saved.redirectUrl };
  }
  async sync(orderId: string, buyerId: string) {
    const payment = await this.database.midtransPayment.findFirst({
      where: { orderId, order: { buyerId } },
    });
    if (!payment) {
      missing();
    }
    return this.refresh(payment.id);
  }
  async notification(body: Record<string, unknown>) {
    const fields = ['order_id', 'status_code', 'gross_amount', 'signature_key'];
    for (const field of fields) {
      if (typeof body[field] !== 'string' || (body[field] as string).length > 200) {
        fail('Notifikasi tidak valid.');
      }
    }
    const expected = createHash('sha512')
      .update(`${body.order_id}${body.status_code}${body.gross_amount}${this.key()}`)
      .digest('hex');
    const received = String(body.signature_key);
    if (
      !/^[a-f0-9]{128}$/.test(received) ||
      !timingSafeEqual(Buffer.from(expected), Buffer.from(received))
    ) {
      fail('Signature Midtrans tidak valid.', 'PAYMENT_SIGNATURE_REJECTED', 403);
    }
    await this.refresh(String(body.order_id));
    return { received: true };
  }
  private async refresh(id: string) {
    const payment = await this.database.midtransPayment.findUnique({ where: { id } });
    if (!payment) {
      missing();
    }
    const status = await this.request(`/v2/${encodeURIComponent(id)}/status`);
    if (String(status.status_code) === '404') {
      const waiting = await this.database.order.findUniqueOrThrow({
        where: { id: payment.orderId },
      });
      return { status: waiting.status, paymentStatus: 'pending' };
    }
    if (
      status.order_id !== id ||
      Number(status.gross_amount) !== payment.amount ||
      status.currency !== 'IDR'
    ) {
      fail('Nominal atau mata uang pembayaran tidak cocok.', 'PAYMENT_AMOUNT_MISMATCH', 409);
    }
    const paid =
      status.transaction_status === 'settlement' ||
      (status.transaction_status === 'capture' && status.fraud_status === 'accept');
    return this.database.transaction(async (transaction) => {
      const current = await transaction.midtransPayment.findUniqueOrThrow({ where: { id } });
      const order = await transaction.order.findUniqueOrThrow({ where: { id: current.orderId } });
      if (current.paidAt) {
        return { status: order.status, paymentStatus: current.status };
      }
      await transaction.midtransPayment.update({
        where: { id },
        data: { status: String(status.transaction_status), paidAt: paid ? new Date() : null },
      });
      if (paid) {
        if (order.status !== 'menunggu_pembayaran') {
          conflict('Pesanan sudah berubah. Periksa pembayaran dengan admin.');
        }
        await transaction.order.update({
          where: { id: order.id },
          data: {
            status: 'dibayar',
            paidAt: new Date(),
            paymentAttemptAt: new Date(),
            paymentResult: 'midtrans',
          },
        });
        await entry(
          transaction,
          order.buyerId,
          0n,
          'midtrans_escrow',
          `payment:${order.id}`,
          order.id,
        );
        await log(
          transaction,
          order.buyerId,
          'pembayaran_berhasil',
          `Pembayaran Midtrans ${order.id} terverifikasi.`,
        );
      }
      return {
        status: paid ? 'dibayar' : order.status,
        paymentStatus: String(status.transaction_status),
      };
    });
  }
}
