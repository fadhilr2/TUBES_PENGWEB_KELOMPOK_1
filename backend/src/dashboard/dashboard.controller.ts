import { Controller, Get, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { AuthRequest, Roles } from '../auth/access';
import { DatabaseService } from '../database/database.service';
import { serviceDto, serviceInclude, publicUser, publicUserSelect } from '../common/domain';

@ApiTags('Dashboard')
@Roles('penyedia')
@Controller('dashboard')
export class DashboardController {
  constructor(private readonly database: DatabaseService) {}
  @Get('provider')
  async provider(@Req() request: AuthRequest) {
    const [services, orders, reviews] = await this.database.$transaction([
      this.database.service.findMany({
        where: { ownerId: request.user.id, deletedAt: null },
        include: serviceInclude,
      }),
      this.database.order.findMany({ where: { sellerId: request.user.id } }),
      this.database.review.findMany({
        where: { service: { ownerId: request.user.id, deletedAt: null } },
        include: { user: { select: publicUserSelect } },
        orderBy: { createdAt: 'desc' },
      }),
    ]);
    let purchaseCount = 0;
    let completedCount = 0;
    let refundCount = 0;
    let revenue = 0;
    for (const order of orders) {
      if (order.status === 'menunggu_pembayaran' || order.status === 'dibatalkan') {
        continue;
      }
      purchaseCount++;
      if (order.status === 'selesai') {
        completedCount++;
        revenue += order.price;
      }
      if (order.status === 'direfund') {
        refundCount++;
      }
    }

    const perService = [];
    const serviceData = [];
    for (const service of services) {
      let purchases = 0;
      let serviceRevenue = 0;
      for (const order of orders) {
        if (
          order.serviceId !== service.id ||
          order.status === 'menunggu_pembayaran' ||
          order.status === 'dibatalkan'
        ) {
          continue;
        }
        purchases++;
        if (order.status === 'selesai') {
          serviceRevenue += order.price;
        }
      }
      perService.push({ serviceId: service.id, purchases, revenue: serviceRevenue });
      serviceData.push(serviceDto(service));
    }

    let totalRating = 0;
    for (const review of reviews) {
      totalRating += review.rating;
    }
    let averageRating = 0;
    if (reviews.length > 0) {
      averageRating = totalRating / reviews.length;
    }

    const distribution = [];
    for (const rating of [5, 4, 3, 2, 1]) {
      let count = 0;
      for (const review of reviews) {
        if (review.rating === rating) {
          count++;
        }
      }
      distribution.push({ rating, count });
    }

    const latestReviews = [];
    for (const review of reviews.slice(0, 5)) {
      latestReviews.push({ ...review, user: publicUser(review.user) });
    }
    return {
      balance: request.user.balance,
      purchaseCount,
      completedCount,
      refundCount,
      revenue,
      rating: averageRating,
      reviewCount: reviews.length,
      distribution,
      perService,
      latestReviews,
      services: serviceData,
    };
  }
}
