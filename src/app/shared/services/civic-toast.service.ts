import { Injectable, signal } from '@angular/core';

export type CivicToastType = 'success' | 'error' | 'info';

export interface CivicToast {
  id: number;
  message: string;
  type: CivicToastType;
}

@Injectable({ providedIn: 'root' })
export class CivicToastService {
  private counter = 0;
  private readonly _toast = signal<CivicToast | null>(null);
  private timer: ReturnType<typeof setTimeout> | null = null;

  readonly toast = this._toast.asReadonly();

  showSuccess(message: string): void {
    this.showStatusToast(message, 'success');
  }

  showError(message: string): void {
    this.showStatusToast(message, 'error');
  }

  showInfo(message: string): void {
    this.showStatusToast(message, 'info');
  }

  dismissToast(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this._toast.set(null);
  }

  private showStatusToast(message: string, type: CivicToastType): void {
    if (this.timer) clearTimeout(this.timer);
    const id = ++this.counter;
    this._toast.set({ id, message, type });
    this.timer = setTimeout(() => this.dismissToast(), 4000);
  }
}
