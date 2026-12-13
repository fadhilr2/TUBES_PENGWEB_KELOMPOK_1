import { fail } from '../common/domain';

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
const GROQ_MODEL = 'openai/gpt-oss-120b';

export async function askGroq(instructions: string, message: string) {
  const key = process.env.GROQ_API_KEY?.trim();
  if (!key) {
    fail('Asisten AI belum dikonfigurasi. Kamu tetap bisa menulis sendiri.', 'AI_UNAVAILABLE', 503);
  }
  const response = await fetch(GROQ_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${key}`,
    },
    body: JSON.stringify({
      model: GROQ_MODEL,
      temperature: 0.3,
      max_tokens: 2048,
      reasoning_effort: 'low',
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: instructions },
        { role: 'user', content: message },
      ],
    }),
    signal: AbortSignal.timeout(20000),
  }).catch(() => fail('Asisten AI tidak dapat dihubungi. Coba lagi nanti.', 'AI_UNAVAILABLE', 503));

  if (response.status === 429) {
    fail('Asisten AI sedang sibuk. Coba lagi sebentar lagi.', 'AI_BUSY', 503);
  }
  if (!response.ok) {
    fail('Asisten AI sedang bermasalah. Coba lagi nanti.', 'AI_FAILED', 502);
  }

  const data = await response.json().catch(() => null);
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== 'string') {
    fail('Jawaban asisten AI kosong. Coba lagi nanti.', 'AI_FAILED', 502);
  }

  try {
    return JSON.parse(content) as Record<string, unknown>;
  } catch {
    fail('Jawaban asisten AI tidak dapat dibaca. Coba lagi nanti.', 'AI_FAILED', 502);
  }
}
