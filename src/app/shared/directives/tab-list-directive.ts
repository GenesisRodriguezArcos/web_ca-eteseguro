import { Directive, ElementRef, inject } from '@angular/core';

/**
 * Teclado de un `role="tablist"`: flechas, Inicio y Fin mueven el foco y seleccionan la pestaña
 * (STD-109). Cada pestaña lleva su propio `tabindex` 0/-1 para que el grupo sea una sola parada de Tab.
 */
@Directive({
  selector: '[appTabList]',
  host: { '(keydown)': 'onKeydown($event)' }
})
export class TabListDirective {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  onKeydown(event: KeyboardEvent): void {
    const tabs = Array.from(this.host.querySelectorAll<HTMLElement>('[role="tab"]'));
    const current = tabs.indexOf(event.target as HTMLElement);
    if (current < 0) return;
    const last = tabs.length - 1;
    const next =
      event.key === 'ArrowRight'
        ? (current + 1) % tabs.length
        : event.key === 'ArrowLeft'
          ? (current - 1 + tabs.length) % tabs.length
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? last
              : -1;
    if (next < 0) return;
    event.preventDefault();
    tabs[next].focus();
    tabs[next].click();
  }
}
