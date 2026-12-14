import { Controller, Post, Body, UploadedFile, UseInterceptors, BadRequestException, UseGuards } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { DomeCopilotService } from './dome-copilot.service';
import { JwtAuthGuard } from '../jwt-auth/jwt-auth.guard';

// Maximum accepted PDF size (bytes)
const MAX_PDF_SIZE = 50 * 1024 * 1024;

@Controller('extraction')
export class DomeCopilotController {
  constructor(private readonly domeCopilotService: DomeCopilotService) {}

  // Generate a DOME annotation draft from a PDF and an optional DOI (nothing is saved)
  @Post('process')
  @UseGuards(JwtAuthGuard)
  @UseInterceptors(FileInterceptor('pdf', { limits: { fileSize: MAX_PDF_SIZE } }))
  async processDocument(
    @UploadedFile() file: Express.Multer.File,
    @Body('doi') doi: string,
  ) {
    if (!file) {
      throw new BadRequestException('PDF file is required.');
    }
    if (file.mimetype !== 'application/pdf') {
      throw new BadRequestException('Only PDF files are accepted.');
    }
    // DOI is optional (recommended: it helps the Copilot fill the publication details)
    const result = await this.domeCopilotService.extractData(file.buffer, doi?.trim() ?? '', file.originalname);

    return {
      success: true,
      data: result.review,
      filled: result.filled,
      raw: result.raw,
    };
  }
}
