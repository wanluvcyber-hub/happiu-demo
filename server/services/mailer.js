// Outgoing email. Uses SMTP via nodemailer when SMTP_URL is set and the
// package is installed; otherwise logs to the console outside production.
// Production without SMTP fails closed (registration returns 503).
// DEMO_OTP=true bypasses the mail server completely (for demos where SMTP cannot be set up):
// no email is sent, the random code is returned to the browser and shown under the OTP field.
// Opt-in only. Anyone can then "verify" any address, so never use it for real users.
const demoOtpOn = () => process.env.DEMO_OTP === "true";
let demoWarned = false;
let transport = null;
let lastMessage = null; // test hook: last message "sent" without SMTP

function getTransport() {
  if (demoOtpOn()) return false;
  if (transport !== null) return transport;
  transport = false;
  if (process.env.SMTP_URL) {
    try {
      // eslint-disable-next-line global-require
      const nodemailer = require("nodemailer");
      transport = nodemailer.createTransport(process.env.SMTP_URL);
    } catch {
      console.warn("[mailer] SMTP_URL is set but nodemailer is not installed (npm i nodemailer)");
    }
  }
  return transport;
}

function canSend() {
  return demoOtpOn() || Boolean(getTransport()) || process.env.NODE_ENV !== "production";
}

async function sendMail({ to, subject, text }) {
  const t = getTransport();
  if (t) {
    await t.sendMail({ from: process.env.MAIL_FROM || "HappiU <no-reply@happiu.local>", to, subject, text });
    return;
  }
  if (process.env.NODE_ENV === "production" && !demoOtpOn()) throw new Error("MAIL_NOT_CONFIGURED");
  if (demoOtpOn() && !demoWarned) {
    demoWarned = true;
    console.warn("[mailer] DEMO_OTP=true: emails are NOT sent; verification codes are shown in the page. Demo use only.");
  }
  lastMessage = { to, subject, text };
  if (process.env.NODE_ENV !== "test") console.log(`[mailer:dev] to=${to} | ${subject}\n${text}`);
}

// Demo mode: no SMTP configured and not production. The last "sent" message is
// handed back to the browser so the demo inbox can show the code. Never true in production.
function isMock() {
  return demoOtpOn() || (process.env.NODE_ENV !== "production" && !getTransport());
}

module.exports = { sendMail, canSend, isMock, _lastMessage: () => lastMessage };
