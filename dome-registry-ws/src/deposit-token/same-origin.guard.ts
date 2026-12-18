import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

// Token management uses the sign-in cookie, and the API answers cross-site requests with
// credentials. So a page on another site must not be able to make or read a token for the
// person who visits it. A request that says where it comes from (Origin) must come from the
// Registry's own website: the address in client.url, or the host the request was sent to.
@Injectable()
export class SameOriginGuard implements CanActivate {
    constructor(private readonly config: ConfigService) {}

    canActivate(context: ExecutionContext): boolean {
        const req = context.switchToHttp().getRequest();
        const origin: unknown = req.headers?.origin;
        if (origin === undefined) return true;
        const from = hostOf(origin);
        const allowed = new Set<string>();
        const site = hostOf(this.config.get<string>('client.url'));
        if (site) allowed.add(site);
        for (const name of ['x-forwarded-host', 'host']) {
            const value = req.headers?.[name];
            if (typeof value === 'string' && value) allowed.add(value.split(',')[0].trim().toLowerCase());
        }
        if (from && allowed.has(from)) return true;
        throw new ForbiddenException('Deposition tokens can only be managed on the DOME Registry website.');
    }
}

function hostOf(value: unknown): string {
    if (typeof value !== 'string' || !value) return '';
    try {
        return new URL(value).host.toLowerCase();
    } catch {
        return '';
    }
}
