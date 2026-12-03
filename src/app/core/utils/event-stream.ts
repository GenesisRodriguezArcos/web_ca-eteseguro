import { Observable, Subscriber } from 'rxjs';

/**
 * Hot stream for one-off events (socket messages, SSE pushes): each value reaches every current
 * subscriber and nothing is kept, so a value sent with no subscriber is dropped. State belongs in
 * signals; this only carries events that a signal would merge when several arrive together.
 */
export class EventStream<T> {
  private readonly subscribers = new Set<Subscriber<T>>();

  readonly events$ = new Observable<T>((subscriber) => {
    this.subscribers.add(subscriber);
    return () => this.subscribers.delete(subscriber);
  });

  emit(value: T): void {
    for (const subscriber of [...this.subscribers]) subscriber.next(value);
  }
}
