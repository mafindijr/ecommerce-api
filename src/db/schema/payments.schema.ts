import {
    integer,
    pgEnum,
    pgTable,
    varchar,
    text,
    timestamp,
    uniqueIndex,
    index,
} from 'drizzle-orm/pg-core';

import { orders } from './orders.shema';


export const paymentStatusEnum = pgEnum('payment_status', [
    'PENDING',
    'SUCCESS',
    'FAILED',
    'ABANDONED',
    'REVERSED',
    'REFUNDED',
]);

export const paymentProviderEnum = pgEnum('payment_provider', [
    'PAYSTACK',
]);

export const payments = pgTable(
    'payments',
    {
        id: integer().primaryKey().generatedAlwaysAsIdentity(),

        orderId: integer().notNull().references(() => orders.id),

        reference: varchar({ length: 100 }).notNull(),

        provider: paymentProviderEnum().notNull().default('PAYSTACK'),

        amount: integer().notNull(),

        currency: varchar({ length: 3 }).notNull().default('NGN'),

        status: paymentStatusEnum().notNull().default('PENDING'),

        authorizationUrl: text(),

        accessCode: varchar({ length: 100 }),

        gatewayTransactionId: varchar({ length: 64 }),

        paidAt: timestamp(),

        failureReason: text(),

        createdAt: timestamp().defaultNow().notNull(),

        updatedAt: timestamp().defaultNow().notNull(),

    }, 
    (table) => [
        uniqueIndex('payments_reference_unique').on(table.reference),
        index('payments_order_id_idx').on(table.orderId),
    ]
);