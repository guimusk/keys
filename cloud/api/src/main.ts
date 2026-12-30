import { buildApp } from "./app.js";
import { readConfig } from "./config.js";
import { migrate, postgresDb } from "./db.js";
import { smtpMailer } from "./mail.js";
import { sweep } from "./sweep.js";

const config = readConfig();
const db = postgresDb(config.databaseURL);
await migrate(db);
const app = await buildApp({ db, config, now: () => new Date(), mailer: smtpMailer(config.mail), logger: true });

const clean = (): void => {
  void sweep(app, db, new Date()).catch((error: Error) => app.log.error({ err: { message: error.message } }, "sweep failed"));
};
const sweeping = setInterval(clean, 10 * 60_000);

for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, () => {
    clearInterval(sweeping);
    void app.close().then(() => db.close()).then(() => process.exit(0));
  });
}

await app.listen({ host: "0.0.0.0", port: config.port });
clean();
