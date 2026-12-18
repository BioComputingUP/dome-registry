import { BadRequestException } from '@nestjs/common';
import { DEPOSIT_FIELDS, toDepositReview } from './deposit-payload';

describe('toDepositReview', () => {
    const body = {
        publication: { title: '  A paper ', authors: 'A. Person', year: 2024, tags: 'ml, proteins ,, ' },
        dataset: { provenance: 'UniProt', splits: { not: 'text' } },
        model: { output: 'Classification' },
    };

    it('keeps the known fields as trimmed text and fills the rest with empty text', () => {
        const review = toDepositReview(body);
        expect(review.publication.title).toBe('A paper');
        expect(review.publication.year).toBe('2024');
        expect(review.publication.tags).toEqual(['ml', 'proteins']);
        expect(review.dataset.provenance).toBe('UniProt');
        expect(review.dataset.splits).toBe('');
        for (const [section, fields] of Object.entries(DEPOSIT_FIELDS)) {
            expect(Object.keys(review[section]).filter((k) => k !== 'tags').sort()).toEqual([...fields].sort());
        }
    });

    it('drops everything that is not a DOME field', () => {
        const review = toDepositReview({
            ...body,
            public: true,
            user: 'someone-else',
            shortid: 'x',
            _id: 'y',
            score: 99,
            publication: { ...body.publication, done: 9, $where: 'evil' },
        });
        expect(Object.keys(review).sort()).toEqual(
            ['dataset', 'evaluation', 'isAiGenerated', 'model', 'optimization', 'publication'],
        );
        expect(review.publication.done).toBeUndefined();
        expect(review.publication.$where).toBeUndefined();
    });

    it('marks the entry as made with AI, like the Copilot page does', () => {
        expect(toDepositReview(body).isAiGenerated).toBe(true);
    });

    it('accepts tags as a list and caps long text', () => {
        const review = toDepositReview({
            publication: { title: 'T', tags: ['a', 3, ' b '], authors: 'x'.repeat(30_000) },
        });
        expect(review.publication.tags).toEqual(['a', 'b']);
        expect(review.publication.authors.length).toBe(20_000);
    });

    it('refuses a body without a title, or that is not an object', () => {
        expect(() => toDepositReview({ publication: { title: '  ' } })).toThrow(BadRequestException);
        expect(() => toDepositReview([])).toThrow(BadRequestException);
        expect(() => toDepositReview(null)).toThrow(BadRequestException);
    });
});
