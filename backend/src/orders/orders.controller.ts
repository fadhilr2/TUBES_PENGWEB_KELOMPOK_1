import { Body, Controller, Delete, Get, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { AuthRequest, Roles } from '../auth/access';
import { DecisionDto, DeliveryDto, OrderDto, OrderQuery, PaymentDto } from '../common/dto';
import { OrdersService } from './orders.service';
import { ComplaintDraftDto } from './complaint-draft.dto';

@ApiTags('Orders')
@Roles('pencari', 'penyedia')
@Controller('orders')
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}
  @Get() list(@Query() query: OrderQuery, @Req() request: AuthRequest) {
    return this.orders.list(request.user, query);
  }
  @Get(':id') detail(@Param('id') id: string, @Req() request: AuthRequest) {
    return this.orders.detail(id, request.user);
  }
  @Roles('pencari') @Post() create(@Body() body: OrderDto, @Req() request: AuthRequest) {
    return this.orders.create(request.user, body);
  }
  @Post(':id/payment') @HttpCode(200) payment(
    @Param('id') id: string,
    @Body() body: PaymentDto,
    @Req() request: AuthRequest,
  ) {
    return this.orders.payment(id, request.user.id, body.success);
  }
  @Post(':id/cancel') @HttpCode(200) cancel(@Param('id') id: string, @Req() request: AuthRequest) {
    return this.orders.cancel(id, request.user.id);
  }
  @Roles('penyedia') @Post(':id/delivery') @HttpCode(200) deliver(
    @Param('id') id: string,
    @Body() body: DeliveryDto,
    @Req() request: AuthRequest,
  ) {
    return this.orders.deliver(id, request.user.id, body.resultUrl);
  }
  @Post(':id/decision') @HttpCode(200) decide(
    @Param('id') id: string,
    @Body() body: DecisionDto,
    @Req() request: AuthRequest,
  ) {
    return this.orders.decide(id, request.user.id, body);
  }
  @Roles('pencari') @Post(':id/complaint-draft') @HttpCode(200) draftComplaint(
    @Param('id') id: string,
    @Body() body: ComplaintDraftDto,
    @Req() request: AuthRequest,
  ) {
    return this.orders.draftComplaint(id, request.user.id, body.notes);
  }
  @Delete(':id/history') @HttpCode(204) hide(@Param('id') id: string, @Req() request: AuthRequest) {
    return this.orders.hide(id, request.user.id);
  }
}
