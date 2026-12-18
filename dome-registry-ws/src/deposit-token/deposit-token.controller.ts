import { Body, Controller, Delete, Get, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../jwt-auth/jwt-auth.guard';
import { User } from '../user/user.decorator';
import { CreateDepositTokenDto } from './deposit-token.dto';
import { SameOriginGuard } from './same-origin.guard';
import { DepositTokenService } from './deposit-token.service';

// Deposition tokens of the person who is signed in with ORCID
@ApiTags('deposition tokens')
@Controller('user/tokens')
@UseGuards(SameOriginGuard, JwtAuthGuard)
export class DepositTokenController {
    constructor(private readonly tokens: DepositTokenService) {}

    @Get()
    @ApiOperation({ summary: 'List your deposition tokens that still work' })
    list(@User() user) {
        return this.tokens.list(user);
    }

    @Post()
    @ApiOperation({ summary: 'Make a deposition token. The token is shown only in this reply.' })
    create(@User() user, @Body() body: CreateDepositTokenDto) {
        return this.tokens.create(user, body.name, body.days);
    }

    @Delete(':id')
    @HttpCode(204)
    @ApiOperation({ summary: 'Cancel one of your deposition tokens. It stops working at once.' })
    async revoke(@User() user, @Param('id') id: string) {
        await this.tokens.revoke(user, id);
    }
}
