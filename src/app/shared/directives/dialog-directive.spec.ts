import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { DialogDirective } from './dialog-directive';
import { KeyClickDirective } from './key-click-directive';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DialogDirective, KeyClickDirective],
  template: `
    <button id="opener" (click)="isOpen.set(true)">Abrir</button>
    @if (isOpen()) {
      <div id="dialog" appDialog (dialogClose)="isOpen.set(false)">
        <button id="first">Uno</button>
        <button id="last" (click)="isConfirming.set(true)">Dos</button>
      </div>
    }
    @if (isConfirming()) {
      <div id="confirm" appDialog (dialogClose)="isConfirming.set(false)"><button>Sí</button></div>
    }
    <!-- eslint-disable-next-line @angular-eslint/template/click-events-have-key-events, @angular-eslint/template/interactive-supports-focus -->
    <div id="card" appKeyClick (click)="clicks = clicks + 1">
      <button id="inner">Interno</button>
    </div>
  `
})
class HostComponent {
  readonly isOpen = signal(false);
  readonly isConfirming = signal(false);
  clicks = 0;
}

describe('Teclado de diálogos y tarjetas (STD-109)', () => {
  function setup() {
    const fixture = TestBed.createComponent(HostComponent);
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    const find = (id: string) => fixture.nativeElement.querySelector('#' + id) as HTMLElement;
    const press = (
      key: string,
      target: EventTarget = document.activeElement!,
      shiftKey = false
    ) => {
      target.dispatchEvent(
        new KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true })
      );
      fixture.detectChanges();
    };
    const open = () => {
      find('opener').focus();
      find('opener').click();
      fixture.detectChanges();
    };
    return { fixture, find, press, open };
  }

  it('mantiene el foco adentro, cierra con Escape y lo devuelve', () => {
    const { find, press, open } = setup();
    open();
    expect(document.activeElement).toBe(find('dialog'));
    expect(find('dialog').style.outline).not.toBe('none');
    press('Tab');
    expect(document.activeElement).toBe(find('first'));
    press('Tab', document.activeElement!, true);
    expect(document.activeElement).toBe(find('last'));
    press('Tab');
    expect(document.activeElement).toBe(find('first'));

    press('Escape');
    expect(find('dialog')).toBeNull();
    expect(document.activeElement).toBe(find('opener'));
  });

  it('con dos diálogos, Escape cierra solo el de encima', () => {
    const { fixture, find, press, open } = setup();
    open();
    find('last').click();
    fixture.detectChanges();
    press('Escape');
    expect(find('confirm')).toBeNull();
    expect(find('dialog')).not.toBeNull();
    find('dialog').click();
    fixture.detectChanges();
    expect(find('dialog')).toBeNull();
  });

  it('Enter y Espacio activan la tarjeta, pero no cuando vienen de un botón interno', () => {
    const { fixture, find, press } = setup();
    press('Enter', find('card'));
    press(' ', find('card'));
    press('Enter', find('inner'));
    expect(fixture.componentInstance.clicks).toBe(2);
  });
});
