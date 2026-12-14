import { HttpClient } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';

export type DomeSection = 'publication' | 'dataset' | 'optimization' | 'model' | 'evaluation';

// Review-shaped draft returned by the Copilot (every field is a string)
export type DomeDraft = Record<DomeSection, Record<string, string>>;

export interface CopilotResponse {
  success: boolean;
  data: DomeDraft;
  // Number of DOME fields the Copilot filled
  filled: number;
  // Raw Gradio output
  raw: unknown;
}

@Injectable({
  providedIn: 'root',
})
export class DomeCopilotService {
  public readonly url = environment.backend + '/extraction/process';

  constructor(private readonly httpClient: HttpClient) {}

  // Send the article PDF, any supplementary PDFs and the DOI to the Copilot
  // and get back a DOME annotation draft
  public generate(pdf: File, supplementary: File[], doi: string): Observable<CopilotResponse> {
    const body = new FormData();
    body.append('pdf', pdf, pdf.name);
    for (const file of supplementary) {
      body.append('supplementary', file, file.name);
    }
    body.append('doi', doi);
    return this.httpClient.post<CopilotResponse>(this.url, body);
  }
}
