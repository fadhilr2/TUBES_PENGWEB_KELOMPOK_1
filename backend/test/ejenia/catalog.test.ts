import { describe, test } from 'vitest';
import assert from 'node:assert/strict';
import { Client } from '../support/api';

describe('Catalog and moderation', () => {
  test('public projections, pagination, filters, and strict DTOs', async () => {
    const buyer = new Client();
    const result = await buyer.send('/services?pageSize=2');
    assert.equal(result.status, 200);
    assert.equal(result.body.data.length, 2);
    assert.equal(result.body.meta.total, 6);
    assert(!JSON.stringify(result.body).match(/password|balance|sessionVersion|deva@example/));
    const video = await buyer.send('/services?category=video&minPrice=50000&maxPrice=60000');
    assert.equal(video.body.data.length, 1);
    assert.equal(video.body.data[0].id, 't1');
    assert.equal((await buyer.send('/services?pageSize=101')).status, 400);
    assert.equal((await buyer.send('/services?minPrice=9&maxPrice=1')).status, 400);
    assert.equal((await buyer.send('/services?unexpected=1')).status, 400);
    assert.equal((await buyer.send('/admin/users')).status, 401);
  });

  test('favorites are idempotent and moderated services disappear from the catalog', async () => {
    const buyer = new Client();
    const admin = new Client();
    await buyer.login();
    await admin.login('admin@example.com');
    const favorite = '/users/me/favorites/t1';
    assert.equal((await buyer.mutate(favorite, 'PUT')).status, 200);
    assert.equal((await buyer.mutate(favorite, 'PUT')).status, 200);
    const favorites = await buyer.send('/users/me/favorites');
    assert.equal(
      favorites.body.data.filter((service: { id: string }) => service.id === 't1').length,
      1,
    );
    const moderate = '/admin/services/t1/moderation';
    assert.equal((await admin.mutate(moderate, 'PATCH', { hidden: true })).status, 200);
    assert.equal((await buyer.send('/services/t1')).status, 404);
    assert.equal((await admin.mutate(moderate, 'PATCH', { hidden: false })).status, 200);
    assert.equal((await buyer.send('/services/t1')).status, 200);
  });

  test('AI search requires login, validates the need, and reports missing Gemini config', async () => {
    const guest = new Client();
    const path = '/services/ai-search';
    const need = 'Butuh logo untuk kedai kopi.';
    assert.equal((await guest.mutate(path, 'POST', { need })).status, 401);
    const buyer = new Client();
    await buyer.login();
    assert.equal((await buyer.mutate(path, 'POST', { need: 'logo' })).status, 400);
    assert.equal((await buyer.mutate(path, 'POST', { need, extra: true })).status, 400);
    const result = await buyer.mutate(path, 'POST', { need });
    assert.equal(result.status, 503);
    assert.equal(result.body.error.code, 'AI_UNAVAILABLE');
  });
});
