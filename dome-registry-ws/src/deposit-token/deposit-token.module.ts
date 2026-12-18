import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ReviewModule } from '../review/review.module';
import { ReviewService } from '../review/review.service';
import { UserModule } from '../user/user.module';
import { DepositController } from './deposit.controller';
import { DepositTokenController } from './deposit-token.controller';
import { DepositToken, DepositTokenSchema } from './deposit-token.schema';
import { DepositTokenGuard } from './deposit-token.guard';
import { DepositTokenService } from './deposit-token.service';
import { SameOriginGuard } from './same-origin.guard';

// Deposition tokens: people make them in their menu, and programs such as DOME Copilot
// use them to save private entries for them. Nothing else in the Registry changes.
@Module({
    imports: [
        MongooseModule.forFeature([{ name: DepositToken.name, schema: DepositTokenSchema }]),
        ReviewModule,
        UserModule,
    ],
    controllers: [DepositTokenController, DepositController],
    providers: [DepositTokenService, DepositTokenGuard, SameOriginGuard, ReviewService],
})
export class DepositTokenModule {}
