import nodemailer from "nodemailer";

const smtpUrl = process.env.DATAMOON_SMTP_URL;
const from = process.env.DATAMOON_MAIL_FROM;
export const mailEnabled = Boolean(smtpUrl && from);

let transport;
export function sendMail({ to, subject, text, attachments }) {
  if (!mailEnabled) throw new Error("SMTP is not configured.");
  if (!transport) {
    const smtp = new URL(smtpUrl);
    if (!["smtp:", "smtps:"].includes(smtp.protocol)) throw new Error("Configure an smtp:// or smtps:// URL.");
    for (const [key, value] of [["connectionTimeout", "10000"], ["greetingTimeout", "10000"], ["socketTimeout", "15000"]]) {
      if (!smtp.searchParams.has(key)) smtp.searchParams.set(key, value);
    }
    transport = nodemailer.createTransport(smtp.href);
  }
  return transport.sendMail({ from, to: { address: to, name: "" }, subject, text, attachments,
    disableFileAccess: true, disableUrlAccess: true });
}
