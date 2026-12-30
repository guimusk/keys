import type { FastifyBaseLogger } from "fastify";
import type { Context } from "./app.js";
import { newID } from "./crypto.js";
import type { Db } from "./db.js";
import { deliverable, type Language, mailFailure, type Message } from "./mail.js";

/**
 * What an account's owner is told by email. Each takes the master password and a second thing, so
 * it was the owner, or someone who has both:
 *
 * - `device`: one the account didn't know signed in.
 * - `signedOut`: a device was forgotten, or another session ended.
 * - `authenticator`: a new one was set.
 * - `keys`: a rotation.
 * - `access`: the envelopes were replaced (a passkey added, say).
 */
export type Event = "device" | "signedOut" | "authenticator" | "keys" | "access";

/** Of one event confirmed one way, to one account, in 24 hours. The last says there will be no more, since those before may have been the owner's own doing. */
const noticesPerDay = 5;

/**
 * Leaves a notice to be sent, in the transaction of what it tells (which holds the account), so
 * nothing happens without one, whatever becomes of the mail server then. These don't count with the
 * messages of signing up (`mail_counts`), or a stranger asking for those would keep them from being sent.
 */
export async function tell(db: Db, ctx: Context, accountID: string, event: Event, byKit = false): Promise<void> {
  const now = ctx.now();
  await db.query(
    `INSERT INTO notices (id, account_id, event, by_kit, last, happened_at, next_try)
     SELECT $1::uuid, $2::uuid, $3::text, $4::boolean, sent = $7::integer - 1, $5::timestamptz, $5::timestamptz
     FROM (SELECT count(*) AS sent FROM notices WHERE account_id = $2::uuid AND event = $3::text AND by_kit = $4::boolean AND happened_at > $6::timestamptz) today
     WHERE sent < $7::integer`,
    [newID(), accountID, event, byKit, now, new Date(now.getTime() - 86_400_000), noticesPerDay],
  );
}

/** Sends the notices that are due, one after another and out of the way of any request. */
export class NoticeSender {
  private sending: Promise<void> = Promise.resolve();
  private closed = false;

  constructor(private readonly ctx: Context, private readonly log: FastifyBaseLogger) {}

  /** Resolves once those due are sent or were tried, and never fails. */
  send(): Promise<void> {
    this.sending = this.sending.then(() => this.sendDue()).catch((error: Error) => this.log.error({ err: { message: error.message } }, "notices failed"));
    return this.sending;
  }

  /** Waits for the one being sent. The others stay for when the API is back. */
  async close(): Promise<void> {
    this.closed = true;
    await this.sending;
  }

  private async sendDue(): Promise<void> {
    const { db, mailer, now } = this.ctx;
    while (!this.closed) {
      // The next try is set before this one, so one cut short (or failed) is tried again, and two
      // servers don't send the same: in ten minutes, twenty, forty, and then every hour for three
      // days. First those of whoever had the fewest today, so nobody's many hold back another's one.
      const [notice] = await db.query<{ id: string; event: Event; by_kit: boolean; last: boolean; happened_at: Date; next_try: Date | null; email: string; language: Language }>(
        `WITH due AS MATERIALIZED (
           SELECT id FROM notices n WHERE next_try <= $1::timestamptz
           ORDER BY (SELECT count(*) FROM notices o WHERE o.account_id = n.account_id AND o.happened_at > $1::timestamptz - interval '1 day'), next_try
           LIMIT 1 FOR UPDATE SKIP LOCKED
         )
         UPDATE notices n SET tries = tries + 1,
           next_try = CASE WHEN happened_at > $1::timestamptz - interval '3 days' THEN $1::timestamptz + LEAST(interval '10 minutes' * (1 << LEAST(tries, 3)), interval '1 hour') END
         FROM due, accounts a WHERE n.id = due.id AND a.id = n.account_id
         RETURNING n.id, n.event, n.by_kit, n.last, n.happened_at, n.next_try, a.email, a.language`,
        [now()],
      );
      if (!notice) return;
      try {
        await mailer.send(deliverable(notice.email)!, noticeMessage({ event: notice.event, byKit: notice.by_kit, last: notice.last, happenedAt: new Date(notice.happened_at) }, notice.language));
      } catch (error) {
        const mail = mailFailure(error);
        this.log.error({ mail }, notice.next_try ? "notice not sent, to be tried again" : "notice not sent, given up");
        // An address or a message refused is this one's trouble. Any other is the mail server's (421: it is closing), and the rest wait for the next time.
        if ((mail.reason === "EENVELOPE" || mail.reason === "EMESSAGE") && mail.responseCode !== 421) continue;
        return;
      }
      await db.query("UPDATE notices SET next_try = NULL WHERE id = $1", [notice.id]);
    }
  }
}

interface Words {
  locale: string;
  when: string;
  /** When it was the owner, and what is never asked for. */
  yours: string;
  never: string;
  /** With the last there will be today. */
  last: string;
  /**
   * What to do otherwise. A rotation, always: it takes out devices no list shows any more (one that
   * signed in and out, say), changes the secret key, and replaces envelopes someone may have left.
   */
  act: string;
  /** For each event: the subject, what happened, and what it means if it wasn't the owner (and, for `keys`, what to do). */
  events: Record<Event, (byKit: boolean) => [subject: string, what: string, otherwise: string]>;
}

const words: Record<Language, Words> = {
  en: {
    locale: "en", when: "When",
    yours: "If this was you, there is nothing to do.",
    never: "Keys never asks by email for your master password, your recovery sheet or a code, and there are no links in its messages.",
    last: "This is the fifth message like this one in 24 hours. There will be no more like it for up to a day: look at the devices of your account in Keys.",
    act: "Open Keys on a device of yours and change the account's keys, keeping only the devices you have with you: every other one is taken out, and you get a new recovery sheet. Then set a new authenticator, and change the passwords you keep in Keys, the most important first. If your codes aren't accepted, use your recovery sheet: it confirms the change of keys or, if Keys asks you to sign in, sets a new authenticator first.",
    events: {
      device: () => [
        "A new device signed in to your Keys account",
        "A device your account didn't know signed in to it, with your master password, your account's secret key and a code from your authenticator.",
        "If it wasn't, someone has all three, and may have seen what you keep.",
      ],
      signedOut: () => [
        "A device was signed out of your Keys account",
        "A device was signed out of your account, with your master password and a code from your authenticator. If it is one of yours, it will ask you to sign in again.",
        "If it wasn't, someone has both.",
      ],
      authenticator: (byKit) => [
        "Your Keys account has a new authenticator",
        `The authenticator of your account was replaced, with your master password and ${byKit ? "your recovery sheet" : "a code from the one before"}. The one before no longer works.`,
        byKit ? "If it wasn't, someone has both, and may have seen what you keep." : "If it wasn't, someone has your master password and had your authenticator.",
      ],
      keys: (byKit) => [
        "The keys of your Keys account were changed",
        `The keys of your account were changed, with your master password and ${byKit ? "your recovery sheet" : "a code from your authenticator"}. It is what removing a device does. The recovery sheet you had until then no longer works.`,
        "If it wasn't, someone did it from a device in your account, and may have seen what you keep. Change those passwords, the most important first: your devices still open what they had. If one of yours is still in the account, use it to change the keys again, keeping only the devices you have with you, and set a new authenticator.",
      ],
      access: () => [
        "The ways to open your Keys vault were changed",
        "The ways to open your vault were changed (a passkey added or taken away, for example), with your master password and a code from your authenticator.",
        "If it wasn't, someone has both, and may have seen what you keep.",
      ],
    },
  },
  es: {
    locale: "es", when: "Cuándo",
    yours: "Si fuiste tú, no tienes que hacer nada.",
    never: "Keys nunca pide por correo tu contraseña maestra, tu hoja de recuperación ni un código, y sus mensajes no tienen enlaces.",
    last: "Este es el quinto mensaje como este en 24 horas. No habrá más iguales hasta dentro de un día como máximo: mira los dispositivos de tu cuenta en Keys.",
    act: "Abre Keys en un dispositivo tuyo y cambia las claves de la cuenta, dejando solo los dispositivos que tienes contigo: todos los demás salen, y recibes una hoja de recuperación nueva. Después configura un autenticador nuevo y cambia las contraseñas que guardas en Keys, empezando por las más importantes. Si no acepta tus códigos, usa tu hoja de recuperación: con ella confirmas el cambio de claves o, si Keys te pide iniciar sesión, configuras antes un autenticador nuevo.",
    events: {
      device: () => [
        "Un dispositivo nuevo entró en tu cuenta de Keys",
        "Un dispositivo que tu cuenta no conocía entró en ella, con tu contraseña maestra, la clave secreta de tu cuenta y un código de tu autenticador.",
        "Si no fuiste tú, alguien tiene las tres cosas y puede haber visto lo que guardas.",
      ],
      signedOut: () => [
        "Se cerró la sesión de un dispositivo en tu cuenta de Keys",
        "Se cerró la sesión de un dispositivo en tu cuenta, con tu contraseña maestra y un código de tu autenticador. Si es uno de los tuyos, te pedirá que inicies sesión de nuevo.",
        "Si no fuiste tú, alguien tiene las dos cosas.",
      ],
      authenticator: (byKit) => [
        "Tu cuenta de Keys tiene un autenticador nuevo",
        `Se cambió el autenticador de tu cuenta, con tu contraseña maestra y ${byKit ? "tu hoja de recuperación" : "un código del anterior"}. El anterior ya no funciona.`,
        byKit ? "Si no fuiste tú, alguien tiene las dos cosas y puede haber visto lo que guardas." : "Si no fuiste tú, alguien tiene tu contraseña maestra y tuvo tu autenticador.",
      ],
      keys: (byKit) => [
        "Se cambiaron las claves de tu cuenta de Keys",
        `Se cambiaron las claves de tu cuenta, con tu contraseña maestra y ${byKit ? "tu hoja de recuperación" : "un código de tu autenticador"}. Es lo que pasa al quitar un dispositivo. La hoja de recuperación que tenías hasta entonces ya no sirve.`,
        "Si no fuiste tú, alguien lo hizo desde un dispositivo de tu cuenta y puede haber visto lo que guardas. Cambia esas contraseñas, empezando por las más importantes: tus dispositivos todavía abren lo que tenían. Si alguno de los tuyos sigue en la cuenta, úsalo para cambiar las claves otra vez, dejando solo los dispositivos que tienes contigo, y configura un autenticador nuevo.",
      ],
      access: () => [
        "Cambiaron las formas de abrir tu bóveda de Keys",
        "Cambiaron las formas de abrir tu bóveda (al añadir o quitar una llave de acceso, por ejemplo), con tu contraseña maestra y un código de tu autenticador.",
        "Si no fuiste tú, alguien tiene las dos cosas y puede haber visto lo que guardas.",
      ],
    },
  },
  pt: {
    locale: "pt-BR", when: "Quando",
    yours: "Se foi você, não precisa fazer nada.",
    never: "O Keys nunca pede por e-mail a sua senha mestra, a sua folha de recuperação ou um código, e as mensagens dele não têm links.",
    last: "Esta é a quinta mensagem como esta em 24 horas. Não haverá outras iguais por até um dia: confira no Keys os aparelhos da sua conta.",
    act: "Abra o Keys em um aparelho seu e troque as chaves da conta, mantendo só os aparelhos que estão com você: todos os outros saem, e você recebe uma folha de recuperação nova. Depois configure um autenticador novo e troque as senhas que você guarda no Keys, começando pelas mais importantes. Se os seus códigos não forem aceitos, use a sua folha de recuperação: com ela você confirma a troca das chaves ou, se o Keys pedir para entrar na conta, configura antes um autenticador novo.",
    events: {
      device: () => [
        "Um aparelho novo entrou na sua conta do Keys",
        "Um aparelho que a sua conta não conhecia entrou nela, com a sua senha mestra, a chave secreta da conta e um código do seu autenticador.",
        "Se não foi, alguém tem as três coisas e pode ter visto o que você guarda.",
      ],
      signedOut: () => [
        "Um aparelho foi desconectado da sua conta do Keys",
        "Um aparelho foi desconectado da sua conta, com a sua senha mestra e um código do seu autenticador. Se for um dos seus, ele vai pedir para você entrar de novo.",
        "Se não foi, alguém tem as duas coisas.",
      ],
      authenticator: (byKit) => [
        "A sua conta do Keys tem um autenticador novo",
        `O autenticador da sua conta foi trocado, com a sua senha mestra e ${byKit ? "a sua folha de recuperação" : "um código do anterior"}. O anterior não funciona mais.`,
        byKit ? "Se não foi, alguém tem as duas coisas e pode ter visto o que você guarda." : "Se não foi, alguém tem a sua senha mestra e teve o seu autenticador.",
      ],
      keys: (byKit) => [
        "As chaves da sua conta do Keys foram trocadas",
        `As chaves da sua conta foram trocadas, com a sua senha mestra e ${byKit ? "a sua folha de recuperação" : "um código do seu autenticador"}. É o que acontece ao remover um aparelho. A folha de recuperação que você tinha até então não vale mais.`,
        "Se não foi, alguém fez isso de um aparelho que está na sua conta e pode ter visto o que você guarda. Troque essas senhas, começando pelas mais importantes: os seus aparelhos ainda abrem o que já tinham. Se algum deles continua na conta, use-o para trocar as chaves de novo, mantendo só os aparelhos que estão com você, e configure um autenticador novo.",
      ],
      access: () => [
        "As formas de abrir o seu cofre do Keys mudaram",
        "As formas de abrir o seu cofre mudaram (uma chave de acesso adicionada ou retirada, por exemplo), com a sua senha mestra e um código do seu autenticador.",
        "Se não foi, alguém tem as duas coisas e pode ter visto o que você guarda.",
      ],
    },
  },
};

/** In the account's language, with the time it happened (the message may come later) and no link, name or address of whoever did it. */
export function noticeMessage({ event, byKit, last, happenedAt }: { event: Event; byKit: boolean; last: boolean; happenedAt: Date }, language: Language): Message {
  const { locale, when, yours, never, act, events, ...rest } = words[language];
  const [subject, what, otherwise] = events[event](byKit);
  const time = new Intl.DateTimeFormat(locale, { dateStyle: "long", timeStyle: "short", timeZone: "UTC" }).format(happenedAt);
  const paragraphs = [what, `${when}: ${time} (UTC)`, yours, event === "keys" ? otherwise : `${otherwise} ${act}`, ...(last ? [rest.last] : []), never];
  return { subject, text: `${paragraphs.join("\n\n")}\n` };
}
