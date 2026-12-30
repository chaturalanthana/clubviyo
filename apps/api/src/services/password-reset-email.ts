import { Resend } from 'resend';
import { loadConfig } from '../config.js';
import { logger } from '../lib/logger.js';

export interface PasswordResetEmailInput {
  to: string;
  displayName: string;
  clubName: string;
  resetUrl: string;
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

export async function sendPasswordResetEmail(input: PasswordResetEmailInput): Promise<{ sent: boolean }> {
  const config = loadConfig();
  const appBase = config.EMAIL_APP_URL.replace(/\/+$/, '');
  const logoBase = /^https:\/\/(?!localhost|127\.0\.0\.1)/i.test(appBase) ? appBase : 'https://clubviyo.com';
  const logoUrl = `${logoBase}/logos/clubviyo-horizontal-color.png`;
  const subject = `Verify and reset your ${input.clubName} password`;

  const text = [
    `Hi ${input.displayName},`,
    '',
    `We received a request to reset the password for your ClubViYo account (${input.to}).`,
    '',
    'Open this link to verify your email and choose a new password:',
    input.resetUrl,
    '',
    'This link expires in 1 hour. If you did not request a password reset, you can ignore this email.',
  ].join('\n');

  const safeName = escapeHtml(input.displayName);
  const safeClub = escapeHtml(input.clubName);
  const safeEmail = escapeHtml(input.to);
  const safeResetUrl = escapeHtml(input.resetUrl);
  const safeLogoUrl = escapeHtml(logoUrl);

  const html = `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:0;background:#f4f5f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#120e33;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f5f7;padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 0 20px;">
            <tr>
              <td align="center" style="padding:0 0 4px;">
                <img src="${safeLogoUrl}" alt="ClubViYo" height="36" style="display:block;height:36px;width:auto;border:0;outline:none;text-decoration:none;" />
              </td>
            </tr>
          </table>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e5e7eb;">
            <tr>
              <td style="background:#120e33;padding:28px 32px;">
                <div style="font-size:12px;font-weight:700;letter-spacing:0.14em;text-transform:uppercase;color:#ff5a36;">ClubViYo</div>
                <h1 style="margin:8px 0 0;font-size:22px;line-height:1.3;font-weight:700;color:#ffffff;">Verify and reset your password</h1>
              </td>
            </tr>
            <tr>
              <td style="padding:28px 32px;">
                <p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#334155;">Hi <strong>${safeName}</strong>,</p>
                <p style="margin:0 0 20px;font-size:15px;line-height:1.6;color:#334155;">
                  We received a request to reset the password for your ClubViYo account on <strong>${safeClub}</strong>. Open the link below to verify this email address and choose a new password.
                </p>
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;margin:0 0 24px;">
                  <tr>
                    <td style="padding:16px 20px;font-size:14px;line-height:1.7;color:#1e293b;">
                      <div><span style="color:#64748b;">Club:</span> <strong>${safeClub}</strong></div>
                      <div><span style="color:#64748b;">Sign-in email:</span> <strong>${safeEmail}</strong></div>
                      <div><span style="color:#64748b;">Link expires:</span> <strong>1 hour</strong></div>
                    </td>
                  </tr>
                </table>
                <table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 24px;">
                  <tr>
                    <td style="border-radius:999px;background:#ff5a36;">
                      <a href="${safeResetUrl}" style="display:inline-block;padding:12px 26px;font-size:14px;font-weight:700;color:#ffffff;text-decoration:none;">Verify and reset password</a>
                    </td>
                  </tr>
                </table>
                <p style="margin:0 0 12px;font-size:13px;line-height:1.6;color:#64748b;">
                  If the button does not work, copy and paste this link into your browser:
                </p>
                <p style="margin:0 0 20px;font-size:13px;line-height:1.6;word-break:break-all;">
                  <a href="${safeResetUrl}" style="color:#ff5a36;text-decoration:underline;">${safeResetUrl}</a>
                </p>
                <p style="margin:0;font-size:13px;line-height:1.6;color:#64748b;">
                  If you did not request a password reset, you can ignore this email. Your password will stay the same.
                </p>
              </td>
            </tr>
            <tr>
              <td style="padding:16px 32px;background:#f8fafc;border-top:1px solid #e5e7eb;font-size:12px;color:#94a3b8;">
                Sent by ClubViYo on behalf of ${safeClub}.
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
    logger.info({ event: 'password_reset_email.logged', to: input.to, clubName: input.clubName });
    return { sent: false };
  }

  try {
    const resend = new Resend(apiKey);
    const { data, error } = await resend.emails.send({
      from: formatSenderFrom('ClubViYo', config.RESEND_FROM),
      to: [input.to],
      subject,
      html,
      text,
    });
    if (error) {
      logger.error({ err: error, event: 'password_reset_email.failed', to: input.to });
      return { sent: false };
    }
    logger.info({ event: 'password_reset_email.sent', id: data?.id, to: input.to, clubName: input.clubName });
    return { sent: true };
  } catch (error) {
    logger.error({ err: error, event: 'password_reset_email.failed', to: input.to });
    return { sent: false };
  }
}
