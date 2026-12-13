import assert from 'node:assert/strict';
import { ExecutionContext, HttpException } from '@nestjs/common';
import { afterEach, beforeEach, describe, test, vi } from 'vitest';
import { SpellCheckRateGuard } from '../../src/spellcheck/spellcheck.module';
import { SpellCheckService } from '../../src/spellcheck/spellcheck.service';

const service = new SpellCheckService();
const environment = { ...process.env };

beforeEach(() => {
  process.env.GEMINI_API_KEY = 'test-only';
  delete process.env.GEMINI_MODEL;
});

afterEach(() => {
  vi.restoreAllMocks();
  process.env = { ...environment };
});

describe('SpellCheckService unit tests', () => {
  test('corrects service description spelling and preserves original details', async () => {
    const input = 'Sy mnyediakn jsa desain logoo untk umkm lokal.';
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, options) => {
      assert.equal(
        url,
        'https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent',
      );
      const headers = new Headers(options?.headers);
      assert.equal(headers.get('x-goog-api-key'), 'test-only');
      const request = JSON.parse(String(options?.body));
      assert.match(request.systemInstruction.parts[0].text, /deskripsi jasa/i);
      assert.deepEqual(request.contents, [{ role: 'user', parts: [{ text: input }] }]);
      assert.equal(request.generationConfig.responseMimeType, 'application/json');
      assert.deepEqual(request.generationConfig.responseSchema.required, ['text']);
      return Response.json({
        candidates: [
          {
            finishReason: 'STOP',
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    text: '  Saya menyediakan jasa desain logo untuk UMKM lokal.  ',
                  }),
                },
              ],
            },
          },
        ],
      });
    });

    assert.deepEqual(await service.correctText(input, 'service'), {
      text: 'Saya menyediakan jasa desain logo untuk UMKM lokal.',
    });
  });

  test('uses package instruction for package descriptions', async () => {
    const input = '2 knsep logoo, 2x revsi, file png.';
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, options) => {
      const request = JSON.parse(String(options?.body));
      assert.match(request.systemInstruction.parts[0].text, /rincian paket/i);
      return Response.json({
        candidates: [
          {
            finishReason: 'STOP',
            content: {
              parts: [{ text: JSON.stringify({ text: '2 konsep logo, 2x revisi, file PNG.' }) }],
            },
          },
        ],
      });
    });

    assert.deepEqual(await service.correctText(input, 'package'), {
      text: '2 konsep logo, 2x revisi, file PNG.',
    });
  });

  test('rejects package text longer than 1500 characters before calling Gemini', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    await assert.rejects(service.correctText('a'.repeat(1501), 'package'), { status: 400 });
    assert.equal(fetchSpy.mock.calls.length, 0);
  });

  test('returns 503 when GEMINI_API_KEY is missing', async () => {
    delete process.env.GEMINI_API_KEY;
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    await assert.rejects(service.correctText('Teks contoh jasa', 'service'), { status: 503 });
    assert.equal(fetchSpy.mock.calls.length, 0);
  });

  test('returns 502 when Gemini output is too short or invalid JSON', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({
        candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '{"text":"ok"}' }] } }],
      }),
    );
    await assert.rejects(service.correctText('Teks contoh jasa', 'service'), { status: 502 });
  });

  test('returns 503 when Gemini returns rate limit or HTTP error', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('', { status: 429 }));
    await assert.rejects(service.correctText('Teks contoh jasa', 'service'), { status: 503 });
  });

  test('returns 504 when Gemini request times out', async () => {
    vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => AbortSignal.abort());
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new DOMException('Aborted', 'AbortError'));
    await assert.rejects(service.correctText('Teks contoh jasa', 'service'), { status: 504 });
  });
});

describe('SpellCheckRateGuard unit tests', () => {
  test('allows up to 10 requests per minute and rejects the 11th with 429', () => {
    const guard = new SpellCheckRateGuard();
    const context = {
      switchToHttp: () => ({
        getRequest: () => ({ user: { id: 'provider-1' }, ip: '127.0.0.1' }),
      }),
    } as unknown as ExecutionContext;

    for (let i = 0; i < 10; i++) {
      assert.equal(guard.canActivate(context), true);
    }

    assert.throws(() => guard.canActivate(context), (error: HttpException) => {
      assert.equal(error.getStatus(), 429);
      assert.deepEqual(error.getResponse(), {
        code: 'RATE_LIMIT',
        message: 'Terlalu banyak percobaan. Coba lagi nanti.',
      });
      return true;
    });
  });
});
