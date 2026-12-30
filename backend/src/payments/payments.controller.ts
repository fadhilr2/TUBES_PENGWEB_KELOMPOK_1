import { Body, Controller, Get, HttpCode, Param, Post, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { AuthRequest, Public, Roles } from '../auth/access';
import { PaymentsService } from './payments.service';

@ApiTags('Midtrans')
@Controller('payments')
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}
  @Public() @Get('config') config() {
    return {
      midtransEnabled: Boolean(process.env.MIDTRANS_SERVER_KEY),
      demoEnabled: process.env.PAYMENT_DEMO_ENABLED === 'true',
      sandbox: process.env.MIDTRANS_IS_PRODUCTION !== 'true',
    };
  }
  @Roles('pencari', 'penyedia')
  @Post('orders/:id/checkout')
  @HttpCode(200)
  checkout(@Param('id') id: string, @Req() request: AuthRequest) {
    return this.payments.checkout(id, request.user.id);
  }
  @Roles('pencari', 'penyedia')
  @Post('orders/:id/sync')
  @HttpCode(200)
  sync(@Param('id') id: string, @Req() request: AuthRequest) {
    return this.payments.sync(id, request.user.id);
  }
  @Public()
  @Post('midtrans/notification')
  @HttpCode(200)
  notification(@Body() body: Record<string, unknown>) {
    return this.payments.notification(body);
  }
}
