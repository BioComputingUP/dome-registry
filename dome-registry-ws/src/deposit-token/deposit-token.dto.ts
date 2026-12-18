import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsInt, IsString, Length } from 'class-validator';

export const TOKEN_DAYS = [7, 30, 60, 90];

export class CreateDepositTokenDto {
    @ApiProperty({ description: 'A name to recognise the token by, such as "DOME Copilot"', maxLength: 60 })
    @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
    @IsString()
    @Length(1, 60)
    name: string;

    @ApiProperty({ description: 'Days until the token ends', enum: TOKEN_DAYS, default: 30 })
    @IsInt()
    @IsIn(TOKEN_DAYS)
    days: number = 30;
}

export interface DepositTokenView {
    id: string;
    name: string;
    created: string;
    expires: string;
    lastUsed: string | null;
}
