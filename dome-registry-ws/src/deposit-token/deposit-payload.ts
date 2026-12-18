import { BadRequestException } from '@nestjs/common';

// The DOME fields a deposit may fill, section by section. Anything else in the
// request body (for example public, user, shortid or _id) is left out.
export const DEPOSIT_FIELDS = {
    publication: ['title', 'authors', 'journal', 'year', 'doi', 'pmid', 'pmcid'],
    dataset: ['provenance', 'splits', 'redundancy', 'availability'],
    optimization: ['algorithm', 'meta', 'encoding', 'parameters', 'features', 'fitting', 'regularization', 'config'],
    model: ['interpretability', 'output', 'duration', 'availability'],
    evaluation: ['method', 'measure', 'comparison', 'confidence', 'availability'],
} as const;

export type DepositSection = keyof typeof DEPOSIT_FIELDS;

// Longest text kept for one field, and most tags
const MAX_FIELD = 20_000;
const MAX_TAGS = 30;
const MAX_TAG = 100;

const text = (value: unknown): string => {
    if (value == null) return '';
    if (typeof value === 'number' || typeof value === 'boolean') return String(value);
    if (typeof value !== 'string') return '';
    return value.trim().slice(0, MAX_FIELD);
};

const tags = (value: unknown): string[] => {
    const items = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : [];
    return items
        .filter((t): t is string => typeof t === 'string')
        .map((t) => t.trim().slice(0, MAX_TAG))
        .filter(Boolean)
        .slice(0, MAX_TAGS);
};

// Builds the entry to save from a deposit body, keeping only known DOME fields as text.
export function toDepositReview(body: unknown): Record<string, any> {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
        throw new BadRequestException('Send the entry as a JSON object with publication, dataset, optimization, model and evaluation.');
    }
    const input = body as Record<string, any>;
    const review: Record<string, any> = {};
    for (const [section, fields] of Object.entries(DEPOSIT_FIELDS) as [DepositSection, readonly string[]][]) {
        const given = input[section] && typeof input[section] === 'object' ? input[section] : {};
        review[section] = Object.fromEntries(fields.map((field) => [field, text(given[field])]));
    }
    review.publication.tags = tags(input.publication?.tags);
    if (!review.publication.title) {
        throw new BadRequestException('The entry needs a publication title.');
    }
    // Same as entries saved from the Registry's own Copilot page
    review.isAiGenerated = true;
    return review;
}
