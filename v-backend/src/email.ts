import nodemailer from "nodemailer";

let _transporter: nodemailer.Transporter | null = null;

function getTransporter(): nodemailer.Transporter {
  if (!_transporter) {
    const user = process.env.SMTP_USER;
    const pass = process.env.SMTP_PASS;

    if (!user || !pass) {
      throw new Error(
        "Missing SMTP_USER or SMTP_PASS environment variables. " +
          "Add them to your .env file to enable email features."
      );
    }

    _transporter = nodemailer.createTransport({
      service: "gmail",
      auth: { user, pass },
    });
  }
  return _transporter;
}

function getAppUrl(): string {
  const url = process.env.APP_URL;
  if (!url) {
    throw new Error(
      "Missing required environment variable: APP_URL. " +
        "Add it to your .env file (e.g. APP_URL=http://localhost:5173)."
    );
  }
  return url.replace(/\/$/, "");
}

export async function sendVerificationEmail(
  email: string,
  token: string
): Promise<void> {
  const appUrl = getAppUrl();
  const link = `${appUrl}/verify-email?token=${token}`;

  await getTransporter().sendMail({
    from: `VaultBox <${process.env.SMTP_USER}>`,
    to: email,
    subject: "Verify your VaultBox email",
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 480px; margin: 0 auto; padding: 24px;">
        <h2 style="color: #6C3AED;">VaultBox</h2>
        <p>Hi,</p>
        <p>Thanks for signing up for VaultBox. Please verify your email address by clicking the button below:</p>
        <p style="text-align: center; margin: 24px 0;">
          <a href="${link}" style="background: linear-gradient(135deg, #6C3AED, #2563EB); color: #fff; text-decoration: none; padding: 12px 28px; border-radius: 8px; font-weight: 600; display: inline-block;">
            Verify Email
          </a>
        </p>
        <p style="font-size: 13px; color: #888;">Or copy this link: <a href="${link}">${link}</a></p>
        <p style="font-size: 13px; color: #888;">This link expires in 24 hours.</p>
        <p style="font-size: 13px; color: #888;">If you didn't create a VaultBox account, you can safely ignore this email.</p>
      </div>
    `,
  });
}

export async function sendPasswordResetEmail(
  email: string,
  token: string
): Promise<void> {
  const appUrl = getAppUrl();
  const link = `${appUrl}/reset-password?token=${token}`;

  await getTransporter().sendMail({
    from: `VaultBox <${process.env.SMTP_USER}>`,
    to: email,
    subject: "Reset your VaultBox password",
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 480px; margin: 0 auto; padding: 24px;">
        <h2 style="color: #6C3AED;">VaultBox</h2>
        <p>Hi,</p>
        <p>We received a request to reset your VaultBox password. Click the button below to choose a new password:</p>
        <p style="text-align: center; margin: 24px 0;">
          <a href="${link}" style="background: linear-gradient(135deg, #6C3AED, #2563EB); color: #fff; text-decoration: none; padding: 12px 28px; border-radius: 8px; font-weight: 600; display: inline-block;">
            Reset Password
          </a>
        </p>
        <p style="font-size: 13px; color: #888;">Or copy this link: <a href="${link}">${link}</a></p>
        <p style="font-size: 13px; color: #888;"><strong>This link expires in 1 hour.</strong></p>
        <p style="font-size: 13px; color: #888;">If you didn't request a password reset, you can safely ignore this email.</p>
      </div>
    `,
  });
}
