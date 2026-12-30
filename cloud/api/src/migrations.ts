/**
 * The schema, one entry per migration (never edited once shipped: add the next one). The server
 * holds what devices seal (versions, device lists, envelopes, deliveries, receipts) as the JSON they sent,
 * with the few header fields it checks the chain with pulled out beside it, and each device's
 * public signing key, which everything it writes must be signed with.
 */
export const migrations: string[][] = [
  [
    `CREATE TABLE accounts (
      id uuid PRIMARY KEY,
      email text NOT NULL UNIQUE,
      -- What its owner is written to in.
      language text NOT NULL,
      server_salt bytea NOT NULL,
      iterations integer NOT NULL,
      login_salt bytea NOT NULL,
      login_hash bytea NOT NULL,
      totp_secret bytea NOT NULL,
      totp_last_step bigint NOT NULL DEFAULT 0,
      -- Authenticator codes tried (after a right login secret) since totp_window began.
      totp_attempts integer NOT NULL DEFAULT 0,
      totp_window timestamptz NOT NULL DEFAULT now(),
      -- The same for passwords tried with the recovery kit's word in place of a code, for a new
      -- authenticator and for a rotation.
      kit_attempts integer NOT NULL DEFAULT 0,
      kit_window timestamptz NOT NULL DEFAULT now(),
      kit_rotation_attempts integer NOT NULL DEFAULT 0,
      kit_rotation_window timestamptz NOT NULL DEFAULT now(),
      -- When the authenticator was last set (the kit's time, if by the kit): none signed until then sets another.
      totp_set_at bigint NOT NULL DEFAULT 0,
      created_at timestamptz NOT NULL DEFAULT now()
    )`,
    `CREATE TABLE signups (
      account_id uuid PRIMARY KEY,
      email text NOT NULL,
      language text NOT NULL,
      server_salt bytea NOT NULL,
      totp_secret bytea NOT NULL,
      -- The code sent to the address (keyed: eight digits could be guessed from a plain hash), how
      -- many were tried, and whether it was given.
      code_hash bytea NOT NULL,
      tries integer NOT NULL DEFAULT 0,
      confirmed boolean NOT NULL DEFAULT false,
      expires_at timestamptz NOT NULL
    )`,
    // Messages sent since each window began: to a mailbox (keyed, so it isn't a list of addresses), and to everyone.
    `CREATE TABLE mail_counts (
      key bytea PRIMARY KEY,
      began timestamptz NOT NULL,
      sent integer NOT NULL
    )`,
    // What accounts' owners are told by email (`notices.ts`): to be sent from next_try on, or, once that is null, kept for a day to be counted.
    `CREATE TABLE notices (
      id uuid PRIMARY KEY,
      account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      event text NOT NULL,
      by_kit boolean NOT NULL,
      last boolean NOT NULL,
      happened_at timestamptz NOT NULL,
      tries integer NOT NULL DEFAULT 0,
      next_try timestamptz
    )`,
    `CREATE INDEX notices_account ON notices (account_id)`,
    `CREATE TABLE devices (
      account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      device_id uuid NOT NULL,
      signing_key bytea NOT NULL,
      added_at timestamptz NOT NULL DEFAULT now(),
      -- How far it has read, in its own signed word: the last it sent, and what puts them in order.
      receipt text,
      receipt_list bigint,
      receipt_vault bigint,
      receipt_reads bigint,
      PRIMARY KEY (account_id, device_id),
      UNIQUE (account_id, signing_key)
    )`,
    `CREATE TABLE sessions (
      id uuid PRIMARY KEY,
      account_id uuid NOT NULL,
      device_id uuid NOT NULL,
      token_hash bytea NOT NULL UNIQUE,
      created_at timestamptz NOT NULL DEFAULT now(),
      last_seen_at timestamptz NOT NULL DEFAULT now(),
      expires_at timestamptz NOT NULL,
      FOREIGN KEY (account_id, device_id) REFERENCES devices(account_id, device_id) ON DELETE CASCADE
    )`,
    `CREATE INDEX sessions_account ON sessions (account_id)`,
    `CREATE TABLE envelopes (
      account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      position integer NOT NULL,
      method text NOT NULL,
      key_epoch bigint NOT NULL,
      body text NOT NULL,
      PRIMARY KEY (account_id, position)
    )`,
    `CREATE TABLE vault_versions (
      account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      version bigint NOT NULL,
      hash bytea NOT NULL,
      key_epoch bigint NOT NULL,
      -- The device that sent it, and the version of the other chain it names: what a rotation that
      -- goes around the last ones goes by.
      sender_id uuid NOT NULL,
      other_version bigint NOT NULL,
      -- Its signed header, which stays for good, and the bytes that takes.
      size integer NOT NULL,
      body text NOT NULL,
      -- Its contents, which go in time (history.ts), and the key that signed them: whose they are.
      sealed text,
      sender_key bytea NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (account_id, version)
    )`,
    `CREATE INDEX vault_versions_kept ON vault_versions (account_id, version) WHERE sealed IS NOT NULL`,
    `CREATE INDEX vault_versions_epoch ON vault_versions (account_id, key_epoch) INCLUDE (size)`,
    `CREATE TABLE device_lists (
      account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      version bigint NOT NULL,
      hash bytea NOT NULL,
      key_epoch bigint NOT NULL,
      -- The device that sent it, and the version of the other chain it names: what a rotation that
      -- goes around the last ones goes by.
      sender_id uuid NOT NULL,
      other_version bigint NOT NULL,
      size integer NOT NULL,
      body text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (account_id, version)
    )`,
    `CREATE INDEX device_lists_epoch ON device_lists (account_id, key_epoch) INCLUDE (size)`,
    `CREATE TABLE deliveries (
      account_id uuid NOT NULL,
      recipient_id uuid NOT NULL,
      size integer NOT NULL,
      body text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (account_id, recipient_id),
      FOREIGN KEY (account_id, recipient_id) REFERENCES devices(account_id, device_id) ON DELETE CASCADE
    )`,
    `CREATE TABLE pairing_channels (
      id uuid PRIMARY KEY,
      account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      opener_session uuid NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
      token_hash bytea NOT NULL,
      commitment text,
      challenge text,
      request text,
      delivery text,
      expires_at timestamptz NOT NULL
    )`,
  ],
];
