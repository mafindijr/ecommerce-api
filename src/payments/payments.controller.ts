import {
  Controller,
  Post,
  Param,
  ParseIntPipe,
  UseGuards,
  Req,
} from '@nestjs/common';

import { PaymentsService } from './payments.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';

@Controller('payments')
@UseGuards(JwtAuthGuard)
export class PaymentsController {

  constructor(
    private readonly paymentsService: PaymentsService,
  ) {}

  @Post('initialize/:orderId')
  initializePayment(
    @Param('orderId', ParseIntPipe) orderId: number,
    @Req() req: any,
  ) {
    return this.paymentsService.initializePayment(
      orderId,
      req.user.id,
    );
  }
  
}