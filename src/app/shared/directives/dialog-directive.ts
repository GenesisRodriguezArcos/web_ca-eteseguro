import { DOCUMENT } from '@angular/common';
import {
  AfterViewInit,
  Directive,
  ElementRef,
  OnDestroy,
  inject,
  input,
  output
} from '@angular/core';

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Teclado de un diálogo modal (STD-109): lleva el foco adentro, lo mantiene con Tab, avisa con `dialogClose`
 * al pulsar Escape o el fondo, y al cerrar devuelve el foco a donde estaba. Va en el elemento del fondo.
 */
@Directive({
  selector: '[appDialog]',
  host: {
    tabindex: '-1',
    '(document:keydown)': 'onKeydown($event)',
    '(click)': 'onBackdropClick($event)'
  }
})
export class DialogDirective implements AfterViewInit, OnDestroy {
  /** Diálogos abiertos; solo responde el último (una confirmación sobre un formulario). */
  private static readonly openDialogs: DialogDirective[] = [];

  readonly shouldCloseOnBackdrop = input(true);
  readonly dialogClose = output<void>();

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly document = inject(DOCUMENT);
  private readonly previousFocus = this.document.activeElement as HTMLElement | null;

  ngAfterViewInit(): void {
    DialogDirective.openDialogs.push(this);
    if (!this.host.contains(this.document.activeElement))
      this.host.focus?.({ preventScroll: true });
  }

  ngOnDestroy(): void {
    const index = DialogDirective.openDialogs.indexOf(this);
    if (index >= 0) DialogDirective.openDialogs.splice(index, 1);
    this.previousFocus?.focus?.({ preventScroll: true });
  }

  onKeydown(event: KeyboardEvent): void {
    const isTopDialog =
      DialogDirective.openDialogs[DialogDirective.openDialogs.length - 1] === this;
    // SweetAlert2 se abre encima y maneja su propio teclado.
    if (!isTopDialog || event.defaultPrevented || this.document.querySelector('.swal2-container'))
      return;
    if (event.key === 'Escape') this.dialogClose.emit();
    else if (event.key === 'Tab') this.keepFocusInside(event);
  }

  onBackdropClick(event: MouseEvent): void {
    if (this.shouldCloseOnBackdrop() && event.target === this.host) this.dialogClose.emit();
  }

  private keepFocusInside(event: KeyboardEvent): void {
    const items = Array.from(this.host.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
      (item) => item.getClientRects().length > 0
    );
    if (!items.length) {
      event.preventDefault();
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    const active = this.document.activeElement;
    const isOutside = !this.host.contains(active) || active === this.host;
    if (event.shiftKey && (active === first || isOutside)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (active === last || isOutside)) {
      event.preventDefault();
      first.focus();
    }
  }
}
