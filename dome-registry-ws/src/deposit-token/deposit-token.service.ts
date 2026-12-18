import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { createHash, randomBytes } from 'crypto';
import { isValidObjectId, Model, Types } from 'mongoose';
import { DepositToken, DepositTokenDocument } from './deposit-token.schema';
import { DepositTokenView, TOKEN_DAYS } from './deposit-token.dto';

// Tokens look like dome_ followed by 43 base64url characters (32 random bytes)
export const TOKEN_PATTERN = /^dome_[A-Za-z0-9_-]{43}$/;
// Most tokens one person can have at the same time
export const MAX_LIVE = 5;
const DAY = 86_400_000;
// lastUsed is written at most once every 5 minutes for a token
const TOUCH_MS = 5 * 60_000;

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export interface TokenOwner {
    _id: Types.ObjectId | string | number;
    orcid?: string;
}

@Injectable()
export class DepositTokenService {
    constructor(
        @InjectModel(DepositToken.name) private readonly tokens: Model<DepositTokenDocument>,
    ) {}

    // The only time the token itself is returned
    async create(owner: TokenOwner, name: string, days: number): Promise<DepositTokenView & { token: string }> {
        if (!TOKEN_DAYS.includes(days)) days = 30;
        const full = new ConflictException(`You can have ${MAX_LIVE} tokens. Cancel one before you make another.`);
        if ((await this.countLive(owner)) >= MAX_LIVE) throw full;
        const token = `dome_${randomBytes(32).toString('base64url')}`;
        const created = new Date();
        const row = await this.tokens.create({
            user: new Types.ObjectId(String(owner._id)),
            orcid: owner.orcid ?? '',
            name,
            hash: hashToken(token),
            created,
            expires: new Date(created.getTime() + days * DAY),
        });
        // Two requests at the same time can both pass the first count
        if ((await this.countLive(owner)) > MAX_LIVE) {
            await this.tokens.deleteOne({ _id: row._id });
            throw full;
        }
        return { ...view(row), token };
    }

    // The person's tokens that still work, newest first
    async list(owner: TokenOwner): Promise<DepositTokenView[]> {
        const rows = await this.tokens.find(this.live(owner)).sort({ created: -1 }).limit(50).exec();
        return rows.map(view);
    }

    // Cancel one of the person's own tokens. It stops working at once.
    async revoke(owner: TokenOwner, id: string): Promise<void> {
        const missing = new NotFoundException('This token was not found and may already be cancelled.');
        if (!isValidObjectId(id)) throw missing;
        const result = await this.tokens.updateOne(
            { _id: id, user: new Types.ObjectId(String(owner._id)), revoked: { $exists: false } },
            { $set: { revoked: new Date() } },
        );
        if (result.modifiedCount !== 1) throw missing;
    }

    // The id of the person who owns a live token, or null
    async verify(token: string): Promise<Types.ObjectId | null> {
        if (typeof token !== 'string' || !TOKEN_PATTERN.test(token)) return null;
        const row = await this.tokens.findOne({ hash: hashToken(token) }).exec();
        if (!row) return null;
        const now = Date.now();
        if (row.revoked || !(row.expires instanceof Date) || row.expires.getTime() <= now) return null;
        if (now - (row.lastUsed?.getTime() ?? 0) > TOUCH_MS) {
            await this.tokens.updateOne({ _id: row._id }, { $set: { lastUsed: new Date(now) } });
        }
        return row.user;
    }

    private live(owner: TokenOwner) {
        return {
            user: new Types.ObjectId(String(owner._id)),
            expires: { $gt: new Date() },
            revoked: { $exists: false },
        };
    }

    private countLive(owner: TokenOwner): Promise<number> {
        return this.tokens.countDocuments(this.live(owner)).exec();
    }
}

const view = (t: DepositToken & { _id: unknown }): DepositTokenView => ({
    id: String(t._id),
    name: t.name,
    created: t.created.toISOString(),
    expires: t.expires.toISOString(),
    lastUsed: t.lastUsed ? t.lastUsed.toISOString() : null,
});
