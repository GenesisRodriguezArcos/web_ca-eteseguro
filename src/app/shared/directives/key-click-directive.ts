import { Directive, ElementRef, inject } from '@angular/core';

/** Permite activar con Tab y Enter o Espacio una tarjeta o fila que solo respondía al clic (STD-109). */
@Directive({
  selector: '[appKeyClick]',
  host: {
    role: 'button',
    tabindex: '0',
    '(keydown.enter)': 'onActivate($event)',
    '(keydown.space)': 'onActivate($event)'
  }
})
export class KeyClickDirective {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  onActivate(event: Event): void {
    if (event.target !== this.host) return; // los botones de adentro manejan sus propias teclas
    event.preventDefault();
    this.host.click();
  }
}
