import { EventStream } from './event-stream';

describe('EventStream', () => {
  it('delivers every value to each current subscriber and stops after unsubscribe', () => {
    const stream = new EventStream<number>();
    const first: number[] = [];
    const second: number[] = [];

    stream.emit(0);
    const firstSub = stream.events$.subscribe((v) => first.push(v));
    stream.events$.subscribe((v) => second.push(v));
    stream.emit(1);
    stream.emit(2);
    firstSub.unsubscribe();
    stream.emit(3);

    expect(first).toEqual([1, 2]);
    expect(second).toEqual([1, 2, 3]);
  });
});
