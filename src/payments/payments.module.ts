import { Module } from '@nestjs/common';
import { PassportModule } from '@nestjs/passport';

import { PaymentsService } from './payments.service';
import { PaymentsController } from './payments.controller';
import { DatabaseModule } from '../db/database.module';
import { PaystackService } from './paystack.service';

@Module({
  imports: [
    DatabaseModule,

    PassportModule.register({
        defaultStrategy: 'jwt',
    }),
  ],
  controllers: [PaymentsController],
  providers: [PaymentsService, PaystackService],
  exports: [PaymentsService, PaystackService],
})
export class PaymentsModule {}