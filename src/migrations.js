// ترحيلات قاعدة البيانات: كل تعديل على الشكل بيتسجل بمعرّف، وبيتطبق مرة واحدة.
// أي تعديل جديد بيتضاف في آخر القايمة، ومحدش بيعدّل ترحيل قديم اتطبق.

export const MIGRATIONS = [
  {
    id: '001-core',
    statements: [
      `CREATE TABLE users (
        id            INTEGER PRIMARY KEY AUTOINCREMENT,
        public_id     TEXT NOT NULL UNIQUE,
        name          TEXT NOT NULL,
        email         TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        created_at    TEXT NOT NULL
      )`,
      `CREATE TABLE sessions (
        token      TEXT PRIMARY KEY,
        user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL
      )`,
      `CREATE TABLE circles (
        id           INTEGER PRIMARY KEY AUTOINCREMENT,
        invite_code  TEXT NOT NULL UNIQUE,
        name         TEXT NOT NULL,
        amount_egp   INTEGER NOT NULL,
        slots        INTEGER NOT NULL,
        start_month  TEXT NOT NULL,
        note         TEXT NOT NULL DEFAULT '',
        owner_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        status       TEXT NOT NULL DEFAULT 'forming'
                     CHECK (status IN ('forming', 'active', 'closed')),
        drawn_at     TEXT,
        drawn_order  TEXT,
        member_set   TEXT,
        draw_proof   TEXT,
        created_at   TEXT NOT NULL
      )`,
      `CREATE TABLE memberships (
        id           INTEGER PRIMARY KEY AUTOINCREMENT,
        circle_id    INTEGER NOT NULL REFERENCES circles(id) ON DELETE CASCADE,
        user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        role         TEXT NOT NULL CHECK (role IN ('owner', 'member')),
        payout_round INTEGER,
        joined_at    TEXT NOT NULL,
        UNIQUE (circle_id, user_id)
      )`,
      `CREATE TABLE rounds (
        id           INTEGER PRIMARY KEY AUTOINCREMENT,
        circle_id    INTEGER NOT NULL REFERENCES circles(id) ON DELETE CASCADE,
        round_no     INTEGER NOT NULL,
        recipient_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        due_month    TEXT NOT NULL,
        created_at   TEXT NOT NULL,
        UNIQUE (circle_id, round_no)
      )`,
      `CREATE TABLE contributions (
        id           INTEGER PRIMARY KEY AUTOINCREMENT,
        round_id     INTEGER NOT NULL REFERENCES rounds(id) ON DELETE CASCADE,
        user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        amount_egp   INTEGER NOT NULL,
        claimed_at   TEXT,
        confirmed_at TEXT,
        UNIQUE (round_id, user_id)
      )`,
      'CREATE INDEX idx_memberships_user ON memberships(user_id)',
      'CREATE INDEX idx_memberships_circle ON memberships(circle_id)',
      'CREATE INDEX idx_rounds_circle ON rounds(circle_id)',
      'CREATE INDEX idx_contributions_round ON contributions(round_id)',
      'CREATE INDEX idx_contributions_user ON contributions(user_id)',
    ],
  },
];

export async function migrate(client, { log = () => {} } = {}) {
  await client.execute(
    'CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, applied_at TEXT NOT NULL)'
  );
  const done = await client.execute('SELECT id FROM schema_migrations');
  const applied = new Set(done.rows.map((row) => row.id));
  for (const migration of MIGRATIONS) {
    if (applied.has(migration.id)) continue;
    await client.batch(
      [
        ...migration.statements.map((sql) => ({ sql, args: [] })),
        {
          sql: 'INSERT INTO schema_migrations (id, applied_at) VALUES (?, ?)',
          args: [migration.id, new Date().toISOString()],
        },
      ],
      'write'
    );
    log(`applied migration ${migration.id}`);
  }
}

export async function appliedMigrations(client) {
  const result = await client.execute('SELECT id, applied_at FROM schema_migrations ORDER BY id');
  return result.rows;
}
