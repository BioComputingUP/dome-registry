import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { UserService } from '../user/user.service';
import { DepositTokenService } from './deposit-token.service';

// Lets a request in only with "Authorization: Bearer dome_...", a live deposition token.
// A sign-in token (JWT) or the sign-in cookie is not accepted here, and a deposit
// token is not accepted anywhere else, because it is not a JWT.
@Injectable()
export class DepositTokenGuard implements CanActivate {
    constructor(
        private readonly tokens: DepositTokenService,
        private readonly users: UserService,
    ) {}

    async canActivate(context: ExecutionContext): Promise<boolean> {
        const req = context.switchToHttp().getRequest();
        const header: unknown = req.headers?.authorization;
        const match = typeof header === 'string' ? /^Bearer\s+(\S+)$/i.exec(header.trim()) : null;
        const refused = new UnauthorizedException(
            'A deposition token is needed. Make one under Deposition tokens in your DOME Registry menu.',
        );
        if (!match) throw refused;
        const userId = await this.tokens.verify(match[1]);
        if (!userId) throw new UnauthorizedException('This deposition token has ended, was cancelled or is not valid.');
        const user = await this.users.findById2(userId as any);
        if (!user) throw refused;
        req.user = user;
        return true;
    }
}
