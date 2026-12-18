import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import * as mongoose from 'mongoose';

export type DepositTokenDocument = DepositToken & mongoose.Document;

// A personal token that lets a program, such as DOME Copilot, save private
// entries for one person. Only a SHA-256 hash of the token is stored.
@Schema({ collection: 'deposittokens' })
export class DepositToken {
    @Prop({ type: mongoose.Schema.Types.ObjectId, required: true, index: true })
    user: mongoose.Types.ObjectId;

    @Prop({ type: String, required: true })
    orcid: string;

    @Prop({ type: String, required: true })
    name: string;

    @Prop({ type: String, required: true, unique: true })
    hash: string;

    @Prop({ type: Date, required: true })
    created: Date;

    @Prop({ type: Date, required: true })
    expires: Date;

    @Prop({ type: Date, required: false })
    revoked?: Date;

    @Prop({ type: Date, required: false })
    lastUsed?: Date;
}

export const DepositTokenSchema = SchemaFactory.createForClass(DepositToken);
