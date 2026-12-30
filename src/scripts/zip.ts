// Puts files into one ZIP, in the browser. PDFs are already compressed, so they
// go in as they are: fast, and nothing has to be sent to a server.

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

interface Entry {
  name: Uint8Array;
  crc: number;
  size: number;
  at: number;
}

export class Zip {
  size = 0;
  #parts: BlobPart[] = [];
  #entries: Entry[] = [];
  readonly #stamp: [time: number, date: number];

  constructor(now = new Date()) {
    this.#stamp = [(now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1), ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()];
  }

  get count() {
    return this.#entries.length;
  }

  /** The fields that a file's own header and the list at the end share. */
  #common(view: DataView, at: number, e: Entry) {
    view.setUint16(at, 20, true); // version needed
    view.setUint16(at + 2, 0x0800, true); // names are UTF-8
    view.setUint16(at + 4, 0, true); // stored, not compressed
    view.setUint16(at + 6, this.#stamp[0], true);
    view.setUint16(at + 8, this.#stamp[1], true);
    view.setUint32(at + 10, e.crc, true);
    view.setUint32(at + 14, e.size, true);
    view.setUint32(at + 18, e.size, true);
    view.setUint16(at + 22, e.name.length, true);
  }

  add(name: string, bytes: Uint8Array<ArrayBuffer>) {
    const e: Entry = { name: new TextEncoder().encode(name), crc: crc32(bytes), size: bytes.length, at: this.size };
    const head = new Uint8Array(30 + e.name.length);
    const view = new DataView(head.buffer);
    view.setUint32(0, 0x04034b50, true);
    this.#common(view, 4, e);
    head.set(e.name, 30);
    // As a Blob the browser can keep it on disk instead of in memory.
    this.#parts.push(head, new Blob([bytes]));
    this.#entries.push(e);
    this.size += head.length + e.size;
  }

  finish(): Blob {
    const list = this.#entries.map((e) => {
      const row = new Uint8Array(46 + e.name.length);
      const view = new DataView(row.buffer);
      view.setUint32(0, 0x02014b50, true);
      view.setUint16(4, 20, true);
      this.#common(view, 6, e);
      view.setUint32(42, e.at, true);
      row.set(e.name, 46);
      return row;
    });
    const length = list.reduce((n, r) => n + r.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, list.length, true);
    end.setUint16(10, list.length, true);
    end.setUint32(12, length, true);
    end.setUint32(16, this.size, true);
    return new Blob([...this.#parts, ...list, end.buffer], { type: 'application/zip' });
  }
}
