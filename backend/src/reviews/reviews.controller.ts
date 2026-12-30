import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { DatabaseService } from '../database/database.service';
import { AuthRequest, Public, Roles } from '../auth/access';
import { PageQuery, ReviewDto } from '../common/dto';
import {
  available,
  fail,
  log,
  missing,
  paginate,
  publicUser,
  publicUserSelect,
} from '../common/domain';

const summaryInstructions = [
  'Ringkas ulasan pelanggan untuk jasa digital dalam bahasa Indonesia.',
  'Sebutkan poin positif dan catatan perbaikan jika memang ada di ulasan.',
  'Jangan mengarang fakta, angka, atau detail di luar isi ulasan.',
  'Tulis ringkasan singkat dan jelas dalam teks biasa.',
].join(' ');

interface GeminiResponse {
  candidates?: Array<{
    finishReason?: string;
    content?: { parts?: Array<{ text?: string; thought?: boolean }> };
  }>;
}

@ApiTags('Reviews')
@Controller()
export class ReviewsController {
  constructor(private readonly database: DatabaseService) {}
  @Public()
  @Get('services/:id/reviews')
  async list(@Param('id') serviceId: string, @Query() query: PageQuery) {
    if (!(await this.database.service.findFirst({ where: { id: serviceId, ...available } }))) {
      missing();
    }
    const rows = await this.database.review.findMany({
      where: { serviceId },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      include: { user: { select: publicUserSelect } },
    });
    return paginate(
      rows.map((review) => ({ ...review, user: publicUser(review.user) })),
      query,
    );
  }
  @Public()
  @Get('services/:id/reviews/summary')
  async summary(@Param('id') serviceId: string) {
    const service = await this.database.service.findFirst({
      where: { id: serviceId, ...available },
      select: { id: true, title: true },
    });
    if (!service) {
      missing();
    }
    const reviews = await this.database.review.findMany({
      where: { serviceId },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      take: 20,
      select: { rating: true, comment: true },
    });
    if (reviews.length === 0) {
      return {
        serviceId,
        reviewCount: 0,
        summary: 'Belum ada ulasan untuk diringkas.',
      };
    }
    const key = process.env.GEMINI_API_KEY?.trim();
    if (!key) {
      fail('Gemini belum dikonfigurasi.', 'AI_UNAVAILABLE', 503);
    }
    const model = process.env.GEMINI_MODEL?.trim() || 'gemini-flash-latest';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    const prompt = [
      `Jasa: ${service.title}`,
      ...reviews.map((item, index) => `${index + 1}. Rating ${item.rating}/5: ${item.comment}`),
    ].join('\n');
    const signal = AbortSignal.timeout(95000);
    let response: Response;
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: summaryInstructions }] },
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: {
            thinkingConfig: { thinkingLevel: 'LOW' },
            maxOutputTokens: 1024,
            responseMimeType: 'application/json',
            responseSchema: {
              type: 'OBJECT',
              properties: { summary: { type: 'STRING' } },
              required: ['summary'],
            },
          },
        }),
        redirect: 'error',
        signal,
      });
    } catch {
      if (signal.aborted) {
        fail('Gemini terlalu lama merespons. Coba lagi nanti.', 'AI_TIMEOUT', 504);
      }
      fail('Gemini belum bisa dihubungi. Coba lagi nanti.', 'AI_UNAVAILABLE', 503);
    }
    if (!response.ok) {
      fail('Gemini sedang tidak tersedia. Coba lagi nanti.', 'AI_UNAVAILABLE', 503);
    }
    let suggestion: unknown;
    try {
      const payload = (await response.json()) as GeminiResponse;
      const candidate = payload.candidates?.[0];
      if (candidate?.finishReason === 'STOP') {
        const text = candidate.content?.parts
          ?.filter((part) => !part.thought)
          .map((part) => part.text)
          .join('');
        if (text) suggestion = JSON.parse(text)?.summary;
      }
    } catch {
      if (signal.aborted) {
        fail('Gemini terlalu lama merespons. Coba lagi nanti.', 'AI_TIMEOUT', 504);
      }
    }
    const summary = typeof suggestion === 'string' ? suggestion.trim() : '';
    if (summary.length < 10 || summary.length > 5000) {
      fail('Gemini belum menghasilkan ringkasan yang bisa dipakai.', 'AI_INVALID_RESULT', 502);
    }
    return {
      serviceId,
      reviewCount: reviews.length,
      summary,
    };
  }
  @Roles('pencari', 'penyedia')
  @Post('services/:id/reviews')
  async create(
    @Param('id') serviceId: string,
    @Body() body: ReviewDto,
    @Req() request: AuthRequest,
  ) {
    return this.save(serviceId, body, request);
  }
  @Roles('pencari', 'penyedia')
  @Patch('reviews/:id')
  async update(@Param('id') id: string, @Body() body: ReviewDto, @Req() request: AuthRequest) {
    const existing = await this.database.review.findFirst({
      where: { id, userId: request.user.id },
    });
    if (!existing) {
      missing();
    }
    return this.save(existing.serviceId, body, request, id);
  }
  private save(serviceId: string, body: ReviewDto, request: AuthRequest, id?: string) {
    return this.database.transaction(async (transaction) => {
      const service = await transaction.service.findFirst({
        where: { id: serviceId, ...available },
      });
      if (!service) {
        missing();
      }
      if (service.ownerId === request.user.id) {
        fail('Tidak dapat mengulas jasa sendiri.');
      }
      const result = id
        ? await transaction.review.update({ where: { id, userId: request.user.id }, data: body })
        : await transaction.review.create({
            data: { ...body, serviceId, userId: request.user.id },
          });
      await log(
        transaction,
        request.user.id,
        'ulasan_disimpan',
        `Ulasan untuk ${service.title} disimpan.`,
      );
      return result;
    });
  }
  @Roles('pencari', 'penyedia')
  @Delete('reviews/:id')
  @HttpCode(204)
  async remove(@Param('id') id: string, @Req() request: AuthRequest) {
    await this.database.transaction(async (transaction) => {
      if (!(await transaction.review.findFirst({ where: { id, userId: request.user.id } }))) {
        missing();
      }
      await transaction.review.delete({ where: { id } });
      await log(transaction, request.user.id, 'ulasan_dihapus', `Ulasan ${id} dihapus.`);
    });
  }
}
