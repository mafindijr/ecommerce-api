import {
    BadGatewayException,
    Injectable,
    InternalServerErrorException
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

interface PaystackInitializePayload {
  email: string;
  amount: number;
  reference: string;
  currency: 'NGN';
  metadata?: Record<string, unknown>;
}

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
export class PaystackService {

    private readonly secretKey: string;
    private readonly baseUrl: string;

    constructor(private readonly configService: ConfigService) {
        this.secretKey =
            this.configService.get<string>('PAYSTACK_SECRET_KEY') ?? '';

        this.baseUrl =
            this.configService.get<string>('PAYSTACK_BASE_URL') ??
            'https://api.paystack.co';

        if (!this.secretKey) {
            throw new InternalServerErrorException(
                'Paystack secret key is not configured',
            );
        }
    }

    async initializeTransaction (
        payLoad: PaystackInitializePayload
    ) {
        let response: Response;

        try {
            response = await fetch(
                `${this.baseUrl}/transaction/initialize`,
                {
                    method: 'POST',
                    headers: {
                        Authorization: `Bearer ${this.secretKey}`,
                        'Content-Type': 'application/json',
                    },

                    body: JSON.stringify(payLoad),
                },
            );
        } catch {
            throw new BadGatewayException('Unable to connect to payStack');
        }

        let result: PaystackInitializeResponse;

        try {
            result = (await response.json()) as PaystackInitializeResponse;
        } catch {
            throw new BadGatewayException(
                'Invalid response received from Paystack',
            );
        }

        if (!response.ok || !result.status || !result.data) {
            throw new BadGatewayException (
                result.message || 'Paystack inialization failed',
            );
        }

        return result.data;
    }
}