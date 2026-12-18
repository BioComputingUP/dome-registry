import { HttpClient } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';

export interface DepositToken {
  id: string;
  name: string;
  created: string;
  expires: string;
  lastUsed: string | null;
}

@Injectable({ providedIn: 'root' })
export class DepositTokenService {
  public readonly url = environment.backend + '/user/tokens';
  public readonly depositUrl = environment.backend + '/deposit';

  constructor(private readonly httpClient: HttpClient) {}

  public list(): Observable<DepositToken[]> {
    return this.httpClient.get<DepositToken[]>(this.url);
  }

  // The reply is the only time the token itself is sent
  public create(name: string, days: number): Observable<DepositToken & { token: string }> {
    return this.httpClient.post<DepositToken & { token: string }>(this.url, { name, days });
  }

  public revoke(id: string): Observable<void> {
    return this.httpClient.delete<void>(`${this.url}/${encodeURIComponent(id)}`);
  }
}
