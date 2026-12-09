import nodemailer from 'nodemailer';
import { config } from '@/app/config';

let transporter: nodemailer.Transporter | null = null;

function getTransporter(): nodemailer.Transporter | null {
  if (!config.smtp.host || !config.smtp.user || !config.smtp.pass) {
    return null;
  }
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: config.smtp.host,
      port: config.smtp.port,
      secure: config.smtp.secure,
      auth: {
        user: config.smtp.user,
        pass: config.smtp.pass,
      },
    });
  }
  return transporter;
}

export interface SendEmailPayload {
  to: string;
  subject: string;
  html: string;
  text?: string;
}

export async function sendEmail(payload: SendEmailPayload): Promise<void> {
  const mailer = getTransporter();
  if (!mailer) {
    if (!config.isProd) {
      console.log(
        `[email:dev-fallback] To=${payload.to} | Subject="${payload.subject}" | Text=${payload.text ?? ''}`
      );
    }
    return;
  }

  await mailer.sendMail({
    from: config.smtp.from,
    to: payload.to,
    subject: payload.subject,
    html: payload.html,
    text: payload.text,
  });
}
