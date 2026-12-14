import { Component, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { Router, RouterLink } from '@angular/router';
import { Subject, finalize, takeUntil } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { isValidField, Review } from 'dome-registry-core';

import { AuthService } from '../auth.service';
import { ReviewService } from '../review.service';
import { DomeCopilotService, DomeDraft, DomeSection } from './dome-copilot.service';

interface FieldDef {
  name: string;
  label: string;
  help: string;
  // Render as single-line input instead of textarea
  short?: boolean;
}

interface SectionDef {
  key: DomeSection;
  label: string;
  icon: string;
  fields: FieldDef[];
}

// Same sections and fields as the review edit form
export const SECTIONS: SectionDef[] = [
  {
    key: 'publication', label: 'Publication', icon: 'bi-file-earmark-text-fill', fields: [
      { name: 'title', label: 'Title', help: 'Title of the article' },
      { name: 'authors', label: 'Authors', help: 'Authors who contributed to the article' },
      { name: 'journal', label: 'Publication Journal', help: 'Name of the journal where the paper has been published', short: true },
      { name: 'year', label: 'Publication Year', help: 'Year of publication, as a number', short: true },
      { name: 'doi', label: 'DOI', help: 'DOI of the published article', short: true },
      { name: 'pmid', label: 'PMID', help: 'PubMed identifier of the article', short: true },
      { name: 'pmcid', label: 'EPMC ID', help: 'Europe PMC identifier of the article', short: true },
      { name: 'tags', label: 'Tags', help: 'Comma-separated tags related to the article', short: true },
    ],
  },
  {
    key: 'dataset', label: 'Dataset', icon: 'bi-database-fill', fields: [
      { name: 'provenance', label: 'Dataset Source', help: 'Source of the data, number of data points, and whether the data was used in previous papers or by the community.' },
      { name: 'splits', label: 'Dataset Splits', help: 'Number of data points in the training and test sets. Was a separate validation set used? Are the distributions different?' },
      { name: 'redundancy', label: 'Dataset Redundancy', help: 'How were the sets split? Are training and test sets independent, and how was this enforced?' },
      { name: 'availability', label: 'Dataset Availability', help: 'Are the data, including the splits, released in a public forum? If yes, where and how (license)?' },
    ],
  },
  {
    key: 'optimization', label: 'Optimization', icon: 'bi-gear-fill', fields: [
      { name: 'algorithm', label: 'Optimization Algorithm', help: 'What is the ML algorithm class used? Is it new? If yes, why was it chosen over better known alternatives?' },
      { name: 'meta', label: 'Meta-predictor', help: 'Does the model use data from other ML algorithms as input? If yes, which ones, and are their training data independent of the test data?' },
      { name: 'encoding', label: 'Data Encoding', help: 'How were the data encoded and pre-processed for the ML algorithm?' },
      { name: 'parameters', label: 'Input Parameters', help: 'How many parameters (p) are used in the model? How was p selected?' },
      { name: 'features', label: 'Input Features', help: 'How many features (f) are used as input? Was feature selection performed, and only on the training set?' },
      { name: 'fitting', label: 'Fitting Method', help: 'Is p much larger than the number of training points, or f large? How were over- and under-fitting ruled out?' },
      { name: 'regularization', label: 'Regularization Method', help: 'Were any overfitting prevention techniques used (for example, early stopping)?' },
      { name: 'config', label: 'Configuration Available', help: 'Are the hyper-parameter configurations, optimization schedule, model files and parameters reported? Where and how?' },
    ],
  },
  {
    key: 'model', label: 'Model', icon: 'bi-cpu-fill', fields: [
      { name: 'interpretability', label: 'Interpretability', help: 'Is the model black box or interpretable? If interpretable, give clear examples.' },
      { name: 'output', label: 'Output', help: 'Is the model classification or regression?' },
      { name: 'duration', label: 'Execution Time', help: 'How much time did the model take to run (for example, seconds on a desktop PC or HPC cluster)?', short: true },
      { name: 'availability', label: 'Software Availability', help: 'Is the source code released? Is a method to run the algorithm released? Where and how (license)?' },
    ],
  },
  {
    key: 'evaluation', label: 'Evaluation', icon: 'bi-clipboard-data-fill', fields: [
      { name: 'method', label: 'Evaluation Method', help: 'How was the method evaluated? (E.g. cross-validation, independent dataset, novel experiments)' },
      { name: 'measure', label: 'Performance Measures', help: 'Which performance metrics are reported? Is this set representative?' },
      { name: 'comparison', label: 'Methods Comparison', help: 'Was a comparison to publicly available methods on benchmark datasets, or to simpler baselines, performed?' },
      { name: 'confidence', label: 'Evaluation Confidence', help: 'Do the metrics have confidence intervals? Are the results statistically significant?' },
      { name: 'availability', label: 'Evaluation Availability', help: 'Are the raw evaluation files available? Where and how (license)?' },
    ],
  },
];

type Step = 'upload' | 'generating' | 'review';

@Component({
  selector: 'app-dome-copilot',
  templateUrl: './dome-copilot.component.html',
  styleUrls: ['./dome-copilot.component.scss'],
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, RouterLink],
})
export class DomeCopilotComponent implements OnDestroy {
  public readonly sections = SECTIONS;
  public readonly maxPdfSize = 50 * 1024 * 1024;
  public readonly maxSupplementary = 10;

  public step: Step = 'upload';
  public activeSection: DomeSection = 'publication';
  public pdf?: File;
  // Optional supplementary PDFs, sent to the Copilot after the main article
  public supplementary: File[] = [];
  public dragOver = false;
  public supplementaryDragOver = false;
  public error = '';
  public saving = false;
  public filled = 0;
  public raw: unknown;
  public elapsed = 0;

  public readonly uploadForm = this.formBuilder.nonNullable.group({
    doi: ['', [Validators.pattern(/^\s*(https?:\/\/(dx\.)?doi\.org\/)?10\.\d{4,9}\/\S+\s*$/i)]],
  });

  // Editable annotation, one group per DOME section
  public readonly draftForm: FormGroup = this.formBuilder.group(
    Object.fromEntries(SECTIONS.map((section) => [
      section.key,
      this.formBuilder.nonNullable.group(Object.fromEntries(section.fields.map((field) => [field.name, '']))),
    ]))
  );

  private timer?: ReturnType<typeof setInterval>;
  private readonly cancel$ = new Subject<void>();

  constructor(
    private readonly formBuilder: FormBuilder,
    private readonly copilotService: DomeCopilotService,
    private readonly reviewService: ReviewService,
    private readonly authService: AuthService,
    private readonly toastr: ToastrService,
    private readonly router: Router,
  ) {}

  public get user() {
    return this.authService.user;
  }

  public readonly login = this.authService.url;

  ngOnDestroy(): void {
    this.cancel$.next();
    this.stopTimer();
  }

  // ---------- Upload step ----------

  public onFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.setPdf(input.files?.[0]);
    input.value = '';
  }

  public onDrop(event: DragEvent): void {
    event.preventDefault();
    this.dragOver = false;
    this.setPdf(event.dataTransfer?.files?.[0]);
  }

  public onDragOver(event: DragEvent): void {
    event.preventDefault();
    this.dragOver = true;
  }

  public removePdf(): void {
    this.pdf = undefined;
  }

  private setPdf(file?: File): void {
    this.error = '';
    if (!file) return;
    const problem = this.checkPdf(file);
    if (problem) {
      this.error = problem;
      return;
    }
    this.pdf = file;
  }

  public onSupplementarySelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.addSupplementary(input.files);
    input.value = '';
  }

  public onSupplementaryDrop(event: DragEvent): void {
    event.preventDefault();
    this.supplementaryDragOver = false;
    this.addSupplementary(event.dataTransfer?.files);
  }

  public onSupplementaryDragOver(event: DragEvent): void {
    event.preventDefault();
    // Supplementary material can only be added once the paper is uploaded
    if (!this.pdf) {
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'none';
      return;
    }
    this.supplementaryDragOver = true;
  }

  public removeSupplementary(index: number): void {
    this.supplementary.splice(index, 1);
  }

  private addSupplementary(files?: FileList | null): void {
    this.error = '';
    if (!files?.length) return;
    if (!this.pdf) {
      this.error = 'Add the paper PDF before adding supplementary material.';
      return;
    }
    const problems: string[] = [];
    for (const file of Array.from(files)) {
      const problem = this.checkPdf(file);
      if (problem) {
        problems.push(problem);
        continue;
      }
      // Skip files that were already added
      if (this.supplementary.some((f) => f.name === file.name && f.size === file.size)) continue;
      if (this.supplementary.length >= this.maxSupplementary) {
        problems.push(`You can add up to ${this.maxSupplementary} supplementary files.`);
        break;
      }
      this.supplementary.push(file);
    }
    this.error = problems.join(' ');
  }

  // Returns an error message when the file is not an acceptable PDF
  private checkPdf(file: File): string {
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      return `${file.name} is not a PDF file.`;
    }
    if (file.size > this.maxPdfSize) {
      return `${file.name} is larger than 50 MB.`;
    }
    return '';
  }

  public generate(): void {
    this.uploadForm.markAllAsTouched();
    if (!this.pdf || this.uploadForm.invalid) return;

    const doi = this.normalizeDoi(this.uploadForm.controls.doi.value);
    this.error = '';
    this.step = 'generating';
    this.startTimer();

    this.copilotService.generate(this.pdf, this.supplementary, doi).pipe(
      takeUntil(this.cancel$),
      finalize(() => this.stopTimer()),
    ).subscribe({
      next: (response) => {
        this.filled = response.filled;
        this.raw = response.raw;
        this.loadDraft(response.data, doi);
        this.activeSection = 'publication';
        this.step = 'review';
        if (response.filled === 0) {
          this.toastr.warning('The Copilot answered, but no DOME field could be read from its output. You can still fill the form by hand.', 'Nothing extracted');
        } else {
          this.toastr.success(`${response.filled} fields were generated. Please review them before saving.`, 'Annotation ready');
        }
      },
      error: (err: HttpErrorResponse) => {
        this.step = 'upload';
        this.error = this.describeError(err);
      },
    });
  }

  public cancelGeneration(): void {
    this.cancel$.next();
    this.step = 'upload';
  }

  // ---------- Review step ----------

  public setActiveSection(section: DomeSection): void {
    this.activeSection = section;
  }

  public sectionScore(section: DomeSection): { done: number; total: number } {
    const value = this.draftForm.get(section)?.value as Record<string, string>;
    const names = SECTIONS.find((s) => s.key === section)!.fields.map((f) => f.name).filter((n) => n !== 'tags');
    const done = names.filter((name) => this.isFilled(value?.[name])).length;
    return { done, total: names.length };
  }

  // Share of DOME fields (dataset, optimization, model, evaluation) holding a valid value
  public get totalScore(): number {
    let done = 0;
    let total = 0;
    for (const section of SECTIONS) {
      if (section.key === 'publication') continue;
      const score = this.sectionScore(section.key);
      done += score.done;
      total += score.total;
    }
    return total ? Math.round(done / total * 100) : 0;
  }

  public isFilled(value: unknown): boolean {
    const text = (value ?? '') + '';
    return text.trim() !== '' && isValidField('', text.trim());
  }

  public fieldValue(section: DomeSection, field: string): string {
    return this.draftForm.get([section, field])?.value ?? '';
  }

  // Grow textareas with their content (Copilot answers are multi-line Markdown)
  public fieldRows(section: DomeSection, field: string): number {
    const lines = this.fieldValue(section, field).split('\n').length;
    return Math.min(Math.max(lines + 1, 4), 18);
  }

  public startOver(): void {
    this.draftForm.reset();
    this.pdf = undefined;
    this.supplementary = [];
    this.uploadForm.reset();
    this.raw = undefined;
    this.filled = 0;
    this.error = '';
    this.step = 'upload';
  }

  public save(): void {
    if (this.saving) return;
    const review = this.toReview();
    if (!review.publication?.title?.trim()) {
      this.activeSection = 'publication';
      this.toastr.error('A publication title is required before saving.', 'Missing title');
      return;
    }

    this.saving = true;
    this.reviewService.createReview(review).pipe(
      finalize(() => this.saving = false),
    ).subscribe({
      next: (saved) => {
        this.toastr.success('The annotation was saved as a private entry.', 'Saved');
        this.router.navigate(['/review', saved.shortid]);
      },
      error: (err: HttpErrorResponse) => {
        this.toastr.error(this.describeError(err), 'Save failed');
      },
    });
  }

  // ---------- Helpers ----------

  private loadDraft(draft: DomeDraft, doi: string): void {
    this.draftForm.reset();
    const value: Record<string, Record<string, string>> = {};
    for (const section of SECTIONS) {
      value[section.key] = {};
      for (const field of section.fields) {
        const text = draft?.[section.key]?.[field.name];
        value[section.key][field.name] = typeof text === 'string' ? text : '';
      }
    }
    if (!value['publication']['doi']) value['publication']['doi'] = doi;
    this.draftForm.patchValue(value);
  }

  // Build the POST /review payload from the form
  private toReview(): Partial<Review> {
    const value = this.draftForm.getRawValue() as Record<DomeSection, Record<string, string>>;
    const sections = Object.fromEntries(
      Object.entries(value).map(([key, fields]) => [
        key,
        Object.fromEntries(Object.entries(fields).map(([name, text]) => [name, (text ?? '').trim()])),
      ])
    ) as Record<DomeSection, Record<string, any>>;

    sections.publication['tags'] = (sections.publication['tags'] as string)
      .split(',')
      .map((tag) => tag.trim())
      .filter((tag) => tag.length > 0);

    return { ...sections, isAiGenerated: true } as unknown as Partial<Review>;
  }

  // ---------- Export (uses the current, possibly edited, form values) ----------

  public exporting = false;

  public downloadJson(): void {
    const json = JSON.stringify(this.toReview(), null, 2);
    this.saveFile(new Blob([json], { type: 'application/json' }), `${this.exportName()}.json`);
  }

  public downloadCsv(): void {
    const value = this.draftForm.getRawValue() as Record<DomeSection, Record<string, string>>;
    const escape = (text: string) => `"${(text ?? '').replace(/"/g, '""')}"`;
    const rows = [['Section', 'Field', 'Label', 'Value']];
    for (const section of SECTIONS) {
      for (const field of section.fields) {
        rows.push([section.label, field.name, field.label, (value[section.key]?.[field.name] ?? '').trim()]);
      }
    }
    // BOM so Excel opens UTF-8 (accents, ±, …) correctly
    const csv = '﻿' + rows.map((row) => row.map(escape).join(',')).join('\r\n');
    this.saveFile(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `${this.exportName()}.csv`);
  }

  public async downloadPdf(): Promise<void> {
    if (this.exporting) return;
    this.exporting = true;
    try {
      // Loaded on demand to keep jsPDF out of the main bundle
      const { jsPDF } = await import('jspdf');
      const doc = new jsPDF({ unit: 'pt', format: 'a4' });
      const value = this.draftForm.getRawValue() as Record<DomeSection, Record<string, string>>;
      const margin = 48;
      const width = doc.internal.pageSize.getWidth() - margin * 2;
      const bottom = doc.internal.pageSize.getHeight() - margin;
      let y = margin;

      const ensureSpace = (height: number) => {
        if (y + height > bottom) {
          doc.addPage();
          y = margin;
        }
      };
      const write = (text: string, size: number, style: 'normal' | 'bold', color: [number, number, number], gap = 4) => {
        doc.setFont('helvetica', style);
        doc.setFontSize(size);
        doc.setTextColor(...color);
        const lineHeight = size * 1.3;
        for (const line of doc.splitTextToSize(text, width) as string[]) {
          ensureSpace(lineHeight);
          doc.text(line, margin, y + size);
          y += lineHeight;
        }
        y += gap;
      };

      // Title and AI notice
      write(this.pdfText(value.publication?.['title']) || 'DOME annotation', 16, 'bold', [0, 57, 88], 6);
      const notice = 'AI-GENERATED ANNOTATION: produced by the DOME Copilot. Verify every field against the paper.';
      doc.setFontSize(10);
      const noticeLines = doc.splitTextToSize(notice, width - 16) as string[];
      const noticeHeight = noticeLines.length * 13 + 12;
      ensureSpace(noticeHeight);
      doc.setFillColor(255, 176, 32);
      doc.rect(margin, y, width, noticeHeight, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(31, 19, 0);
      noticeLines.forEach((line, i) => doc.text(line, margin + 8, y + 18 + i * 13));
      y += noticeHeight + 14;

      for (const section of SECTIONS) {
        ensureSpace(40);
        write(section.label, 13, 'bold', [246, 103, 41], 2);
        doc.setDrawColor(246, 103, 41);
        doc.line(margin, y, margin + width, y);
        y += 10;
        for (const field of section.fields) {
          const text = this.pdfText(value[section.key]?.[field.name]);
          ensureSpace(30);
          write(field.label, 10, 'bold', [40, 40, 40], 1);
          write(text || 'Not found', 10, 'normal', text ? [20, 20, 20] : [150, 150, 150], 8);
        }
        y += 6;
      }

      // Page footer
      const pages = doc.getNumberOfPages();
      for (let i = 1; i <= pages; i++) {
        doc.setPage(i);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(130, 130, 130);
        doc.text(`DOME Registry · AI-generated draft · page ${i}/${pages}`, margin, doc.internal.pageSize.getHeight() - 24);
      }

      doc.save(`${this.exportName()}.pdf`);
    } catch (error) {
      console.error('PDF export failed', error);
      this.toastr.error('The PDF could not be created.', 'Export failed');
    } finally {
      this.exporting = false;
    }
  }

  // Strip Markdown emphasis and map characters the built-in PDF fonts can't draw
  private pdfText(text?: string): string {
    return (text ?? '')
      .trim()
      .replace(/\*\*(.+?)\*\*/g, '$1')
      .replace(/^(\s*)[*-]\s+/gm, '$1• ')
      .replace(/≥/g, '>=').replace(/≤/g, '<=').replace(/≈/g, '~').replace(/→/g, '->')
      .replace(/[‐-–]/g, '-');
  }

  private exportName(): string {
    const value = this.draftForm.getRawValue() as Record<DomeSection, Record<string, string>>;
    const base = value.publication?.['doi'] || value.publication?.['title'] || 'annotation';
    const slug = base.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
    return `dome-copilot-${slug || 'annotation'}`;
  }

  private saveFile(blob: Blob, name: string): void {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  private normalizeDoi(doi: string): string {
    return doi.trim().replace(/^https?:\/\/(dx\.)?doi\.org\//i, '');
  }

  private describeError(err: HttpErrorResponse): string {
    if (err.status === 0) return 'The DOME Registry server could not be reached.';
    if (err.status === 401) return 'Your session has expired. Please sign in again.';
    const message = err.error?.message;
    const text = Array.isArray(message) ? message.join(', ') : message;
    if (err.status >= 500 && err.url?.includes('/extraction/')) {
      return `The DOME Copilot service failed: ${text || 'unknown error'}. Please try again later.`;
    }
    return text || err.message || 'Unexpected error.';
  }

  private startTimer(): void {
    this.stopTimer();
    this.elapsed = 0;
    this.timer = setInterval(() => this.elapsed++, 1000);
  }

  private stopTimer(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  public formatElapsed(): string {
    const m = Math.floor(this.elapsed / 60);
    const s = this.elapsed % 60;
    return `${m}:${s.toString().padStart(2, '0')}`;
  }
}
