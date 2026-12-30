import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer, type Server, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer as createTLSServer, TLSSocket } from "node:tls";
import { afterEach, describe, expect, it } from "vitest";
import { codeMessage, type MailConfig, smtpMailer } from "../src/mail.js";

let server: Server | null = null;
afterEach(() => { server?.close(); server = null; });

interface Certificate { key: Buffer; cert: Buffer }

/** A certificate for this machine that nobody vouches for. */
function selfSigned(): Certificate {
  const folder = mkdtempSync(join(tmpdir(), "keys-mail-")), [key, cert] = [join(folder, "key.pem"), join(folder, "cert.pem")];
  try {
    execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", cert, "-days", "2", "-subj", "/CN=localhost"], { stdio: "ignore" });
    return { key: readFileSync(key), cert: readFileSync(cert) };
  } finally {
    rmSync(folder, { recursive: true });
  }
}

/** A mail server that keeps what it is told, and offers `extensions`; in TLS from the start with `implicit`, or when asked with `startTLS`. */
async function mailServer(extensions: string[], { refuse, shut, implicit, startTLS }: { refuse?: string; shut?: string; implicit?: Certificate; startTLS?: Certificate } = {}): Promise<{ port: number; heard: string[] }> {
  const heard: string[] = [];
  const talk = (socket: Socket): void => {
    let body = false, rest = "";
    socket.on("error", () => {});
    socket.on("data", (data) => {
      const lines = (rest + data.toString("utf8")).split("\r\n");
      rest = lines.pop()!;
      for (const line of lines) {
        heard.push(line);
        if (body) { if (line === ".") { body = false; socket.write("250 taken\r\n"); } continue; }
        const command = line.split(/[ :]/)[0]!.toUpperCase();
        if (command === "EHLO") socket.write(["mail.example.com", ...extensions].map((text, i, all) => `250${i === all.length - 1 ? " " : "-"}${text}\r\n`).join(""));
        else if (command === "AUTH") socket.write(`${shut ?? "235 welcome"}\r\n`);
        else if (command === "RCPT" && refuse) socket.write(`${refuse}\r\n`);
        else if (command === "DATA") { body = true; socket.write("354 go on\r\n"); }
        else if (command === "QUIT") socket.end("221 bye\r\n");
        else if (command === "STARTTLS" && startTLS) { socket.write("220 go on\r\n"); socket.removeAllListeners("data"); talk(new TLSSocket(socket, { isServer: true, ...startTLS })); }
        else if (command === "STARTTLS") socket.write("454 not now\r\n");
        else socket.write("250 ok\r\n");
      }
    });
  };
  const greet = (socket: Socket): void => { socket.write("220 mail.example.com ESMTP\r\n"); talk(socket); };
  server = implicit ? createTLSServer(implicit, greet) : createServer(greet);
  await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
  return { port: (server.address() as { port: number }).port, heard };
}

const config = (port: number, change: Partial<MailConfig> = {}): MailConfig => ({ host: "localhost", port, tls: "none", user: null, password: "", from: "conta@example.com", ...change });

describe("a message", () => {
  it("reaches the mail server whole, for one address, and says no person wrote it", async () => {
    const { port, heard } = await mailServer(["8BITMIME"]);
    await smtpMailer(config(port)).send("ana@xn--exmple-cua.com", codeMessage("01234567", "pt"));
    expect(heard.filter((line) => /^(MAIL|RCPT)/.test(line))).toEqual([expect.stringMatching(/^MAIL FROM:<conta@example\.com>/), "RCPT TO:<ana@xn--exmple-cua.com>"]);
    expect(heard).toEqual(expect.arrayContaining(["From: Keys <conta@example.com>", "To: ana@xn--exmple-cua.com", "Auto-Submitted: auto-generated", "01234567"]));
    // Text and nothing else: no page, no picture, no link.
    expect(heard.filter((line) => /^content-type/i.test(line))).toEqual(["Content-Type: text/plain; charset=utf-8"]);
  });

  it("isn't sent, nor the password said, to a server that won't go into TLS, or whose certificate nobody vouches for", async () => {
    const certificate = selfSigned(), login = ["AUTH PLAIN LOGIN"];
    for (const [tls, extensions, how] of [["startTLS", login, {}], ["startTLS", ["STARTTLS", ...login], {}], ["startTLS", ["STARTTLS", ...login], { startTLS: certificate }], ["implicit", login, { implicit: certificate }]] as const) {
      const { port, heard } = await mailServer([...extensions], how), said = JSON.stringify([tls, extensions, Object.keys(how)]);
      const sending = smtpMailer(config(port, { tls, user: "keys", password: "hunter2" })).send("ana@example.com", codeMessage("01234567", "en"));
      await expect(sending, said).rejects.toThrow(Object.keys(how).length > 0 ? /certificate/ : /STARTTLS/i);
      expect(heard.filter((line) => !/^(EHLO|STARTTLS|QUIT)/.test(line)), said).toEqual([]);
      server!.close();
    }
  });

  it("refused by the server is an error, with a code that doesn't name the address", async () => {
    const { port } = await mailServer([], { refuse: "550 no such user ana@example.com" });
    const error = await smtpMailer(config(port)).send("ana@example.com", codeMessage("01234567", "en")).catch((reason: unknown) => reason);
    expect(error).toMatchObject({ code: "EENVELOPE", responseCode: 550 });
    // The API's own password refused isn't told as the address's trouble: notices go by it.
    server!.close();
    const other = await mailServer(["AUTH PLAIN"], { shut: "535 not you" });
    await expect(smtpMailer(config(other.port, { user: "keys", password: "hunter2" })).send("ana@example.com", codeMessage("01234567", "en"))).rejects.toMatchObject({ code: "EAUTH", responseCode: 535 });
  });
});
