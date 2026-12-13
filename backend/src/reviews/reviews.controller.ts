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
  @Roles('pencari')
  @Post('services/:id/reviews')
  async create(
    @Param('id') serviceId: string,
    @Body() body: ReviewDto,
    @Req() request: AuthRequest,
  ) {
    return this.save(serviceId, body, request);
  }
  @Roles('pencari')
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
  @Roles('pencari')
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
