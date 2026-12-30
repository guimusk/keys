import { domainToASCII, domainToUnicode } from "node:url";
import nodemailer from "nodemailer";
import { normalizedEmail } from "./crypto.js";

export interface Message { subject: string; text: string }

/** What sends a message. Tests keep them instead. */
export interface Mailer {
  send(to: string, message: Message): Promise<void>;
}

/** The mail server (`SMTP_URL`) and the address messages come from (`MAIL_FROM`). */
export interface MailConfig {
  host: string;
  port: number;
  /** TLS from the start (`smtps:`), or none asked of a server on this machine; otherwise STARTTLS, or nothing is sent. */
  tls: "implicit" | "startTLS" | "none";
  user: string | null;
  password: string;
  from: string;
}

/**
 * Where to send what is for `email` (normalized), its domain in ASCII, or null if it isn't a plain
 * address: one that a mail server or a library could read as another (names, comments, lists,
 * quotes, routes), with letters before the "@" that few servers take, whose domain has another
 * spelling, or with no domain of the public kind.
 */
export function deliverable(email: string): string | null {
  const at = email.lastIndexOf("@"), local = email.slice(0, at), domain = email.slice(at + 1);
  if (at < 1 || at > 64 || !/^[a-z0-9_+'&=~-]+(\.[a-z0-9_+'&=~-]+)*$/.test(local)) return null;
  const ascii = domainToASCII(domain);
  if (ascii.length > 253 || domainToUnicode(ascii) !== domain) return null;
  return /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/.test(ascii) ? `${local}@${ascii}` : null;
}

/** Other names of a provider's domain. */
const sameDomain: Record<string, string> = { "googlemail.com": "gmail.com", "me.com": "icloud.com", "mac.com": "icloud.com", "protonmail.com": "proton.me", "pm.me": "proton.me" };
/** Where anyone can have an address. At another domain, every address can be one person's. */
const providers = new Set([
  "gmail.com", "icloud.com", "proton.me", "outlook.com", "outlook.com.br", "outlook.es", "hotmail.com", "hotmail.com.br", "hotmail.es", "live.com", "msn.com",
  "yahoo.com", "yahoo.com.br", "yahoo.com.ar", "yahoo.com.mx", "yahoo.es", "ymail.com", "aol.com", "gmx.com", "gmx.net", "gmx.de", "web.de", "zoho.com", "fastmail.com", "tutanota.com", "yandex.com",
  "uol.com.br", "bol.com.br", "terra.com.br", "ig.com.br", "globo.com", "r7.com",
]);

/**
 * What to count a message to `to` (from `deliverable`) under: one name for the usual ways to write
 * a mailbox's address (dots, dashes, what follows a "+"), and its domain, unless it is a provider's.
 */
export function mailbox(to: string): { name: string; domain: string | null } {
  const at = to.lastIndexOf("@"), written = to.slice(at + 1), domain = sameDomain[written] ?? written;
  return { name: `${to.slice(0, at).replace(/(?!^)\+.*$/, "").replace(/(?!^)[._-]/g, "")}@${domain}`, domain: providers.has(domain) ? null : domain };
}

/** Never says what was in them: the password is. */
export function readMail(env: NodeJS.ProcessEnv): MailConfig {
  const from = deliverable(normalizedEmail(env.MAIL_FROM ?? ""));
  if (!from) throw new Error("MAIL_FROM must be an address alone, with no name");
  try {
    const url = new URL(env.SMTP_URL?.trim() ?? "");
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    const plain = ["", "/"].includes(url.pathname) && !url.search && !url.hash;
    if (!plain || !url.hostname || !["smtp:", "smtps:"].includes(url.protocol)) throw new Error();
    const tls = url.protocol === "smtps:" ? "implicit" : local ? "none" : "startTLS";
    return {
      host: url.hostname.replace(/^\[|\]$/g, ""), port: Number(url.port) || (tls === "implicit" ? 465 : 587), tls,
      user: url.username ? decodeURIComponent(url.username) : null, password: decodeURIComponent(url.password), from,
    };
  } catch {
    throw new Error("SMTP_URL must be smtps://user:password@host (or smtp://, with STARTTLS), with what isn't a letter or a number in the password as %XX");
  }
}

export function smtpMailer({ host, port, tls, user, password, from }: MailConfig): Mailer {
  const server = nodemailer.createTransport({
    host, port, secure: tls === "implicit", requireTLS: tls === "startTLS", ignoreTLS: tls === "none", tls: { minVersion: "TLSv1.2" },
    ...(user !== null && { auth: { user, pass: password } }),
    dnsTimeout: 10_000, connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 15_000,
    disableFileAccess: true, disableUrlAccess: true,
  });
  return {
    async send(to, message) {
      await server.sendMail({
        from: { name: "Keys", address: from }, to: { name: "", address: to }, envelope: { from, to: [to] },
        ...message, headers: { "Auto-Submitted": "auto-generated" },
      });
    },
  };
}

/** Why a message wasn't sent, to log: never the error's own words, since a mail server's name the address. */
export function mailFailure(error: unknown): { reason: unknown; responseCode: unknown } {
  const { code, responseCode } = error as { code?: unknown; responseCode?: unknown };
  return { reason: code, responseCode };
}

export const languages = ["en", "es", "pt"] as const;
export type Language = (typeof languages)[number];

/**
 * The code that says an address is whoever's is signing up. Nothing in it comes from who asked (only
 * the address it goes to does), and there is no link: one never has to be followed.
 */
export function codeMessage(code: string, language: Language): Message {
  return {
    en: {
      subject: "Your code to create a Keys account",
      text: `Type this code where you are creating your Keys account:

${code}

It is good for 15 minutes, and only there. If you asked for more than one, use the one in the last message.

Nobody from Keys ever asks you for it. Don't give it to anyone: whoever has it can create an account with your address.

If this wasn't you, there is nothing to do. No account is created without the code.
`,
    },
    es: {
      subject: "Tu código para crear una cuenta de Keys",
      text: `Escribe este código donde estás creando tu cuenta de Keys:

${code}

Vale durante 15 minutos, y solo ahí. Si pediste más de uno, usa el del último mensaje.

Nadie de Keys te lo pedirá nunca. No se lo des a nadie: quien lo tenga puede crear una cuenta con tu dirección.

Si no fuiste tú, no tienes que hacer nada. Sin el código no se crea ninguna cuenta.
`,
    },
    pt: {
      subject: "Seu código para criar uma conta no Keys",
      text: `Digite este código onde você está criando a sua conta do Keys:

${code}

Ele vale por 15 minutos, e só ali. Se você pediu mais de um, use o da última mensagem.

Ninguém do Keys vai pedir este código a você. Não passe para ninguém: quem tiver o código pode criar uma conta com o seu endereço.

Se não foi você, não precisa fazer nada. Sem o código, nenhuma conta é criada.
`,
    },
  }[language];
}

/** For an address that already has an account: only its owner is told, not whoever asked. */
export function takenMessage(language: Language): Message {
  return {
    en: {
      subject: "You already have a Keys account",
      text: `Someone asked to create a Keys account with this address, which already has one.

If it was you, open Keys and sign in instead, with your master password and your authenticator.

If it wasn't, there is nothing to do about this request: it changed nothing in your account, and whoever asked wasn't told that it exists. If Keys wrote to you about anything else, do as that message says.
`,
    },
    es: {
      subject: "Ya tienes una cuenta de Keys",
      text: `Alguien pidió crear una cuenta de Keys con esta dirección, que ya tiene una.

Si fuiste tú, abre Keys e inicia sesión, con tu contraseña maestra y tu autenticador.

Si no fuiste tú, no tienes que hacer nada por esta petición: no cambió nada en tu cuenta, y a quien lo pidió no se le dijo que existe. Si Keys te escribió sobre otra cosa, haz lo que dice ese mensaje.
`,
    },
    pt: {
      subject: "Você já tem uma conta no Keys",
      text: `Alguém pediu para criar uma conta do Keys com este endereço, que já tem uma.

Se foi você, abra o Keys e entre nela, com a sua senha mestra e o seu autenticador.

Se não foi, não precisa fazer nada sobre este pedido: ele não mudou nada na sua conta, e quem pediu não ficou sabendo que ela existe. Se o Keys escreveu a você sobre outra coisa, faça o que aquela mensagem diz.
`,
    },
  }[language];
}
