import { Resend } from "resend";
import { SCHOOL } from "@nkps/shared/lib/constants";
import { MIN_PASSWORD_LENGTH } from "@nkps/shared/lib/password-policy";

/**
 * Escape a string for safe interpolation into HTML email bodies. User-supplied
 * fields (contact form, rejection reasons) must pass through this before being
 * placed in markup, otherwise a submitter can inject arbitrary HTML/links that
 * render in the recipient's mail client.
 */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const RESEND_API_KEY = process.env.RESEND_API_KEY;
const FROM_EMAIL =
  process.env.FROM_EMAIL || `${SCHOOL.name} <noreply@nkpublicschool.org>`;
const REPLY_TO_EMAIL = process.env.REPLY_TO_EMAIL || SCHOOL.email[0];

let cachedClient: Resend | null = null;

function getClient(): Resend {
  if (cachedClient) return cachedClient;

  if (!RESEND_API_KEY) {
    throw new Error(
      "Email is not configured. Set RESEND_API_KEY in the environment."
    );
  }

  cachedClient = new Resend(RESEND_API_KEY);
  return cachedClient;
}

export async function sendEmail(to: string, subject: string, html: string) {
  const result = await getClient().emails.send({
    from: FROM_EMAIL,
    to,
    subject,
    html,
    replyTo: REPLY_TO_EMAIL,
  });

  if (result.error) {
    console.error("Resend error:", result.error);
    throw new Error(`Email send failed: ${result.error.message}`);
  }

  if (process.env.NODE_ENV !== "production") {
    console.log("Email sent successfully:", result.data?.id);
  }
  return { data: { id: result.data?.id ?? "" }, error: null };
}

// ---------------------------------------------------------------------------
// Shared HTML wrapper with school branding
// ---------------------------------------------------------------------------

function emailWrapper(body: string): string {
  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
</head>
<body style="margin:0;padding:0;background-color:#f8f7f4;font-family:Arial,Helvetica,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background-color:#f8f7f4;padding:32px 16px;">
    <tr>
      <td align="center">
        <table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;">
          <!-- Header -->
          <tr>
            <td style="background-color:#1a2332;padding:32px 40px;border-radius:12px 12px 0 0;text-align:center;">
              <h1 style="margin:0;font-size:24px;color:#ffffff;font-weight:700;">${SCHOOL.name}</h1>
              <p style="margin:8px 0 0;font-size:13px;color:#d4a843;letter-spacing:1px;">${SCHOOL.tagline}</p>
            </td>
          </tr>
          <!-- Body -->
          <tr>
            <td style="background-color:#ffffff;padding:40px;border-left:1px solid #e5e5e5;border-right:1px solid #e5e5e5;">
              ${body}
            </td>
          </tr>
          <!-- Footer -->
          <tr>
            <td style="background-color:#f1f1f1;padding:24px 40px;border-radius:0 0 12px 12px;border:1px solid #e5e5e5;border-top:none;">
              <p style="margin:0;font-size:12px;color:#888;text-align:center;">
                ${SCHOOL.address.full}<br>
                ${SCHOOL.email[0]} &middot; ${SCHOOL.phone[0]}
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

// ---------------------------------------------------------------------------
// Email Templates
// ---------------------------------------------------------------------------

// Set-password emails: a new login, or an admin reset. Neither carries a
// password — only a one-time link to the reset-password page, minted by
// lib/auth-links.ts. Send them through sendSetPasswordEmail() there rather
// than calling these builders directly.

interface SetPasswordEmailParams {
  fullName: string;
  email: string;
  role: string;
  /** One-time /auth/confirm link. Never logged, never shown to an admin. */
  setPasswordUrl: string;
  loginUrl: string;
  forgotPasswordUrl: string;
  expiresInMinutes: number;
}

function renderSetPasswordEmail(
  { fullName, email, setPasswordUrl, loginUrl, forgotPasswordUrl, expiresInMinutes }: SetPasswordEmailParams,
  { heading, intro, extraNote }: { heading: string; intro: string; extraNote?: string }
): string {
  const safeName = escapeHtml(fullName.trim() || "there");
  const safeEmail = escapeHtml(email);
  const safeLink = escapeHtml(setPasswordUrl);
  const safeLogin = escapeHtml(loginUrl);
  const safeForgot = escapeHtml(forgotPasswordUrl);
  return emailWrapper(`
    <h2 style="margin:0 0 12px;font-size:22px;color:#1a2332;font-weight:700;">${heading}</h2>
    <p style="margin:0 0 20px;font-size:15px;color:#444;line-height:1.6;">
      Hello <strong>${safeName}</strong>,
    </p>
    <p style="margin:0 0 24px;font-size:15px;color:#444;line-height:1.6;">
      ${intro}
    </p>

    <!-- Login email -->
    <table width="100%" cellpadding="0" cellspacing="0" style="background-color:#faf8f3;border:1px solid #e8e4d9;border-radius:8px;margin-bottom:24px;">
      <tr>
        <td style="padding:20px 24px;">
          <p style="margin:0 0 6px;font-size:12px;color:#888;text-transform:uppercase;letter-spacing:0.5px;">Your login email</p>
          <p style="margin:0;font-size:15px;color:#1a2332;font-weight:600;word-break:break-all;">${safeEmail}</p>
        </td>
      </tr>
    </table>

    <!-- CTA -->
    <table cellpadding="0" cellspacing="0" style="margin:0 auto 20px;">
      <tr>
        <td style="background-color:#1a2332;border-radius:8px;">
          <a href="${safeLink}" style="display:inline-block;padding:14px 36px;color:#ffffff;font-size:15px;font-weight:600;text-decoration:none;">
            Set your password
          </a>
        </td>
      </tr>
    </table>

    <p style="margin:0 0 28px;font-size:13px;color:#888;text-align:center;">
      Button not working? Copy and paste this link into your browser:<br>
      <a href="${safeLink}" style="color:#d4a843;word-break:break-all;">${safeLink}</a>
    </p>

    <!-- Expiry notice -->
    <table width="100%" cellpadding="0" cellspacing="0" style="background-color:#fff8e6;border-left:4px solid #d4a843;border-radius:6px;margin-bottom:28px;">
      <tr>
        <td style="padding:14px 18px;">
          <p style="margin:0;font-size:14px;color:#8a6d1a;line-height:1.6;">
            <strong>This link works once and expires in about ${expiresInMinutes} minutes.</strong>
            If it has expired, use <a href="${safeForgot}" style="color:#8a6d1a;">Forgot password</a>
            on the login page, enter <strong>${safeEmail}</strong>, and we'll email you a fresh link.
          </p>
        </td>
      </tr>
    </table>

    <!-- Steps -->
    <h3 style="margin:0 0 12px;font-size:16px;color:#1a2332;font-weight:700;">How to get started</h3>
    <ol style="margin:0 0 24px;padding-left:20px;font-size:14px;color:#444;line-height:1.8;">
      <li>Click <strong>Set your password</strong> above.</li>
      <li>Choose a password of at least ${MIN_PASSWORD_LENGTH} characters that only you know, and confirm it.</li>
      <li>Sign in at <a href="${safeLogin}" style="color:#d4a843;word-break:break-all;">${safeLogin}</a> with your email and that password.</li>
    </ol>
    ${extraNote ? `<p style="margin:0 0 24px;font-size:14px;color:#444;line-height:1.6;">${extraNote}</p>` : ""}

    <hr style="border:none;border-top:1px solid #eee;margin:24px 0;">

    <p style="margin:0;font-size:13px;color:#888;line-height:1.6;">
      If you weren't expecting this email or believe it was sent to you by mistake, please contact us at
      <a href="mailto:${SCHOOL.email[0]}" style="color:#d4a843;">${SCHOOL.email[0]}</a>.
      The school will never ask you to tell anyone your password.
    </p>
  `);
}

/** A login has just been created for this person. */
export function buildWelcomeEmail(params: SetPasswordEmailParams): string {
  const roleLabel = escapeHtml(params.role.charAt(0).toUpperCase() + params.role.slice(1));
  return renderSetPasswordEmail(params, {
    heading: `Welcome to the ${SCHOOL.shortName} Portal`,
    intro: `An account has been created for you on the <strong>${SCHOOL.name}</strong> portal as a
      <strong>${roleLabel}</strong>. To start using it, set your own password with the button below.`,
  });
}

/** An administrator has replaced this person's password from Users. */
export function buildAdminPasswordResetEmail(params: SetPasswordEmailParams): string {
  return renderSetPasswordEmail(params, {
    heading: `Your ${SCHOOL.shortName} portal password has been reset`,
    intro: `A school administrator has reset the password for your <strong>${SCHOOL.name}</strong> portal
      account, so your previous password no longer works. Set a new one with the button below.`,
    extraNote: `If the school gave you a temporary password in person, you can sign in with that instead &mdash;
      you'll be asked to choose your own password straight away.`,
  });
}

// ---------------------------------------------------------------------------
// Password Reset Email (sent from /api/portal/forgot-password)
// ---------------------------------------------------------------------------

interface PasswordResetEmailParams {
  fullName?: string;
  email: string;
  resetLink: string;
  expiresInMinutes?: number;
}

export function buildPasswordResetEmail({
  fullName,
  email,
  resetLink,
  expiresInMinutes = 60,
}: PasswordResetEmailParams): string {
  const greetingName = escapeHtml(fullName && fullName.trim().length > 0 ? fullName : "there");
  const safeEmail = escapeHtml(email);
  const safeLink = escapeHtml(resetLink);
  return emailWrapper(`
    <h2 style="margin:0 0 12px;font-size:22px;color:#1a2332;font-weight:700;">Reset your ${SCHOOL.shortName} portal password</h2>
    <p style="margin:0 0 20px;font-size:15px;color:#444;line-height:1.6;">
      Hello <strong>${greetingName}</strong>,
    </p>
    <p style="margin:0 0 24px;font-size:15px;color:#444;line-height:1.6;">
      We received a request to reset the password for the ${SCHOOL.name} portal account associated with
      <strong>${safeEmail}</strong>. Click the button below to choose a new password.
    </p>

    <!-- CTA -->
    <table cellpadding="0" cellspacing="0" style="margin:0 auto 20px;">
      <tr>
        <td style="background-color:#1a2332;border-radius:8px;">
          <a href="${safeLink}" style="display:inline-block;padding:14px 36px;color:#ffffff;font-size:15px;font-weight:600;text-decoration:none;">
            Reset Password
          </a>
        </td>
      </tr>
    </table>

    <p style="margin:0 0 28px;font-size:13px;color:#888;text-align:center;">
      Button not working? Copy and paste this link into your browser:<br>
      <a href="${safeLink}" style="color:#d4a843;word-break:break-all;">${safeLink}</a>
    </p>

    <!-- Steps -->
    <h3 style="margin:0 0 12px;font-size:16px;color:#1a2332;font-weight:700;">What to do next</h3>
    <ol style="margin:0 0 24px;padding-left:20px;font-size:14px;color:#444;line-height:1.8;">
      <li>Click the <strong>Reset Password</strong> button above.</li>
      <li>You'll be taken to a secure page on the ${SCHOOL.shortName} portal.</li>
      <li>Enter a new password and confirm it.</li>
      <li>Sign in with your email and your new password.</li>
    </ol>

    <!-- Expiry notice -->
    <table width="100%" cellpadding="0" cellspacing="0" style="background-color:#fff8e6;border-left:4px solid #d4a843;border-radius:6px;margin-bottom:28px;">
      <tr>
        <td style="padding:14px 18px;">
          <p style="margin:0;font-size:14px;color:#8a6d1a;line-height:1.6;">
            <strong>Heads up:</strong> This link will expire in about <strong>${expiresInMinutes} minutes</strong>
            and can only be used once. If it expires, just request a new link from the sign-in page.
          </p>
        </td>
      </tr>
    </table>

    <hr style="border:none;border-top:1px solid #eee;margin:24px 0;">

    <p style="margin:0;font-size:13px;color:#888;line-height:1.6;">
      <strong>Didn't request this?</strong> You can safely ignore this email — your password won't change
      unless you click the button above. If you're worried about the security of your account, please contact
      us at <a href="mailto:${SCHOOL.email[0]}" style="color:#d4a843;">${SCHOOL.email[0]}</a>.
    </p>
  `);
}

interface RegistrationReceivedParams {
  fullName: string;
  role: string;
}

export function buildRegistrationReceivedEmail({ fullName, role }: RegistrationReceivedParams): string {
  return emailWrapper(`
    <h2 style="margin:0 0 16px;font-size:20px;color:#1a2332;">Registration Received</h2>
    <p style="margin:0 0 24px;font-size:15px;color:#444;line-height:1.6;">
      Hello <strong>${escapeHtml(fullName)}</strong>,<br>
      Thank you for registering as a <strong>${escapeHtml(role)}</strong> on the ${SCHOOL.name} portal.
    </p>
    <div style="background-color:#f0f9ff;border:1px solid #bae6fd;border-radius:8px;padding:20px 24px;margin-bottom:24px;">
      <p style="margin:0;font-size:14px;color:#0369a1;line-height:1.6;">
        Your registration is now <strong>pending review</strong> by the school administration.
        You will receive another email once your account has been approved.
      </p>
    </div>
    <p style="margin:0;font-size:14px;color:#666;line-height:1.6;">
      If you have any questions, please contact us at
      <a href="mailto:${SCHOOL.email[0]}" style="color:#d4a843;">${SCHOOL.email[0]}</a>
      or call <strong>${SCHOOL.phone[0]}</strong>.
    </p>
  `);
}

interface RegistrationRejectedParams {
  fullName: string;
  reason?: string;
}

export function buildRegistrationRejectedEmail({ fullName, reason }: RegistrationRejectedParams): string {
  const reasonBlock = reason
    ? `<div style="background-color:#fef2f2;border:1px solid #fecaca;border-radius:8px;padding:16px 20px;margin-bottom:24px;">
        <p style="margin:0 0 4px;font-size:13px;color:#888;">Reason</p>
        <p style="margin:0;font-size:14px;color:#991b1b;line-height:1.5;">${escapeHtml(reason)}</p>
      </div>`
    : "";

  return emailWrapper(`
    <h2 style="margin:0 0 16px;font-size:20px;color:#1a2332;">Registration Update</h2>
    <p style="margin:0 0 24px;font-size:15px;color:#444;line-height:1.6;">
      Hello <strong>${escapeHtml(fullName)}</strong>,<br>
      We regret to inform you that your registration request for the ${SCHOOL.name} portal was not approved at this time.
    </p>
    ${reasonBlock}
    <p style="margin:0;font-size:14px;color:#666;line-height:1.6;">
      If you believe this was a mistake or have questions, please contact us at
      <a href="mailto:${SCHOOL.email[0]}" style="color:#d4a843;">${SCHOOL.email[0]}</a>
      or call <strong>${SCHOOL.phone[0]}</strong>.
    </p>
  `);
}

// ---------------------------------------------------------------------------
// Contact Form Notification (sent to admin)
// ---------------------------------------------------------------------------

interface ContactNotificationParams {
  fullName: string;
  email: string;
  phone: string;
  subject: string;
  message: string;
}

export function buildContactNotificationEmail({
  fullName,
  email,
  phone,
  subject,
  message,
}: ContactNotificationParams): string {
  // Escape every user-supplied field before placing it in the HTML body.
  const safeName = escapeHtml(fullName);
  const safeEmail = escapeHtml(email);
  const safeEmailHref = encodeURIComponent(email);
  const safePhone = escapeHtml(phone);
  const safeSubject = escapeHtml(subject);
  const safeMessage = escapeHtml(message);
  return emailWrapper(`
    <h2 style="margin:0 0 16px;font-size:20px;color:#1a2332;">New Contact Form Submission</h2>
    <table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:24px;">
      <tr>
        <td style="padding:8px 0;font-size:13px;color:#888;width:80px;vertical-align:top;">Name</td>
        <td style="padding:8px 0;font-size:15px;color:#1a2332;font-weight:600;">${safeName}</td>
      </tr>
      <tr>
        <td style="padding:8px 0;font-size:13px;color:#888;vertical-align:top;">Email</td>
        <td style="padding:8px 0;font-size:15px;color:#1a2332;">
          <a href="mailto:${safeEmailHref}" style="color:#d4a843;">${safeEmail}</a>
        </td>
      </tr>
      <tr>
        <td style="padding:8px 0;font-size:13px;color:#888;vertical-align:top;">Phone</td>
        <td style="padding:8px 0;font-size:15px;color:#1a2332;">${safePhone}</td>
      </tr>
      <tr>
        <td style="padding:8px 0;font-size:13px;color:#888;vertical-align:top;">Subject</td>
        <td style="padding:8px 0;font-size:15px;color:#1a2332;font-weight:600;">${safeSubject}</td>
      </tr>
    </table>
    <div style="background-color:#faf8f3;border:1px solid #e8e4d9;border-radius:8px;padding:20px 24px;margin-bottom:24px;">
      <p style="margin:0 0 8px;font-size:13px;color:#888;">Message</p>
      <p style="margin:0;font-size:14px;color:#1a2332;line-height:1.6;white-space:pre-wrap;">${safeMessage}</p>
    </div>
    <p style="margin:0;font-size:13px;color:#888;">
      This submission has been saved to the admin dashboard. You can view and manage all messages from the Contact section.
    </p>
  `);
}
