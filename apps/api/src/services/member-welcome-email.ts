import { Resend } from 'resend';
import { loadConfig } from '../config.js';
import { logger } from '../lib/logger.js';

export interface MemberWelcomeEmailInput {
  to: string;
  firstName: string;
  lastName: string;
  memberCode: string;
  joinedOn?: string | null;
  clubName: string;
  clubEmail?: string | null;
  clubPhone?: string | null;
  clubAddress?: string | null;
  clubLogoData?: string | null;
  digitalCardUrl?: string | null;
  qrImageUrl?: string | null;
  walletAppleUrl?: string | null;
  walletGoogleUrl?: string | null;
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

function formatJoinedOn(value: string | null | undefined): string {
  if (!value) return '';
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
}

function parseDataUrl(value: string): { mime: string; content: Buffer; filename: string } | null {
  const match = value.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match?.[1] || !match[2]) return null;
  const mime = match[1];
  const ext = mime.split('/')[1]?.replace('jpeg', 'jpg') ?? 'png';
  return { mime, content: Buffer.from(match[2], 'base64'), filename: `club-logo.${ext}` };
}

function publicLogoUrl(): string {
  const appBase = loadConfig().EMAIL_APP_URL.replace(/\/+$/, '');
  const logoBase = /^https:\/\/(?!localhost|127\.0\.0\.1)/i.test(appBase) ? appBase : 'https://clubviyo.com';
  return `${logoBase}/logos/clubviyo-horizontal-color.png`;
}

export async function sendMemberWelcomeEmail(input: MemberWelcomeEmailInput): Promise<{ sent: boolean }> {
  const config = loadConfig();
  const fullName = `${input.firstName} ${input.lastName}`.trim();
  const joinedOn = formatJoinedOn(input.joinedOn);
  const subject = `Welcome to ${input.clubName}, ${input.firstName}`;
  const clubLogo = input.clubLogoData?.trim() ?? '';
  const parsedLogo = clubLogo.startsWith('data:image/') ? parseDataUrl(clubLogo) : null;
  const hostedClubLogo = /^https?:\/\//i.test(clubLogo) ? clubLogo : '';
  const logoSrc = parsedLogo ? 'cid:club-logo' : hostedClubLogo || publicLogoUrl();

  const text = [
    `Welcome to ${input.clubName}, ${input.firstName}.`,
    '',
    `Your membership is now active. You are part of ${input.clubName}, and this place is reserved for you.`,
    '',
    `Member: ${fullName}`,
    `Membership number: ${input.memberCode}`,
    ...(joinedOn ? [`Joined: ${joinedOn}`] : []),
    '',
    'Keep your membership number for club records, events, and member services.',
    ...(input.digitalCardUrl ? [`Digital membership card: ${input.digitalCardUrl}`] : []),
    ...(input.walletAppleUrl ? [`Add to Apple Wallet: ${input.walletAppleUrl}`] : []),
    ...(input.walletGoogleUrl ? [`Add to Google Wallet: ${input.walletGoogleUrl}`] : []),
    '',
    `With warmth,`,
    input.clubName,
    ...(input.clubPhone ? [input.clubPhone] : []),
    ...(input.clubEmail ? [input.clubEmail] : []),
  ].join('\n');

  const safeFirst = escapeHtml(input.firstName);
  const safeName = escapeHtml(fullName);
  const safeClub = escapeHtml(input.clubName);
  const safeCode = escapeHtml(input.memberCode);
  const safeJoined = escapeHtml(joinedOn);
  const safeLogo = escapeHtml(logoSrc);
  const safeEmail = input.clubEmail ? escapeHtml(input.clubEmail) : '';
  const safePhone = input.clubPhone ? escapeHtml(input.clubPhone) : '';
  const safeAddress = input.clubAddress ? escapeHtml(input.clubAddress) : '';
  const safeQr = input.qrImageUrl ? escapeHtml(input.qrImageUrl) : '';
  const safeCardUrl = input.digitalCardUrl ? escapeHtml(input.digitalCardUrl) : '';
  const safeApple = input.walletAppleUrl ? escapeHtml(input.walletAppleUrl) : '';
  const safeGoogle = input.walletGoogleUrl ? escapeHtml(input.walletGoogleUrl) : '';

  const walletButtons = [
    safeApple
      ? `<a href="${safeApple}" style="display:inline-block;margin:0 8px 8px 0;padding:12px 18px;border-radius:999px;background:#12162a;color:#ffffff;font-size:13px;font-weight:700;text-decoration:none;">Add to Apple Wallet</a>`
      : '',
    safeGoogle
      ? `<a href="${safeGoogle}" style="display:inline-block;margin:0 0 8px;padding:12px 18px;border-radius:999px;background:#ffffff;border:1px solid #d9def0;color:#12162a;font-size:13px;font-weight:700;text-decoration:none;">Add to Google Wallet</a>`
      : '',
  ]
    .filter(Boolean)
    .join('');

  const html = `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:0;background:#f4f6fb;font-family:Georgia,'Times New Roman',serif;color:#12162a;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f6fb;padding:28px 12px 40px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:620px;">
            <tr>
              <td align="center" style="padding:8px 0 22px;">
                <img src="${safeLogo}" alt="${safeClub}" height="34" style="display:block;height:34px;width:auto;border:0;outline:none;text-decoration:none;" />
              </td>
            </tr>
            <tr>
              <td style="border-radius:28px;overflow:hidden;background:#ffffff;border:1px solid #e4e8f4;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                  <tr>
                    <td style="padding:36px 32px 18px;background:linear-gradient(180deg,#f7f5ff 0%,#ffffff 100%);">
                      <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:11px;font-weight:700;letter-spacing:0.22em;text-transform:uppercase;color:#ff5a36;">Membership confirmed</div>
                      <h1 style="margin:14px 0 0;font-size:36px;line-height:1.15;font-weight:700;color:#12162a;">Welcome, ${safeFirst}.</h1>
                      <p style="margin:16px 0 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:16px;line-height:1.7;color:#4b5578;">
                        You are now part of <strong style="color:#12162a;">${safeClub}</strong>. This membership is reserved for people who belong here, and we are honoured to welcome you.
                      </p>
                    </td>
                  </tr>
                  <tr>
                    <td style="padding:8px 24px 28px;background:#ffffff;">
                      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-radius:22px;background:#f7f8fd;border:1px solid #e4e8f4;">
                        <tr>
                          <td style="padding:22px 22px 8px;">
                            <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:11px;letter-spacing:0.18em;text-transform:uppercase;color:#6b7394;">Member pass</div>
                            <div style="margin-top:8px;font-size:24px;line-height:1.25;color:#12162a;">${safeName}</div>
                          </td>
                          ${
                            safeQr
                              ? `<td width="108" align="right" style="padding:18px 18px 8px 0;"><img src="${safeQr}" alt="Membership QR" width="88" height="88" style="display:block;width:88px;height:88px;border-radius:12px;background:#ffffff;border:1px solid #e4e8f4;" /></td>`
                              : ''
                          }
                        </tr>
                        <tr>
                          <td colspan="2" style="padding:8px 22px 22px;">
                            <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                              <tr>
                                <td style="padding-top:12px;border-top:1px solid #e4e8f4;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
                                  <div style="font-size:11px;letter-spacing:0.14em;text-transform:uppercase;color:#6b7394;">Membership number</div>
                                  <div style="margin-top:4px;font-size:20px;letter-spacing:0.08em;color:#3d2bff;">${safeCode}</div>
                                </td>
                                <td align="right" style="padding-top:12px;border-top:1px solid #e4e8f4;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
                                  <div style="font-size:11px;letter-spacing:0.14em;text-transform:uppercase;color:#6b7394;">Club</div>
                                  <div style="margin-top:4px;font-size:14px;color:#12162a;">${safeClub}</div>
                                  ${safeJoined ? `<div style="margin-top:6px;font-size:12px;color:#6b7394;">Joined ${safeJoined}</div>` : ''}
                                </td>
                              </tr>
                            </table>
                          </td>
                        </tr>
                      </table>
                      ${
                        safeCardUrl || walletButtons
                          ? `<div style="padding:18px 4px 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
                              ${safeCardUrl ? `<a href="${safeCardUrl}" style="display:inline-block;margin:0 8px 8px 0;padding:12px 18px;border-radius:999px;background:#ff5a36;color:#ffffff;font-size:13px;font-weight:700;text-decoration:none;">Open digital ID</a>` : ''}
                              ${walletButtons}
                            </div>`
                          : ''
                      }
                    </td>
                  </tr>
                  <tr>
                    <td style="padding:0 32px 32px;background:#ffffff;">
                      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                        <tr>
                          <td style="padding:16px 0;border-top:1px solid #eef1f8;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
                            <div style="font-size:13px;font-weight:700;color:#12162a;">You belong here</div>
                            <div style="margin-top:4px;font-size:14px;line-height:1.6;color:#4b5578;">Your name is now on the ${safeClub} membership roll. You are recognised as one of us.</div>
                          </td>
                        </tr>
                        <tr>
                          <td style="padding:16px 0;border-top:1px solid #eef1f8;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
                            <div style="font-size:13px;font-weight:700;color:#12162a;">Keep your member number</div>
                            <div style="margin-top:4px;font-size:14px;line-height:1.6;color:#4b5578;">Use <strong style="color:#12162a;">${safeCode}</strong> for club records, events, and member services.</div>
                          </td>
                        </tr>
                        <tr>
                          <td style="padding:16px 0 0;border-top:1px solid #eef1f8;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
                            <div style="font-size:13px;font-weight:700;color:#12162a;">Stay close to the club</div>
                            <div style="margin-top:4px;font-size:14px;line-height:1.6;color:#4b5578;">Member news and important club notes will come to this email.</div>
                          </td>
                        </tr>
                      </table>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td align="center" style="padding:22px 16px 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:12px;line-height:1.7;color:#6b7394;">
                ${safeAddress ? `${safeAddress}<br />` : ''}
                ${[safePhone, safeEmail ? `<a href="mailto:${safeEmail}" style="color:#3d2bff;text-decoration:none;">${safeEmail}</a>` : ''].filter(Boolean).join(' · ')}
                <div style="margin-top:10px;">With warmth from everyone at ${safeClub}.</div>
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
    logger.info({ event: 'member_welcome_email.logged', to: input.to, clubName: input.clubName, memberCode: input.memberCode });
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
      attachments: parsedLogo
        ? [
            {
              filename: parsedLogo.filename,
              content: parsedLogo.content,
              contentId: 'club-logo',
            },
          ]
        : undefined,
    });
    if (error) {
      logger.error({ err: error, event: 'member_welcome_email.failed', to: input.to });
      return { sent: false };
    }
    logger.info({ event: 'member_welcome_email.sent', id: data?.id, to: input.to, clubName: input.clubName, memberCode: input.memberCode });
    return { sent: true };
  } catch (error) {
    logger.error({ err: error, event: 'member_welcome_email.failed', to: input.to });
    return { sent: false };
  }
}
