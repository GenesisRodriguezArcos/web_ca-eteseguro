import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { TabListDirective } from './tab-list-directive';

@Component({
  imports: [TabListDirective],
  template: `
    <div role="tablist" appTabList>
      <button role="tab" (click)="selected = 0">A</button>
      <button role="tab" (click)="selected = 1">B</button>
      <button role="tab" (click)="selected = 2">C</button>
    </div>
  `
})
class HostComponent {
  selected = 0;
}

describe('TabListDirective', () => {
  it('moves focus and selection with arrows, Home and End, wrapping at the ends', () => {
    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    const tabs: HTMLButtonElement[] = Array.from(
      fixture.nativeElement.querySelectorAll('[role="tab"]')
    );
    const press = (from: HTMLElement, key: string) =>
      from.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));

    press(tabs[0], 'ArrowLeft');
    expect(fixture.componentInstance.selected).toBe(2);
    expect(document.activeElement).toBe(tabs[2]);

    press(tabs[2], 'ArrowRight');
    expect(fixture.componentInstance.selected).toBe(0);

    press(tabs[0], 'End');
    expect(fixture.componentInstance.selected).toBe(2);

    press(tabs[2], 'Home');
    expect(fixture.componentInstance.selected).toBe(0);
  });
});
