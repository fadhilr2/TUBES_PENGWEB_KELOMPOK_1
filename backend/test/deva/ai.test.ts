import assert from 'node:assert/strict';
import { afterEach, beforeEach, test, vi } from 'vitest';
import { AiService } from '../../src/ai/ai.service';

const ai = new AiService();
const brief = 'Butuh logo kedai kopi bergaya minimalis.';
const environment = { ...process.env };

beforeEach(() => {
  process.env.GEMINI_API_KEY = 'test-only';
  delete process.env.GEMINI_MODEL;
});
afterEach(() => {
  vi.restoreAllMocks();
  process.env = { ...environment };
});

test('Gemini receives the brief and returns an editable draft', async () => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, options) => {
    assert.equal(
      url,
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent',
    );
    const headers = new Headers(options?.headers);
    assert.equal(headers.get('x-goog-api-key'), 'test-only');
    const request = JSON.parse(String(options?.body));
    assert.deepEqual(request.contents, [{ role: 'user', parts: [{ text: brief }] }]);
    assert.equal(request.generationConfig.responseMimeType, 'application/json');
    return Response.json({
      candidates: [
        {
          finishReason: 'STOP',
          content: {
            parts: [
              {
                text: JSON.stringify({ brief: '  Buat logo kedai kopi dengan gaya minimalis.  ' }),
              },
            ],
          },
        },
      ],
    });
  });
  assert.deepEqual(await ai.draftBrief(brief), {
    brief: 'Buat logo kedai kopi dengan gaya minimalis.',
  });
});

test('manual brief stays available when the API key is missing', async () => {
  delete process.env.GEMINI_API_KEY;
  const fetch = vi.spyOn(globalThis, 'fetch');
  await assert.rejects(ai.draftBrief(brief), { status: 503 });
  assert.equal(fetch.mock.calls.length, 0);
});

test('an invalid draft is rejected even when Gemini responds successfully', async () => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
    Response.json({
      candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '{"brief":"pendek"}' }] } }],
    }),
  );
  await assert.rejects(ai.draftBrief(brief), { status: 502 });
});

test('Gemini quota errors preserve the manual path', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('', { status: 429 }));
  await assert.rejects(ai.draftBrief(brief), { status: 503 });
});
