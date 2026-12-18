import { Body, Controller, Get, HttpException, HttpStatus, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ReviewService } from '../review/review.service';
import { User } from '../user/user.decorator';
import { toDepositReview } from './deposit-payload';
import { DepositTokenGuard } from './deposit-token.guard';

// Most deposits one person can make in an hour
export const DEPOSITS_PER_HOUR = 30;
const HOUR = 3_600_000;

// Saves an entry with a deposition token. The entry is private and belongs to the
// token's owner, exactly as if they had saved it on the Registry's Copilot page.
@ApiTags('deposition tokens')
@ApiBearerAuth()
@Controller('deposit')
@UseGuards(DepositTokenGuard)
export class DepositController {
    private readonly recent = new Map<string, number[]>();

    constructor(private readonly reviews: ReviewService) {}

    @Get()
    @ApiOperation({ summary: 'Check a deposition token: whose it is' })
    whoami(@User() user) {
        return { name: user.name ?? '', orcid: user.orcid ?? '' };
    }

    @Post()
    @ApiOperation({ summary: 'Save a private entry with a deposition token (Authorization: Bearer dome_...)' })
    async deposit(@User() user, @Body() body: unknown) {
        this.limit(String(user._id));
        const { review } = await this.reviews.create(toDepositReview(body) as any, user);
        return { shortid: review.shortid, uuid: review.uuid, public: false };
    }

    private limit(key: string): void {
        const now = Date.now();
        const times = (this.recent.get(key) ?? []).filter((t) => now - t < HOUR);
        if (times.length >= DEPOSITS_PER_HOUR) {
            throw new HttpException(`You can save ${DEPOSITS_PER_HOUR} entries an hour with a token. Try again later.`, HttpStatus.TOO_MANY_REQUESTS);
        }
        times.push(now);
        this.recent.set(key, times);
    }
}
