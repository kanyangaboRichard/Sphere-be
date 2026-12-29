import nodemailer from "nodemailer";

export async function sendInvitationEmail(
  email: string,
  invitationUrl: string
): Promise<void> {
  const {
    SMTP_HOST,
    SMTP_PORT,
    SMTP_SECURE,
    SMTP_USER,
    SMTP_PASSWORD,
    EMAIL_FROM,
  } = process.env;

  if (
    !SMTP_HOST ||
    !SMTP_USER ||
    !SMTP_PASSWORD ||
    !EMAIL_FROM
  ) {
    throw new Error("Email configuration is missing");
  }

  const transporter = nodemailer.createTransport({
    host: SMTP_HOST,
    port: Number(SMTP_PORT || 587),
    secure: SMTP_SECURE === "true",
    requireTLS: true,
    auth: {
      user: SMTP_USER,
      pass: SMTP_PASSWORD,
    },
  });

  const result = await transporter.sendMail({
    from: EMAIL_FROM,
    to: email,
    subject: "You’re invited to Sphere Tech",
    text: [
      "Welcome to Sphere Tech!",
      "",
      "An administrator has created an account for you.",
      "Choose your password using the link below:",
      "",
      invitationUrl,
      "",
      "This invitation expires in 24 hours and can only be used once.",
      "",
      "After setting your password, you can sign in to the platform.",
      "",
      "If you were not expecting this invitation, ignore this email.",
      "",
      "Sphere Tech",
    ].join("\n"),
  });

  if (!result.accepted?.length) {
    throw new Error("The email server did not accept the invitation email");
  }
}