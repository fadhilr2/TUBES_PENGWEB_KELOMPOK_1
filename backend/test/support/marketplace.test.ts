import { describe, test } from 'vitest';
import assert from 'node:assert/strict';
import { Client, database } from './api';

describe('REST API, domain invariants, isolation, and restart persistence', () => {
  const buyer = new Client();
  const seller = new Client();
  const admin = new Client();
  let buyerUser: any;
  let sellerUser: any;
  let createdService: any;
  let createdOrder: any;

  test('CSRF, origin, registration boundaries, cookie flags, and login', async () => {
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
    buyerUser = await buyer.login();
    sellerUser = await seller.login('rizky@example.com');
    await admin.login('admin@example.com');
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
    buyerUser = await buyer.register('FlowBuyer');
    assert.equal(buyerUser.balance, 500000);
  });

  test('service ownership, package validation, moderation, favorites, reviews, and profile location', async () => {
    const draft = {
      title: 'API test design',
      category: 'desain',
      description: 'Description for the integration test.',
      days: 3,
      packages: [{ name: 'Standard', description: '', price: 85000 }],
    };
    const result = await seller.mutate('/services', 'POST', draft);
    assert.equal(result.status, 201, JSON.stringify(result.body));
    createdService = result.body.data;
    assert.equal(
      (await buyer.mutate('/services/' + createdService.id, 'PATCH', draft)).status,
      403,
    );
    assert.equal(
      (
        await seller.mutate('/services', 'POST', {
          ...draft,
          packages: [
            { name: 'Same', price: 1 },
            { name: 'same', price: 2 },
          ],
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await seller.mutate('/services', 'POST', {
          ...draft,
          packages: [{ id: 't2-p1', name: 'Other', price: 1 }],
        })
      ).status,
      400,
    );
    await seller.mutate('/users/me', 'PATCH', { name: sellerUser.name, location: 'Bandung' });
    assert.equal(
      (await buyer.send('/services/' + createdService.id)).body.data.location,
      'Bandung',
    );
    assert.equal(
      (await buyer.mutate('/users/me/favorites/' + createdService.id, 'PUT')).status,
      200,
    );
    assert.equal(
      (await buyer.mutate('/users/me/favorites/' + createdService.id, 'PUT')).status,
      200,
    );
    const favorites = await buyer.send('/users/me/favorites');
    assert.equal(favorites.body.data.filter((s: any) => s.id === createdService.id).length, 1);
    const review = await buyer.mutate(`/services/${createdService.id}/reviews`, 'POST', {
      rating: 5,
      comment: 'Good work',
    });
    assert.equal(review.status, 201);
    assert.equal(
      (
        await buyer.mutate(`/services/${createdService.id}/reviews`, 'POST', {
          rating: 4,
          comment: 'Duplicate',
        })
      ).status,
      409,
    );
    assert.equal(
      (
        await buyer.mutate('/reviews/' + review.body.data.id, 'PATCH', {
          rating: 4,
          comment: 'Updated',
        })
      ).status,
      200,
    );
    assert.equal((await seller.mutate('/reviews/' + review.body.data.id, 'DELETE')).status, 404);
    assert.equal(
      (
        await seller.mutate(`/services/${createdService.id}/reviews`, 'POST', {
          rating: 5,
          comment: 'Own service',
        })
      ).status,
      400,
    );
    assert.equal((await buyer.mutate('/reviews/' + review.body.data.id, 'DELETE')).status, 204);
    await admin.mutate(`/admin/services/${createdService.id}/moderation`, 'PATCH', {
      hidden: true,
    });
    assert.equal((await buyer.send('/services/' + createdService.id)).status, 404);
    assert.equal((await seller.send('/users/me/services/' + createdService.id)).status, 200);
    await admin.mutate(`/admin/services/${createdService.id}/moderation`, 'PATCH', {
      hidden: false,
    });
  });

  const makeOrder = async (client: Client, service = createdService) => {
    const attachments = [{ name: 'brief.pdf', size: 1024, type: 'application/pdf' }];
    const result = await client.mutate('/orders', 'POST', {
      serviceId: service.id,
      packageId: service.packages[0].id,
      brief: 'A valid brief for testing',
      paymentMethod: 'bca',
      attachments,
    });
    assert.equal(result.status, 201, JSON.stringify(result.body));
    assert.deepEqual(result.body.data.attachments, attachments);
    return result.body.data;
  };
  const deliverAndReview = async (order: any, client = buyer, accepted = true) => {
    assert.equal(
      (
        await seller.mutate(`/orders/${order.id}/delivery`, 'POST', {
          resultUrl: 'https://example.com/result',
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await client.mutate(`/orders/${order.id}/decision`, 'POST', {
          accepted,
          ...(!accepted ? { complaint: 'Needs another revision' } : {}),
        })
      ).status,
      200,
    );
  };

  test('server pricing, failed payments, ownership, deletion guards, snapshots, settlement, and history', async () => {
    const sellerBalance = (await seller.send('/auth/me')).body.data.balance;
    createdOrder = await makeOrder(buyer);
    assert.equal(createdOrder.price, 85000);
    assert.equal(createdOrder.fee, 4250);
    assert.equal(createdOrder.total, 89250);
    assert.equal((await seller.send('/orders/' + createdOrder.id)).status, 200);
    const outsider = new Client();
    await outsider.register('Outsider');
    assert.equal((await outsider.send('/orders/' + createdOrder.id)).status, 404);
    assert.equal(
      (await outsider.mutate(`/orders/${createdOrder.id}/payment`, 'POST', { success: false }))
        .status,
      404,
    );
    assert.equal(
      (await buyer.mutate('/users/me', 'DELETE', { confirmation: 'HAPUS' })).status,
      409,
    );
    assert.equal((await seller.mutate('/services/' + createdService.id, 'DELETE')).status, 409);
    assert.equal(
      (await buyer.mutate(`/orders/${createdOrder.id}/payment`, 'POST', { success: false })).status,
      200,
    );
    assert.equal((await buyer.send('/auth/me')).body.data.balance, 500000);
    const attempts = await Promise.all([
      buyer.mutate(`/orders/${createdOrder.id}/payment`, 'POST', { success: true }),
      buyer.mutate(`/orders/${createdOrder.id}/payment`, 'POST', { success: true }),
    ]);
    assert.deepEqual(attempts.map((r) => r.status).sort(), [200, 409]);
    assert.equal((await buyer.send('/auth/me')).body.data.balance, 410750);
    const edit = {
      title: 'Changed service title',
      category: 'desain',
      description: 'Updated description for the integration test.',
      days: 4,
      packages: [{ id: createdService.packages[0].id, name: 'Renamed', price: 90000 }],
    };
    assert.equal(
      (await seller.mutate('/services/' + createdService.id, 'PATCH', edit)).status,
      200,
    );
    const snapshot = (await buyer.send('/orders/' + createdOrder.id)).body.data;
    assert.equal(snapshot.packageName, 'Standard');
    assert.equal(snapshot.price, 85000);
    await deliverAndReview(createdOrder);
    const resolution = await Promise.all([
      admin.mutate(`/admin/orders/${createdOrder.id}/review`, 'POST', { approve: true }),
      admin.mutate(`/admin/orders/${createdOrder.id}/review`, 'POST', { approve: true }),
    ]);
    assert.deepEqual(resolution.map((r) => r.status).sort(), [200, 409]);
    assert.equal((await seller.send('/auth/me')).body.data.balance, sellerBalance + 85000);
    assert.equal(await database.balanceEntry.count({ where: { orderId: createdOrder.id } }), 2);
    assert.equal((await buyer.mutate(`/orders/${createdOrder.id}/history`, 'DELETE')).status, 204);
    assert(!(await buyer.send('/orders')).body.data.some((o: any) => o.id === createdOrder.id));
    assert(
      (await seller.send('/orders?view=incoming')).body.data.some(
        (o: any) => o.id === createdOrder.id,
      ),
    );
  });

  test('refund path and competing approval/refund cannot duplicate balance', async () => {
    const service = (await buyer.send('/services/t1')).body.data;
    const before = (await buyer.send('/auth/me')).body.data.balance;
    const order = await makeOrder(buyer, service);
    await buyer.mutate(`/orders/${order.id}/payment`, 'POST', { success: true });
    await deliverAndReview(order, buyer, false);
    assert.equal(
      (await admin.mutate(`/admin/orders/${order.id}/review`, 'POST', { approve: false })).status,
      200,
    );
    assert.equal((await buyer.send('/auth/me')).body.data.balance, before);
    const race = await makeOrder(buyer, service);
    await buyer.mutate(`/orders/${race.id}/payment`, 'POST', { success: true });
    await deliverAndReview(race);
    const results = await Promise.all([
      admin.mutate(`/admin/orders/${race.id}/review`, 'POST', { approve: true }),
      admin.mutate(`/admin/orders/${race.id}/review`, 'POST', { approve: false }),
    ]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
    assert.equal(
      await database.balanceEntry.count({ where: { operationKey: `resolution:${race.id}` } }),
      1,
    );
  });

  test('different concurrent payments cannot overdraw a shared balance; cancel/pay race remains valid', async () => {
    const low = new Client();
    await low.register('Limited');
    const highServiceResult = await seller.mutate('/services', 'POST', {
      title: 'Expensive test service',
      category: 'koding',
      description: 'Concurrent payment isolation test.',
      days: 2,
      packages: [{ name: 'Full', price: 400000 }],
    });
    const service = highServiceResult.body.data;
    const orders = [await makeOrder(low, service), await makeOrder(low, service)];
    const results = await Promise.all(
      orders.map((order) => low.mutate(`/orders/${order.id}/payment`, 'POST', { success: true })),
    );
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
    assert.equal((await low.send('/auth/me')).body.data.balance, 80000);
    const cheap = await makeOrder(buyer, (await buyer.send('/services/t1')).body.data);
    const race = await Promise.all([
      buyer.mutate(`/orders/${cheap.id}/payment`, 'POST', { success: true }),
      buyer.mutate(`/orders/${cheap.id}/cancel`, 'POST'),
    ]);
    assert.deepEqual(race.map((r) => r.status).sort(), [200, 409]);
    const current = await database.order.findUniqueOrThrow({ where: { id: cheap.id } });
    assert(['dibayar', 'dibatalkan'].includes(current.status));
    assert.equal(
      await database.balanceEntry.count({ where: { orderId: cheap.id } }),
      current.status === 'dibayar' ? 1 : 0,
    );
  });

  test('admin boundaries, blocked session revocation, ledger adjustment, and soft deletion', async () => {
    const fresh = new Client();
    const user = await fresh.register('Manageable');
    assert.equal(
      (
        await admin.mutate('/admin/users/' + user.id, 'PATCH', {
          password: '',
          name: 'Manageable Updated',
        })
      ).status,
      200,
    );
    assert.equal(
      (await admin.mutate('/admin/users/' + user.id, 'PATCH', { name: null })).status,
      400,
    );
    assert.equal((await admin.mutate('/admin/users/admin', 'DELETE')).status, 404);
    assert.equal(
      (await admin.mutate('/admin/users/admin', 'PATCH', { name: 'Changed' })).status,
      404,
    );
    assert.equal(
      (await admin.mutate('/admin/users/' + user.id, 'PATCH', { role: 'admin' })).status,
      400,
    );
    assert.equal(
      (
        await admin.mutate('/admin/users/' + user.id, 'PATCH', {
          balance: 120000,
          status: 'diblokir',
        })
      ).status,
      200,
    );
    assert.equal((await fresh.send('/auth/me')).status, 401);
    assert.equal(
      await database.balanceEntry.count({ where: { userId: user.id, kind: 'adjustment' } }),
      1,
    );
    await admin.mutate('/admin/users/' + user.id, 'PATCH', { status: 'aktif' });
    await fresh.login(user.email);
    await fresh.mutate('/users/me', 'DELETE', { confirmation: 'HAPUS' });
    assert.equal((await fresh.send('/auth/me')).status, 401);
    assert.notEqual(
      (await database.user.findUniqueOrThrow({ where: { id: user.id } })).deletedAt,
      null,
    );
    const dashboard = await seller.send('/dashboard/provider');
    assert.equal(dashboard.status, 200);
    assert(dashboard.body.data.revenue >= 85000);
    assert.equal((await admin.send('/admin/summary')).status, 200);
    assert.equal((await admin.send('/admin/logs?pageSize=2')).body.data.length, 2);
  });

  test('recent views keep 12 unique entries and provider conversion retains purchase access', async () => {
    const ids: string[] = [];
    for (let index = 0; index < 14; index++) {
      const result = await seller.mutate('/services', 'POST', {
        title: `Recent service ${index}`,
        category: 'desain',
        description: 'Service for recent view limits.',
        days: 1,
        packages: [{ name: 'Basic', price: 10000 }],
      });
      assert.equal(result.status, 201);
      ids.push(result.body.data.id);
      assert.equal(
        (await buyer.mutate('/users/me/recent/' + result.body.data.id, 'POST')).status,
        200,
      );
    }
    const recent = await buyer.send('/users/me/recent');
    assert.equal(recent.body.data.length, 12);
    assert.equal(new Set(recent.body.data.map((s: any) => s.id)).size, 12);
    assert(!recent.body.data.some((s: any) => s.id === ids[0]));
    await buyer.mutate('/users/me/recent/' + ids[2], 'POST');
    assert.equal((await buyer.send('/users/me/recent')).body.data[0].id, ids[2]);
    const converted = new Client();
    const account = await converted.register('Converted');
    const order = await makeOrder(converted, (await converted.send('/services/t1')).body.data);
    assert.equal(
      (
        await converted.mutate('/users/me/provider', 'POST', {
          skills: 'Design',
          experience: 'A sample portfolio',
        })
      ).status,
      200,
    );
    assert.equal((await converted.send('/auth/me')).body.data.role, 'penyedia');
    const providerOrder = await makeOrder(
      converted,
      (await converted.send('/services/t1')).body.data,
    );
    for (const path of [
      `/payments/orders/${providerOrder.id}/checkout`,
      `/payments/orders/${providerOrder.id}/sync`,
      `/orders/${providerOrder.id}/complaint-draft`,
    ]) {
      assert.notEqual((await converted.mutate(path, 'POST', { notes: 'Late' })).status, 403, path);
    }
    assert.equal(
      (await converted.mutate(`/orders/${providerOrder.id}/payment`, 'POST', { success: false }))
        .status,
      200,
    );
    assert.equal((await converted.mutate(`/orders/${providerOrder.id}/cancel`, 'POST')).status, 200);
    assert.equal((await converted.mutate(`/orders/${order.id}/cancel`, 'POST')).status, 200);
    assert.equal(
      (await converted.mutate('/users/me', 'DELETE', { confirmation: 'HAPUS' })).status,
      204,
    );
    assert.notEqual(
      (await database.user.findUniqueOrThrow({ where: { id: account.id } })).deletedAt,
      null,
    );
  });

  test('admin adjustment and payment races reconcile against the ledger', async () => {
    const client = new Client();
    const account = await client.register('AdjustmentRace');
    const order = await makeOrder(client, (await client.send('/services/t1')).body.data);
    const results = await Promise.all([
      client.mutate(`/orders/${order.id}/payment`, 'POST', { success: true }),
      admin.mutate(`/admin/users/${account.id}`, 'PATCH', { balance: 600000 }),
    ]);
    assert(results.every((r) => r.status === 200));
    const user = await database.user.findUniqueOrThrow({ where: { id: account.id } });
    assert([600000n, 547500n].includes(user.balance));
    const entries = await database.balanceEntry.findMany({ where: { userId: account.id } });
    assert.equal(
      entries.reduce((sum, row) => sum + row.amount, 0n),
      user.balance,
    );
  });
});
