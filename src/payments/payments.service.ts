import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';
import { and, eq, sql } from 'drizzle-orm';

import { DATABASE_CONNECTION } from '../db/database.module';
import type { Database } from '../db/database.module';

import {
  orders,
  users,
  payments,
  stockReservations,
} from '../db/schema';

interface PaystackInitializeResponse {
  status: boolean;
  message: string;
  data?: {
    authorization_url: string;
    access_code: string;
    reference: string;
  };
}

@Injectable()
export class PaymentsService {
  constructor(
    @Inject(DATABASE_CONNECTION)
    private readonly db: Database,
    private readonly configService: ConfigService,
  ) {}

  async initializePayment(orderId: number, userId: number) {

    // Phase 1: Validate and create the payment record.

    const result = await this.db.transaction(async (tx) => {

      // Lock the order to serialize payment initialization requests.

      const [order] = await tx
        .select()
        .from(orders)
        .where(eq(orders.id, orderId))
        .for('update');

      if (!order) {
        throw new NotFoundException('Order not found');
      }

      if (order.userId !== userId) {
        throw new NotFoundException('Order not found');
      }

      if (order.status !== 'PENDING') {
        throw new BadRequestException(
          'This order is not eligible for payment',
        );
      }

      if (order.total <= 0) {
        throw new BadRequestException('Invalid order amount');
      }

      // Check whether this order has already been paid.

      const [successfulPayment] = await tx
        .select()
        .from(payments)
        .where(
          and(
            eq(payments.orderId, orderId),
            eq(payments.status, 'SUCCESS'),
          ),
        )
        .limit(1);

      if (successfulPayment) {
        throw new ConflictException(
          'This order has already been paid',
        );
      }

      // Lock and validate the stock reservation.

      const [reservation] = await tx
        .select()
        .from(stockReservations)
        .where(eq(stockReservations.orderId, orderId))
        .for('update');

      if (!reservation || reservation.status !== 'ACTIVE') {
        throw new BadRequestException(
          'No active stock reservation found for this order',
        );
      }

      // Use PostgreSQL's clock to check reservation expiry.

      const [validReservation] = await tx
        .select({ id: stockReservations.id })
        .from(stockReservations)
        .where(
          and(
            eq(stockReservations.id, reservation.id),
            sql`${stockReservations.expiresAt} > NOW()`,
          ),
        );

      if (!validReservation) {
        throw new BadRequestException(
          'Your stock reservation has expired. Please create a new order.',
        );
      }

      // Retrieve the customer's email from the database.
      const [customer] = await tx
        .select({
          email: users.email,
        })
        .from(users)
        .where(eq(users.id, order.userId));

      if (!customer) {
        throw new NotFoundException('Customer not found');
      }

      // Reuse an existing pending payment if one exists.

      const [existingPayment] = await tx
        .select()
        .from(payments)
        .where(
          and(
            eq(payments.orderId, orderId),
            eq(payments.status, 'PENDING'),
          ),
        )
        .limit(1);

      if (existingPayment) {
        if (!existingPayment.authorizationUrl) {
          throw new ConflictException(
            'Payment initialization is already in progress. Please try again shortly.',
          );
        }

        return {
          payment: existingPayment,
          email: customer.email,
          shouldInitialize: false,
        };
      }

      // Generate a unique reference for this payment attempt.

      const reference = `PAY-${randomUUID()}`;

      const [payment] = await tx
        .insert(payments)
        .values({
          orderId,
          reference,
          amount: order.total,
          currency: 'NGN',
          status: 'PENDING',
        })
        .returning();

      return {
        payment,
        email: customer.email,
        shouldInitialize: true,
      };
    });

    // An existing checkout URL can be reused.
    if (!result.shouldInitialize) {
      return {
        message: 'Existing payment initialized',
        reference: result.payment.reference,
        authorizationUrl: result.payment.authorizationUrl,
        accessCode: result.payment.accessCode,
      };
    }

    // Phase 2: Initialize the transaction with Paystack.

    const secretKey = this.configService.getOrThrow<string>(
      'PAYSTACK_SECRET_KEY',
    );

    const baseUrl = this.configService
      .getOrThrow<string>('PAYSTACK_BASE_URL')
      .replace(/\/+$/, '');

    try {
      const response = await fetch(
        `${baseUrl}/transaction/initialize`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${secretKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            email: result.email,
            amount: result.payment.amount,
            currency: result.payment.currency,
            reference: result.payment.reference,
            metadata: {
              orderId: String(orderId),
              paymentId: String(result.payment.id),
            },
          }),
        },
      );

      const data =
        (await response.json()) as PaystackInitializeResponse;

      if (!response.ok || !data.status || !data.data) {
        throw new Error(data.message || 'Paystack initialization failed');
      }

      if (data.data.reference !== result.payment.reference) {
        throw new Error('Paystack returned an unexpected payment reference');
      }

      // Save the checkout details returned by Paystack.

      const [updatedPayment] = await this.db
        .update(payments)
        .set({
          authorizationUrl: data.data.authorization_url,
          accessCode: data.data.access_code,
          updatedAt: new Date(),
        })
        .where(eq(payments.id, result.payment.id))
        .returning();

      return {
        message: 'Payment initialized successfully',
        reference: updatedPayment.reference,
        authorizationUrl: updatedPayment.authorizationUrl,
        accessCode: updatedPayment.accessCode,
      };

    } catch (error) {

      // Mark the payment attempt as failed if initialization fails.
      
      await this.db
        .update(payments)
        .set({
          status: 'FAILED',
          failureReason:
            error instanceof Error
              ? error.message
              : 'Unknown Paystack initialization error',
          updatedAt: new Date(),
        })
        .where(eq(payments.id, result.payment.id));

      throw new BadGatewayException(
        error instanceof Error
          ? error.message
          : 'Unable to initialize payment with Paystack',
      );
    }
  }
}