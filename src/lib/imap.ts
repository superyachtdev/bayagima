import "server-only";

/**
 * As much of IMAP as reading a mailbox takes. It opens folders read-only and never marks, moves or
 * deletes anything, so mail programs see no difference. All text is kept as one character per byte.
 */

export type Wire = { readable: ReadableStream<Uint8Array>; writable: WritableStream<Uint8Array>; close(): Promise<void> | void };

const bytes = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));
const quoted = (text: string) => `"${text.replace(/[\\"]/g, "\\$&")}"`;
/** One answer: its line, and the longer parts that came inside it. */
type Line = { line: string; parts: string[] };

export class Imap {
  private count = 0;
  private held = "";
  private reader: ReadableStreamDefaultReader<Uint8Array>;
  private writer: WritableStreamDefaultWriter<Uint8Array>;

  constructor(private wire: Wire) {
    this.reader = wire.readable.getReader();
    this.writer = wire.writable.getWriter();
  }

  private async more() {
    const { value, done } = await this.reader.read();
    if (done) throw new Error("The mail server hung up");
    // In pieces, because a call takes only so many arguments.
    for (let i = 0; i < value.length; i += 8192) {
      this.held += String.fromCharCode(...value.subarray(i, i + 8192));
    }
  }

  private async line(): Promise<Line> {
    let line = "";
    const parts: string[] = [];
    for (;;) {
      let end: number;
      while ((end = this.held.indexOf("\r\n")) < 0) await this.more();
      const piece = this.held.slice(0, end);
      this.held = this.held.slice(end + 2);
      const long = /\{(\d+)\}$/.exec(piece);
      if (!long) return { line: line + piece, parts };
      const size = Number(long[1]);
      while (this.held.length < size) await this.more();
      parts.push(this.held.slice(0, size));
      this.held = this.held.slice(size);
      line += piece;
    }
  }

  private async do(command: string, then?: string): Promise<Line[]> {
    const tag = `B${++this.count}`;
    await this.writer.write(bytes(`${tag} ${command}\r\n`));
    const answers: Line[] = [];
    for (;;) {
      const next = await this.line();
      if (next.line.startsWith("+") && then !== undefined) {
        await this.writer.write(bytes(`${then}\r\n`));
        then = undefined;
      } else if (next.line.startsWith(`${tag} `)) {
        if (next.line.startsWith(`${tag} OK`)) return answers;
        // Never the command itself, which can hold the password.
        throw new Error(`The mail server said ${next.line.slice(tag.length + 1, 160)}`);
      } else answers.push(next);
    }
  }

  async signIn(user: string, password: string) {
    await this.line();
    if (/[^\x20-\x7e]/.test(user + password)) throw new Error("The password has letters we can’t send");
    await this.do(`LOGIN ${quoted(user)} ${quoted(password)}`);
  }

  /** Where this server keeps what was sent. */
  async sentFolder(): Promise<string | null> {
    const folders = (await this.do(`LIST "" "*"`)).map(({ line }) => ({
      line,
      name: /(?:"((?:[^"\\]|\\.)*)"|(\S+))$/.exec(line),
    }));
    const found =
      folders.find((f) => /\\Sent\b/i.test(f.line)) ??
      folders.find((f) => /^(INBOX[./])?Sent( Items| Messages)?$/i.test(f.name?.[1] ?? f.name?.[2] ?? ""));
    const name = found?.name?.[1]?.replace(/\\(.)/g, "$1") ?? found?.name?.[2];
    return name ?? null;
  }

  /** Opens a folder to look only. */
  async open(folder: string): Promise<{ validity: string; next: number }> {
    const said = (await this.do(`EXAMINE ${quoted(folder)}`)).map((a) => a.line).join("\n");
    return {
      validity: /UIDVALIDITY (\d+)/i.exec(said)?.[1] ?? "",
      next: Number(/UIDNEXT (\d+)/i.exec(said)?.[1] ?? 0),
    };
  }

  /** The numbers and sizes of emails after this one, the oldest first. */
  async after(uid: number): Promise<{ uid: number; size: number }[]> {
    const said = await this.do(`UID FETCH ${uid + 1}:* (UID RFC822.SIZE)`);
    return said
      .map(({ line }) => ({
        uid: Number(/\bUID (\d+)/i.exec(line)?.[1] ?? 0),
        size: Number(/RFC822\.SIZE (\d+)/i.exec(line)?.[1] ?? 0),
      }))
      // "5:*" also gives the last email when it is older than 5.
      .filter((m) => m.uid > uid)
      .sort((a, b) => a.uid - b.uid);
  }

  /** A whole email, or only its head. PEEK leaves it unread. */
  async read(uid: number, headOnly: boolean): Promise<Uint8Array | null> {
    const said = await this.do(`UID FETCH ${uid} (BODY.PEEK[${headOnly ? "HEADER" : ""}])`);
    const part = said.find((a) => a.parts.length > 0)?.parts[0];
    return part === undefined ? null : bytes(part);
  }

  /** Adds an email that we sent, as already read. */
  async add(folder: string, email: string) {
    const text = Array.from(new TextEncoder().encode(email), (b) => String.fromCharCode(b)).join("");
    await this.do(`APPEND ${quoted(folder)} (\\Seen) {${text.length}}`, text);
  }

  async leave() {
    await this.do("LOGOUT").catch(() => {});
    await this.wire.close();
  }
}
