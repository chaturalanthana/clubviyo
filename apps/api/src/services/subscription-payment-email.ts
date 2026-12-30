import { Resend } from 'resend';
import { loadConfig } from '../config.js';
import { logger } from '../lib/logger.js';

export interface SubscriptionPaymentEmailInput {
  to: string;
  firstName: string;
  lastName: string;
  memberCode: string;
  clubName: string;
  clubEmail?: string | null;
  clubPhone?: string | null;
  planName: string;
  amount: string;
  currency: string;
  paidOn: string;
  startDate: string;
  endDate: string;
  receiptNumber: string;
  receiptPdf: Buffer;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function formatSenderFrom(displayName: string, configuredFrom: string): string {
  const match = configuredFrom.match(/<([^>]+)>/);
  const address = (match?.[1] ?? configuredFrom).trim();
  const cleanName = displayName.replace(/[\r\n"<>]/g, '').trim();
  return cleanName ? `${cleanName} <${address}>` : configuredFrom;
}

function formatDate(value: string): string {
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
}

function formatAmount(amount: string, currency: string): string {
  const value = Number(amount);
  const formatted = Number.isFinite(value)
    ? value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : amount;
  return `${formatted} ${currency}`;
}

function publicLogoUrl(): string {
  const appBase = loadConfig().EMAIL_APP_URL.replace(/\/+$/, '');
  const logoBase = /^https:\/\/(?!localhost|127\.0\.0\.1)/i.test(appBase) ? appBase : 'https://clubviyo.com';
  return `${logoBase}/logos/clubviyo-horizontal-color.png`;
}

export async function sendSubscriptionPaymentEmail(input: SubscriptionPaymentEmailInput): Promise<{ sent: boolean }> {
  const config = loadConfig();
  const fullName = `${input.firstName} ${input.lastName}`.trim();
  const amount = formatAmount(input.amount, input.currency);
  const subject = `${input.clubName} membership renewed until ${formatDate(input.endDate)}`;
  const text = [
    `Dear ${fullName},`,
    '',
    `Thank you. Your ${input.clubName} membership payment has been received.`,
    '',
    `Member: ${fullName} (${input.memberCode})`,
    `Plan: ${input.planName}`,
    `Amount: ${amount}`,
    `Paid on: ${formatDate(input.paidOn)}`,
    `Valid from: ${formatDate(input.startDate)}`,
    `Expires on: ${formatDate(input.endDate)}`,
    `Receipt: ${input.receiptNumber}`,
    '',
    `Your payment receipt ${input.receiptNumber} is attached.`,
    '',
    `If you have any questions about this payment, please contact ${input.clubName}.`,
    '',
    'Kind regards,',
    input.clubName,
  ].join('\n');

  const safe = {
    first: escapeHtml(input.firstName),
    name: escapeHtml(fullName),
    club: escapeHtml(input.clubName),
    code: escapeHtml(input.memberCode),
    plan: escapeHtml(input.planName),
    amount: escapeHtml(amount),
    paidOn: escapeHtml(formatDate(input.paidOn)),
    startDate: escapeHtml(formatDate(input.startDate)),
    endDate: escapeHtml(formatDate(input.endDate)),
    receipt: escapeHtml(input.receiptNumber),
    logo: escapeHtml(publicLogoUrl()),
    email: input.clubEmail ? escapeHtml(input.clubEmail) : '',
    phone: input.clubPhone ? escapeHtml(input.clubPhone) : '',
  };

  const html = `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:0;background:#f4f6fb;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#12162a;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f6fb;padding:28px 12px 40px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;">
            <tr>
              <td align="center" style="padding:8px 0 20px;">
                <img src="${safe.logo}" alt="${safe.club}" height="34" style="display:block;height:34px;width:auto;border:0;" />
              </td>
            </tr>
            <tr>
              <td style="background:#ffffff;border:1px solid #e4e8f4;border-radius:24px;padding:32px;">
                <div style="font-size:11px;font-weight:700;letter-spacing:0.18em;text-transform:uppercase;color:#3d2bff;">Membership payment received</div>
                <h1 style="margin:12px 0 0;font-family:Georgia,'Times New Roman',serif;font-size:28px;line-height:1.25;color:#12162a;">Thank you, ${safe.first}.</h1>
                <p style="margin:14px 0 0;font-size:15px;line-height:1.7;color:#4b5578;">
                  Your membership with <strong style="color:#12162a;">${safe.club}</strong> is active through <strong style="color:#12162a;">${safe.endDate}</strong>.
                </p>
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:22px;background:#f7f8fd;border:1px solid #e4e8f4;border-radius:16px;border-collapse:separate;overflow:hidden;">
                  <tr>
                    <td style="padding:14px 20px;width:38%;border-bottom:1px solid #e4e8f4;font-size:13px;color:#6b7394;vertical-align:top;">Member</td>
                    <td style="padding:14px 20px;border-bottom:1px solid #e4e8f4;font-size:14px;font-weight:700;color:#12162a;vertical-align:top;">${safe.name} (${safe.code})</td>
                  </tr>
                  <tr>
                    <td style="padding:14px 20px;width:38%;border-bottom:1px solid #e4e8f4;font-size:13px;color:#6b7394;vertical-align:top;">Plan</td>
                    <td style="padding:14px 20px;border-bottom:1px solid #e4e8f4;font-size:14px;font-weight:700;color:#12162a;vertical-align:top;">${safe.plan}</td>
                  </tr>
                  <tr>
                    <td style="padding:14px 20px;width:38%;border-bottom:1px solid #e4e8f4;font-size:13px;color:#6b7394;vertical-align:top;">Amount</td>
                    <td style="padding:14px 20px;border-bottom:1px solid #e4e8f4;font-size:14px;font-weight:700;color:#12162a;vertical-align:top;">${safe.amount}</td>
                  </tr>
                  <tr>
                    <td style="padding:14px 20px;width:38%;border-bottom:1px solid #e4e8f4;font-size:13px;color:#6b7394;vertical-align:top;">Paid on</td>
                    <td style="padding:14px 20px;border-bottom:1px solid #e4e8f4;font-size:14px;font-weight:700;color:#12162a;vertical-align:top;">${safe.paidOn}</td>
                  </tr>
                  <tr>
                    <td style="padding:14px 20px;width:38%;border-bottom:1px solid #e4e8f4;font-size:13px;color:#6b7394;vertical-align:top;">Valid from</td>
                    <td style="padding:14px 20px;border-bottom:1px solid #e4e8f4;font-size:14px;font-weight:700;color:#12162a;vertical-align:top;">${safe.startDate}</td>
                  </tr>
                  <tr>
                    <td style="padding:14px 20px;width:38%;border-bottom:1px solid #e4e8f4;font-size:13px;color:#6b7394;vertical-align:top;">Expires on</td>
                    <td style="padding:14px 20px;border-bottom:1px solid #e4e8f4;font-size:14px;font-weight:700;color:#12162a;vertical-align:top;">${safe.endDate}</td>
                  </tr>
                  <tr>
                    <td style="padding:14px 20px;width:38%;font-size:13px;color:#6b7394;vertical-align:top;">Receipt</td>
                    <td style="padding:14px 20px;font-size:14px;font-weight:700;color:#12162a;vertical-align:top;">${safe.receipt}</td>
                  </tr>
                </table>
                <p style="margin:20px 0 0;font-size:13px;line-height:1.6;color:#6b7394;">
                  Your payment receipt <strong style="color:#12162a;">${safe.receipt}</strong> is attached to this email.
                </p>
                <p style="margin:10px 0 0;font-size:13px;line-height:1.6;color:#6b7394;">
                  If you have any questions about this payment, please contact ${safe.club}.
                </p>
              </td>
            </tr>
            <tr>
              <td align="center" style="padding:18px 12px 0;font-size:12px;line-height:1.7;color:#6b7394;">
                ${[safe.phone, safe.email].filter(Boolean).join(' · ')}
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  const apiKey = config.RESEND_API_KEY?.trim();
  if (!apiKey) {
    logger.info({ event: 'subscription_payment_email.logged', to: input.to, memberCode: input.memberCode });
    return { sent: false };
  }

  try {
    const resend = new Resend(apiKey);
    const { data, error } = await resend.emails.send({
      from: formatSenderFrom(input.clubName, config.RESEND_FROM),
      to: [input.to],
      replyTo: input.clubEmail?.trim() || undefined,
      subject,
      html,
      text,
      attachments: [
        {
          filename: `${input.receiptNumber}.pdf`,
          content: input.receiptPdf,
        },
      ],
    });
    if (error) {
      logger.error({ err: error, event: 'subscription_payment_email.failed', to: input.to });
      return { sent: false };
    }
    logger.info({ event: 'subscription_payment_email.sent', id: data?.id, to: input.to, memberCode: input.memberCode });
    return { sent: true };
  } catch (error) {
    logger.error({ err: error, event: 'subscription_payment_email.failed', to: input.to });
    return { sent: false };
  }
}
