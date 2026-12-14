import { Injectable, InternalServerErrorException, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Client, handle_file } from '@gradio/client';

interface GradioConfig {
  url: string;
  username: string;
  password: string;
}

// DOME sections and their fields, as stored by the review collection
export const DOME_FIELDS = {
  publication: ['title', 'authors', 'journal', 'year', 'doi', 'pmid', 'pmcid', 'tags'],
  dataset: ['provenance', 'splits', 'redundancy', 'availability'],
  optimization: ['algorithm', 'meta', 'encoding', 'parameters', 'features', 'fitting', 'regularization', 'config'],
  model: ['interpretability', 'output', 'duration', 'availability'],
  evaluation: ['method', 'measure', 'comparison', 'confidence', 'availability'],
} as const;

// Order of the outputs returned by the Copilot's /generate_dome endpoint
// (one string per field; a JSON file with the same content follows them)
export const COPILOT_OUTPUT_ORDER: [DomeSection, string][] = [
  ['publication', 'title'], ['publication', 'authors'], ['publication', 'journal'], ['publication', 'year'],
  ['publication', 'pmid'], ['publication', 'pmcid'], ['publication', 'doi'], ['publication', 'tags'],
  ['dataset', 'provenance'], ['dataset', 'splits'], ['dataset', 'redundancy'], ['dataset', 'availability'],
  ['optimization', 'algorithm'], ['optimization', 'meta'], ['optimization', 'encoding'], ['optimization', 'parameters'],
  ['optimization', 'features'], ['optimization', 'fitting'], ['optimization', 'regularization'], ['optimization', 'config'],
  ['model', 'interpretability'], ['model', 'output'], ['model', 'duration'], ['model', 'availability'],
  ['evaluation', 'method'], ['evaluation', 'measure'], ['evaluation', 'comparison'], ['evaluation', 'confidence'],
  ['evaluation', 'availability'],
];

export type DomeSection = keyof typeof DOME_FIELDS;
export type DomeDraft = Record<DomeSection, Record<string, string>>;

export interface CopilotInputFile {
  buffer: Buffer;
  name: string;
}

export interface CopilotResult {
  // Generated annotation, shaped like a review (publication, dataset, ...)
  review: DomeDraft;
  // Number of DOME fields that were filled from the Copilot output
  filled: number;
  // Raw Gradio output, useful for debugging when the mapping misses fields
  raw: unknown;
}

@Injectable()
export class DomeCopilotService {
  private readonly logger = new Logger(DomeCopilotService.name);

  constructor(private readonly configService: ConfigService) {}

  private gradioConfig(): GradioConfig {
    const config = this.configService.get<GradioConfig>('gradio');
    if (!config?.url || !config.username || !config.password) {
      throw new InternalServerErrorException(
        'Gradio configuration (gradio.url, gradio.username, gradio.password) is missing.'
      );
    }
    return config;
  }

  // Send the article PDF (first) and any supplementary PDFs to the Copilot
  async extractData(pdfs: CopilotInputFile[], doi: string): Promise<CopilotResult> {
    let raw: unknown;
    try {
      const { url, username, password } = this.gradioConfig();
      const app = await Client.connect(url, {
        auth: [username, password],
      });

      const files = pdfs.map(({ buffer, name }) =>
        handle_file(new File([new Uint8Array(buffer)], name || 'document.pdf', { type: 'application/pdf' }))
      );
      const result = await app.predict('/generate_dome', [files, doi]);
      raw = result.data;
    } catch (error: any) {
      this.logger.error('Gradio Connection Error', error?.stack ?? error);
      throw new InternalServerErrorException(
        error?.message || 'Failed to process data through Gradio.'
      );
    }

    const { review, filled } = this.toDomeDraft(raw, doi);
    if (filled === 0) {
      this.logger.warn(`Copilot output could not be mapped to DOME fields: ${JSON.stringify(raw)?.slice(0, 2000)}`);
    }
    return { review, filled, raw };
  }

  // Convert the Gradio output into a review-shaped object.
  // The Copilot output format is matched loosely: nested sections ({dataset: {provenance}}),
  // flat dotted keys ({"dataset.provenance"}), JSON strings (optionally in ``` fences)
  // and Gradio component updates ({value: ...}) are all accepted, with case-insensitive keys.
  private toDomeDraft(raw: unknown, doi: string): { review: DomeDraft; filled: number } {
    const review = Object.fromEntries(
      Object.entries(DOME_FIELDS).map(([section, fields]) => [
        section,
        Object.fromEntries(fields.map((field) => [field, ''])),
      ])
    ) as DomeDraft;

    let filled = 0;

    // Positional output: one string per DOME field, in COPILOT_OUTPUT_ORDER
    const outputs = Array.isArray(raw) ? raw : [];
    if (outputs.length >= COPILOT_OUTPUT_ORDER.length &&
        outputs.slice(0, COPILOT_OUTPUT_ORDER.length).every((v) => v == null || typeof v === 'string')) {
      COPILOT_OUTPUT_ORDER.forEach(([section, field], i) => {
        let text = this.toText(outputs[i]);
        if (field === 'tags') text = this.bulletsToList(text);
        if (text) {
          review[section][field] = text;
          filled++;
        }
      });
    }

    for (const candidate of this.candidates(raw)) {
      const index = this.indexKeys(candidate);
      for (const [section, fields] of Object.entries(DOME_FIELDS) as [DomeSection, readonly string[]][]) {
        const nested = index.get(section);
        const nestedIndex = nested && typeof nested === 'object' ? this.indexKeys(nested) : undefined;
        for (const field of fields) {
          if (review[section][field]) continue;
          const value =
            nestedIndex?.get(field) ??
            index.get(`${section}.${field}`) ??
            index.get(`${section}/${field}`) ??
            index.get(`${section}_${field}`) ??
            index.get(`${section}:${field}`);
          const text = this.toText(value);
          if (text) {
            review[section][field] = text;
            filled++;
          }
        }
      }
    }

    if (!review.publication.doi && doi) review.publication.doi = doi;
    return { review, filled };
  }

  // "* a\n* b" -> "a, b" (tags are stored as a comma-separated list in the form)
  private bulletsToList(text: string): string {
    return text
      .split(/\r?\n|,/)
      .map((line) => line.replace(/^\s*[-*•]\s*/, '').replace(/\*\*/g, '').trim())
      .filter(Boolean)
      .join(', ');
  }

  // Yield every object found in the output (arrays are walked, JSON strings parsed)
  private *candidates(value: unknown, depth = 0): Generator<Record<string, unknown>> {
    if (depth > 4 || value == null) return;
    if (typeof value === 'string') {
      const parsed = this.parseJson(value);
      if (parsed !== undefined) yield* this.candidates(parsed, depth + 1);
      return;
    }
    if (Array.isArray(value)) {
      for (const item of value) yield* this.candidates(item, depth + 1);
      return;
    }
    if (typeof value === 'object') {
      const obj = value as Record<string, unknown>;
      yield obj;
      // Unwrap Gradio component updates and common wrappers
      for (const key of ['value', 'data', 'dome', 'result', 'output', 'annotation']) {
        if (key in obj) yield* this.candidates(obj[key], depth + 1);
      }
    }
  }

  private parseJson(text: string): unknown {
    const trimmed = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
    if (!/^[\[{]/.test(trimmed)) return undefined;
    try {
      return JSON.parse(trimmed);
    } catch {
      return undefined;
    }
  }

  // Map lower-cased, space-normalised keys to their values
  private indexKeys(obj: object): Map<string, unknown> {
    return new Map(
      Object.entries(obj).map(([key, value]) => [key.trim().toLowerCase().replace(/\s+/g, '_'), value])
    );
  }

  private toText(value: unknown): string {
    if (value == null) return '';
    if (typeof value === 'string') return value.trim();
    if (typeof value === 'number' || typeof value === 'boolean') return String(value);
    if (Array.isArray(value)) return value.map((v) => this.toText(v)).filter(Boolean).join(', ');
    if (typeof value === 'object') {
      const obj = value as Record<string, unknown>;
      for (const key of ['value', 'answer', 'text', 'content']) {
        if (key in obj) return this.toText(obj[key]);
      }
      return JSON.stringify(value);
    }
    return '';
  }
}
