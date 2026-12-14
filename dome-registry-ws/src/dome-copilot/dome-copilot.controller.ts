import { Controller, Post, Body, UploadedFiles, UseInterceptors, BadRequestException, UseGuards } from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import { DomeCopilotService } from './dome-copilot.service';
import { JwtAuthGuard } from '../jwt-auth/jwt-auth.guard';

// Maximum accepted size of each PDF (bytes)
const MAX_PDF_SIZE = 50 * 1024 * 1024;
// Maximum number of supplementary PDFs sent along with the main article
const MAX_SUPPLEMENTARY_FILES = 10;

@Controller('extraction')
export class DomeCopilotController {
  constructor(private readonly domeCopilotService: DomeCopilotService) {}

  // Generate a DOME annotation draft from the article PDF, optional supplementary PDFs
  // and an optional DOI (nothing is saved)
  @Post('process')
  @UseGuards(JwtAuthGuard)
  @UseInterceptors(FileFieldsInterceptor(
    [
      { name: 'pdf', maxCount: 1 },
      { name: 'supplementary', maxCount: MAX_SUPPLEMENTARY_FILES },
    ],
    { limits: { fileSize: MAX_PDF_SIZE } },
  ))
  async processDocument(
    @UploadedFiles() files: { pdf?: Express.Multer.File[]; supplementary?: Express.Multer.File[] },
    @Body('doi') doi: string,
  ) {
    const main = files?.pdf?.[0];
    if (!main) {
      throw new BadRequestException('PDF file is required.');
    }
    const supplementary = files?.supplementary ?? [];
    for (const file of [main, ...supplementary]) {
      if (file.mimetype !== 'application/pdf') {
        throw new BadRequestException(`Only PDF files are accepted (${file.originalname} is not a PDF).`);
      }
    }
    // The main article goes first, followed by the supplementary material.
    // DOI is optional (recommended: it helps the Copilot fill the publication details)
    const result = await this.domeCopilotService.extractData(
      [main, ...supplementary].map((file) => ({ buffer: file.buffer, name: file.originalname })),
      doi?.trim() ?? '',
    );

    return {
      success: true,
      data: result.review,
      filled: result.filled,
      raw: result.raw,
    };
  }
}
