import { Injectable } from '@nestjs/common';
import { fail } from '../common/domain';

const spellCheckInstructions = {
  service: [
    'Perbaiki ejaan, tanda baca, kapitalisasi, dan tata bahasa Indonesia pada deskripsi jasa digital berikut.',
    'Pertahankan makna, gaya bahasa, poin layanan, pengalaman, dan seluruh informasi asli penjual.',
    'Jangan menambah janji, harga, durasi, tautan, atau informasi baru yang tidak ada di teks asli.',
    'Kembalikan hanya teks biasa yang sudah diperbaiki tanpa penjelasan tambahan.',
  ].join(' '),
  package: [
    'Perbaiki ejaan, tanda baca, kapitalisasi, dan tata bahasa Indonesia pada rincian paket jasa digital berikut.',
    'Pertahankan seluruh item hasil, jumlah revisi, format file, dan batasan asli penjual.',
    'Jangan menambah fitur, harga, revisi, tautan, atau informasi baru yang tidak ada di teks asli.',
    'Kembalikan hanya teks biasa yang sudah diperbaiki tanpa penjelasan tambahan.',
  ].join(' '),
};

interface GeminiResponse {
  candidates?: Array<{
    finishReason?: string;
    content?: { parts?: Array<{ text?: string; thought?: boolean }> };
  }>;
}

@Injectable()
export class SpellCheckService {
  async correctText(text: string, target: 'service' | 'package') {
    const maxLength = target === 'package' ? 1500 : 5000;
    if (text.length > maxLength) {
      fail(`Teks maksimal ${maxLength} karakter.`, 'INVALID_REQUEST', 400);
    }

    const key = process.env.GEMINI_API_KEY?.trim();
    if (!key) {
      fail(
        'Gemini belum dikonfigurasi. Kamu tetap bisa menulis teks sendiri.',
        'AI_UNAVAILABLE',
        503,
      );
    }

    const model = process.env.GEMINI_MODEL?.trim() || 'gemini-flash-latest';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    const signal = AbortSignal.timeout(95000);

    let response: Response;
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: spellCheckInstructions[target] }] },
          contents: [{ role: 'user', parts: [{ text }] }],
          generationConfig: {
            thinkingConfig: { thinkingLevel: 'LOW' },
            maxOutputTokens: 2048,
            responseMimeType: 'application/json',
            responseSchema: {
              type: 'OBJECT',
              properties: { text: { type: 'STRING' } },
              required: ['text'],
            },
          },
        }),
        redirect: 'error',
        signal,
      });
    } catch {
      if (signal.aborted) {
        fail(
          'Gemini terlalu lama merespons. Coba lagi atau tulis teks sendiri.',
          'AI_TIMEOUT',
          504,
        );
      }
      fail('Gemini belum bisa dihubungi. Coba lagi nanti.', 'AI_UNAVAILABLE', 503);
    }

    if (!response.ok) {
      fail(
        'Gemini sedang tidak tersedia. Kamu tetap bisa menulis teks sendiri.',
        'AI_UNAVAILABLE',
        503,
      );
    }

    let suggestion: unknown;
    try {
      const payload = (await response.json()) as GeminiResponse;
      const candidate = payload.candidates?.[0];
      if (candidate?.finishReason === 'STOP') {
        const raw = candidate.content?.parts
          ?.filter((part) => !part.thought)
          .map((part) => part.text)
          .join('');
        if (raw) {
          suggestion = JSON.parse(raw)?.text;
        }
      }
    } catch {
      if (signal.aborted) {
        fail(
          'Gemini terlalu lama merespons. Coba lagi atau tulis teks sendiri.',
          'AI_TIMEOUT',
          504,
        );
      }
    }

    const correctedText = typeof suggestion === 'string' ? suggestion.trim() : '';
    if (correctedText.length < 3 || correctedText.length > maxLength) {
      fail(
        'Gemini belum menghasilkan teks yang bisa dipakai. Coba lagi.',
        'AI_INVALID_RESULT',
        502,
      );
    }

    return { text: correctedText };
  }
}
