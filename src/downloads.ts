/** One file on its way. `size` is 0 while nobody knows it. */
interface Coming {
  got: number;
  size: number;
  isHere: boolean;
}

/**
 * The files that have to be here before the game starts. Whoever fetches a sound or a model
 * announces it here before `src/loading.ts` begins, and the loading waits for it.
 */
export class Downloads {
  private readonly files: Coming[] = [];

  get count() {
    return this.files.length;
  }
  get isDone() {
    return this.files.every((f) => f.isHere);
  }

  /**
   * Announces a file. `tell` takes the bytes that are here and the size of the whole, where that
   * is known. A file that fails counts as finished: whoever fetched it deals with the fault.
   */
  expect<T>(get: (tell: (got: number, size?: number) => void) => Promise<T>): Promise<T> {
    const file: Coming = { got: 0, size: 0, isHere: false };
    this.files.push(file);
    const end = () => {
      file.isHere = true;
    };
    let coming: Promise<T>;
    try {
      coming = get((got, size = 0) => {
        file.got = got;
        file.size = Math.max(size, 0);
      });
    } catch (error) {
      coming = Promise.reject(error);
    }
    coming.then(end, end);
    return coming;
  }

  /** Fetches a file and counts its bytes. */
  fetch(address: string | URL): Promise<ArrayBuffer> {
    return this.expect(async (tell) => {
      const answer = await fetch(address);
      if (!answer.ok) throw new Error(`${answer.status} for a file of the game`);
      // The length of a packed answer is not the length of what arrives here.
      const isPacked = !!answer.headers.get("content-encoding");
      const size = isPacked ? 0 : Number(answer.headers.get("content-length")) || 0;
      if (!answer.body || !size) return answer.arrayBuffer();
      tell(0, size);
      const all = new Uint8Array(size);
      let got = 0;
      const reader = answer.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (got + value.length > size) throw new Error("A file of the game is longer than said");
        all.set(value, got);
        got += value.length;
        tell(got, size);
      }
      return got === size ? all.buffer : all.slice(0, got).buffer;
    });
  }

  /** By bytes when every size is known, and otherwise by finished files. */
  get tally() {
    if (this.files.length && this.files.every((f) => f.size > 0)) {
      let done = 0;
      let all = 0;
      for (const f of this.files) {
        all += f.size;
        done += f.isHere ? f.size : Math.min(f.got, f.size);
      }
      return { done, all };
    }
    return { done: this.files.filter((f) => f.isHere).length, all: this.files.length };
  }
}

export const downloads = new Downloads();
