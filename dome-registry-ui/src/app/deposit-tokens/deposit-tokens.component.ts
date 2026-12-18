import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { ToastrService } from 'ngx-toastr';
import { AuthService } from '../auth.service';
import { DepositToken, DepositTokenService } from './deposit-token.service';

@Component({
  standalone: true,
  selector: 'app-deposit-tokens',
  templateUrl: './deposit-tokens.component.html',
  styleUrls: ['./deposit-tokens.component.scss'],
  imports: [CommonModule, FormsModule],
})
export class DepositTokensComponent implements OnInit {
  public readonly dayChoices = [7, 30, 60, 90];
  public readonly login = this.authService.url;

  public tokens: DepositToken[] = [];
  public loading = false;
  public loadError = '';
  public name = 'DOME Copilot';
  public days = 30;
  public creating = false;
  public newToken = '';

  constructor(
    private readonly authService: AuthService,
    private readonly tokenService: DepositTokenService,
    private readonly toastr: ToastrService,
  ) {}

  public get user() {
    return this.authService.user;
  }

  public get depositUrl(): string {
    return this.tokenService.depositUrl;
  }

  ngOnInit(): void {
    this.load();
  }

  public load(): void {
    if (!this.authService.token) return;
    this.loading = true;
    this.loadError = '';
    this.tokenService.list().subscribe({
      next: (tokens) => { this.tokens = tokens; this.loading = false; },
      error: (error: HttpErrorResponse) => {
        this.loading = false;
        this.loadError = this.message(error, 'Your tokens could not be loaded.');
      },
    });
  }

  public create(): void {
    const name = this.name.trim();
    if (!name) {
      this.toastr.error('Give the token a name, such as DOME Copilot.');
      return;
    }
    this.creating = true;
    this.tokenService.create(name, Number(this.days)).subscribe({
      next: (created) => {
        this.creating = false;
        this.newToken = created.token;
        this.load();
      },
      error: (error: HttpErrorResponse) => {
        this.creating = false;
        this.toastr.error(this.message(error, 'The token could not be made.'));
      },
    });
  }

  public async copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.newToken);
      this.toastr.success('The token is copied.');
    } catch {
      this.toastr.info('Select the token and copy it.');
    }
  }

  public revoke(token: DepositToken): void {
    if (!confirm(`Cancel the token "${token.name}"? Programs that use it will no longer be able to save entries for you.`)) return;
    this.tokenService.revoke(token.id).subscribe({
      next: () => {
        this.toastr.success('The token is cancelled.');
        this.load();
      },
      error: (error: HttpErrorResponse) => this.toastr.error(this.message(error, 'The token could not be cancelled.')),
    });
  }

  private message(error: HttpErrorResponse, fallback: string): string {
    if (error.status === 401) return 'Your sign-in has ended. Sign in again with ORCID.';
    const text = error.error?.message;
    return typeof text === 'string' && text ? text : fallback;
  }
}
