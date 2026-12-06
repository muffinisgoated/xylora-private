export class SocketDataQueue {
  private readonly values: Buffer[] = [];
  private readonly readers: Array<(value: Buffer | null) => void> = [];
  private readonly writers: Array<() => void> = [];
  private closed = false;

  constructor(private readonly maxSize = 128) {
    if (!Number.isInteger(maxSize) || maxSize < 1) {
      throw new RangeError("Queue capacity must be a positive integer.");
    }
  }

  get size() {
    return this.values.length;
  }

  async put(value: Buffer) {
    if (this.closed) return;
    const reader = this.readers.shift();
    if (reader) {
      reader(value);
      return;
    }
    if (this.values.length < this.maxSize) {
      this.values.push(value);
      return;
    }

    await new Promise<void>(resolve => this.writers.push(resolve));
    if (this.closed) return;
    const waitingReader = this.readers.shift();
    if (waitingReader) waitingReader(value);
    else this.values.push(value);
  }

  async get(): Promise<Buffer | null> {
    if (this.values.length) {
      const value = this.values.shift()!;
      this.writers.shift()?.();
      return value;
    }
    if (this.closed) return null;
    return new Promise(resolve => this.readers.push(resolve));
  }

  close(discard = false) {
    if (this.closed) return;
    this.closed = true;
    if (discard) this.values.length = 0;
    while (this.readers.length) this.readers.shift()!(null);
    while (this.writers.length) this.writers.shift()!();
  }
}
