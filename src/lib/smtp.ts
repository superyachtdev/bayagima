import "server-only";
import type { Wire } from "./imap";

/** As much of SMTP as sending one email takes. */
export class Smtp {
  private held = "";
  private reader: ReadableStreamDefaultReader<Uint8Array>;
  private writer: WritableStreamDefaultWriter<Uint8Array>;
  private text = new TextDecoder();

  constructor(private wire: Wire) {
    this.reader = wire.readable.getReader();
    this.writer = wire.writable.getWriter();
  }

  /** An answer can have several lines. The last has a space after its number. */
  private async hear(expected: string) {
    for (;;) {
      const last = /^(\d)\d\d(?: .*)?\r\n/m.exec(this.held);
      if (last) {
        const said = this.held.trim();
        this.held = "";
        if (last[1] === expected) return;
        throw new Error(said.replace(/\s+/g, " ").slice(0, 160));
      }
      const { value, done } = await this.reader.read();
      if (done) throw new Error("The mail server hung up");
      this.held += this.text.decode(value, { stream: true });
    }
  }

  private async say(line: string, expected = "2") {
    await this.writer.write(new TextEncoder().encode(`${line}\r\n`));
    await this.hear(expected);
  }

  async signIn(user: string, password: string) {
    await this.hear("2");
    await this.say("EHLO bayagima.com");
    await this.say(`AUTH PLAIN ${Buffer.from(`\0${user}\0${password}`).toString("base64")}`);
  }

  async send(from: string, to: string[], email: string) {
    await this.say(`MAIL FROM:<${from}>`);
    // One address that the server refuses stops it all, so that nobody thinks everyone got it.
    for (const address of to) await this.say(`RCPT TO:<${address}>`);
    await this.say("DATA", "3");
    // A line with only a dot ends the email, so one that starts with a dot gets another.
    await this.say(`${email.replace(/\r\n$/, "").replace(/^\./gm, "..")}\r\n.`);
  }

  async leave() {
    // It is on its way by now, whatever the server says here.
    await this.say("QUIT").catch(() => {});
    await Promise.resolve(this.wire.close()).catch(() => {});
  }
}
