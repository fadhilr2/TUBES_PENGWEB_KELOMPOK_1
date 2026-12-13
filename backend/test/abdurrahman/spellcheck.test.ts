import assert from 'node:assert/strict';
import { test } from 'vitest';
import { Client } from '../support/api';

test('SpellCheck endpoint enforces penyedia role, DTO, and rate limit independently', async () => {
  const path = '/spellcheck';
  const payload = { text: 'Sy mnyediakn jsa desain logoo.', target: 'service' };

  const anonymous = new Client();
  assert.equal((await anonymous.mutate(path, 'POST', payload)).status, 401);

  const buyer = new Client();
  await buyer.login('deva@example.com');
  assert.equal((await buyer.mutate(path, 'POST', payload)).status, 403);

  const admin = new Client();
  await admin.login('admin@example.com');
  assert.equal((await admin.mutate(path, 'POST', payload)).status, 403);

  const provider = new Client();
  await provider.login('rizky@example.com');

  assert.equal(
    (await provider.mutate(path, 'POST', { text: '  ab  ', target: 'service' })).status,
    400,
  );
  assert.equal(
    (await provider.mutate(path, 'POST', { text: 'Teks valid', target: 'other' })).status,
    400,
  );
  assert.equal(
    (await provider.mutate(path, 'POST', { ...payload, extra: true })).status,
    400,
  );
  assert.equal(
    (await provider.mutate(path, 'POST', { text: 'a'.repeat(1501), target: 'package' })).status,
    400,
  );
  assert.equal((await provider.mutate(path, 'POST', payload)).status, 503);
  assert.equal(
    (await provider.mutate(path, 'POST', { text: '2x revsi', target: 'package' })).status,
    503,
  );

  for (let attempt = 0; attempt < 4; attempt++) {
    assert.equal((await provider.mutate(path, 'POST', payload)).status, 503);
  }

  const limited = await provider.mutate(path, 'POST', payload);
  assert.equal(limited.status, 429);
  assert.equal(limited.body.error.code, 'RATE_LIMIT');
});
