import pg from 'pg';
import { PgBoss } from 'pg-boss';
import { Resend } from 'resend';

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error('DATABASE_URL is required');

const pool = new pg.Pool({ connectionString, max: 2 });
const boss = new PgBoss({ connectionString, schema: 'public', createSchema: false, max: 2 });
const QUEUE = 'notification.send';

async function sendEmail(to: string, subject: string | null, body: string) {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) {
    console.log(JSON.stringify({ channel: 'email', to, subject, body, mode: 'log' }));
    return 'logged';
  }
  const resend = new Resend(apiKey);
  const result = await resend.emails.send({
    from: process.env.RESEND_FROM ?? 'ClubERP <alerts@cluberp.local>',
    to,
    subject: subject ?? 'ClubERP',
    text: body,
  });
  return JSON.stringify(result);
}

async function sendSms(to: string, body: string) {
  const url = process.env.SMS_API_URL?.trim();
  if (!url) {
    console.log(JSON.stringify({ channel: 'sms', to, body, mode: 'log' }));
    return 'logged';
  }
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${process.env.SMS_API_KEY ?? ''}`,
    },
    body: JSON.stringify({
      to,
      message: body,
      sender: process.env.SMS_SENDER_ID ?? 'CLUBERP',
    }),
  });
  return `${response.status} ${await response.text()}`;
}

async function processOutbox() {
  const { rows } = await pool.query<{
    id: string;
    tenant_id: string;
    channel: string;
    recipient: string;
    subject: string | null;
    body: string;
    attempts: number;
  }>(
    `UPDATE notification_outbox
     SET status = 'sending', attempts = attempts + 1, updated_at = now()
     WHERE id IN (
       SELECT id FROM notification_outbox
       WHERE status = 'queued' AND available_at <= now()
       ORDER BY created_at
       LIMIT 20
     )
     RETURNING id, tenant_id, channel, recipient, subject, body, attempts`,
  );

  for (const row of rows) {
    try {
      const provider =
        row.channel === 'sms'
          ? await sendSms(row.recipient, row.body)
          : await sendEmail(row.recipient, row.subject, row.body);
      await pool.query(`UPDATE notification_outbox SET status = 'sent', updated_at = now() WHERE id = $1`, [row.id]);
      await pool.query(
        `INSERT INTO notification_log (id, tenant_id, outbox_id, channel, recipient, subject, body, status, provider_response)
         VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, 'sent', $7)`,
        [row.tenant_id, row.id, row.channel, row.recipient, row.subject, row.body, provider],
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const status = row.attempts >= 5 ? 'failed' : 'queued';
      await pool.query(
        `UPDATE notification_outbox SET status = $2, last_error = $3, available_at = now() + interval '1 minute', updated_at = now() WHERE id = $1`,
        [row.id, status, message],
      );
      await pool.query(
        `INSERT INTO notification_log (id, tenant_id, outbox_id, channel, recipient, subject, body, status, provider_response)
         VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, 'failed', $7)`,
        [row.tenant_id, row.id, row.channel, row.recipient, row.subject, row.body, message],
      );
    }
  }
}

async function enqueueReminders() {
  await pool.query(`
    INSERT INTO notification_outbox (id, tenant_id, channel, recipient, subject, body, status)
    SELECT gen_random_uuid(), d.tenant_id, 'email', m.email, 'Subscription due',
           'Dear ' || m.first_name || ', your membership due of ' || d.amount || ' is due on ' || d.due_date || '.',
           'queued'
    FROM subscription_dues d
    JOIN members m ON m.id = d.member_id
    WHERE d.status = 'unpaid'
      AND d.due_date <= CURRENT_DATE + 3
      AND m.status = 'active'
      AND m.email IS NOT NULL
      AND m.email_opt_in = true
      AND NOT EXISTS (
        SELECT 1 FROM notification_outbox o
        WHERE o.tenant_id = d.tenant_id
          AND o.recipient = m.email
          AND o.subject = 'Subscription due'
          AND o.created_at::date = CURRENT_DATE
      )
  `);

  await pool.query(`
    INSERT INTO notification_outbox (id, tenant_id, channel, recipient, subject, body, status)
    SELECT gen_random_uuid(), f.tenant_id, 'sms', p.phone, NULL,
           'ClubERP fixture reminder: kickoff at ' || f.kickoff_at,
           'queued'
    FROM fixtures f
    JOIN players p ON p.squad_id = f.squad_id
    WHERE f.status = 'scheduled'
      AND f.kickoff_at BETWEEN now() AND now() + interval '24 hours'
      AND p.phone IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM notification_outbox o
        WHERE o.tenant_id = f.tenant_id
          AND o.recipient = p.phone
          AND o.body LIKE 'ClubERP fixture reminder%'
          AND o.created_at::date = CURRENT_DATE
      )
  `);
}

await boss.start();
try {
  await boss.createQueue(QUEUE);
} catch {
  /* already exists */
}
await boss.work(QUEUE, async () => {
  await processOutbox();
});

console.log(JSON.stringify({ status: 'worker_started' }));
setInterval(() => {
  void boss.send(QUEUE, { tick: Date.now() }).catch((error) => console.error(error));
}, 3000);
setInterval(() => {
  void enqueueReminders().catch((error) => console.error(error));
}, 60_000);
