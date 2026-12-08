import { adminDossierPath, adminPartnersPath } from "./admin-navigation";
import { clientDossierPath, clientSummaryPdfPath } from "./client-case-navigation";
import { createHash } from "node:crypto";
import { paymentsPaused } from "./commercial-mode";
import {
  choiceLabel,
  photoLabel,
  problemLabel,
  statusLabel,
} from "./display-labels";
type EmailAnswer = {
  question_label: string;
  answer: string;
};
type EmailPhoto = {
  photo_type: string;
  public_url: string | null;
};
export type PartnerLeadRecipient = {
  id: string;
  companyName: string;
  contactName?: string | null;
  email: string;
};
export type DiagnosticEmailPayload = {
  guest?: boolean;
  dossierReference?: string;
  diagnosticId: string;
  customer: {
    name: string;
    phone: string;
    email: string;
    address: string;
    spaBrand: string;
    spaModel?: string | null;
    spaYear: string;
  };
  problemType: string;
  choice: string;
  paymentPlan?: string | null;
  amountPaid?: number | null;
  status?: string | null;
  appUrl?: string;
  answers: EmailAnswer[];
  photos: EmailPhoto[];
};
export type PartnerLeadNotificationPayload = {
  notificationKey?: string;
  diagnosticId: string;
  partners: PartnerLeadRecipient[];
  problemType: string;
  postalCode: string;
  city: string;
  department: string;
  spaBrand?: string | null;
  spaModel?: string | null;
  answers: EmailAnswer[];
};
type TransactionalEmail = {
  idempotencyKey?: string;
  to: string;
  subject: string;
  html: string;
  replyTo?: string;
  privateRecipient?: boolean;
  attachment?: { bytes: Buffer; filename: string };
};
export async function sendVideoNotification(input: { email: string; requesterEmail: string; audience: string; details: string; availability: string; status: string; startsAt: string | null; admin: boolean; key: string }) {
  const origin = process.env.NEXT_PUBLIC_APP_URL || "https://support.sani-spa.fr";
  const url = origin + (input.admin ? "/admin/visio" : input.audience === "partner" ? "/partenaire/visio" : "/visio");
  const title = input.admin ? "Nouvelle demande de visio" : input.status === "scheduled" ? "Votre visio SANISPA est confirmée" : input.status === "canceled" ? "Votre demande de visio a été annulée" : "Votre visio SANISPA est terminée";
  const date = input.startsAt ? new Date(input.startsAt).toLocaleString("fr-FR", { timeZone: "Europe/Paris", dateStyle: "long", timeStyle: "short" }) + " (heure de Paris)" : "Créneau à confirmer";
  return sendTransactionalEmail({ to: input.email, subject: `SANISPA — ${title}`, idempotencyKey: input.key,
    html: `<div style="font-family:Arial,sans-serif;max-width:600px;color:#193b5b;line-height:1.7"><img src="${escapeHtml(origin)}/sanispa-logo.png" width="120" alt="SANISPA"/><h1>${escapeHtml(title)}</h1><p>${input.admin ? `Demande ${input.audience === "partner" ? "partenaire" : "particulier"} de ${escapeHtml(input.requesterEmail)}.` : "Retrouvez votre rendez-vous et son lien dans votre espace SANISPA."}</p><p>${escapeHtml(input.admin ? input.details : date)}</p>${input.admin ? `<p>Disponibilités : ${escapeHtml(input.availability)}</p>` : ""}<p>Durée : 30 minutes. Service actuellement gratuit, aucun règlement.</p><p><a href="${escapeHtml(url)}" style="background:#0a6ed0;color:white;border-radius:24px;padding:14px 22px;display:inline-block">Ouvrir ma demande de visio</a></p></div>` });
}
export async function sendClientAccessLink(email: string, url: string, recovery: boolean, key: string, signup = false) {
  const origin = new URL(url).origin;
  const title = recovery ? "Réinitialiser mon mot de passe" : signup ? "Confirmer mon compte SANISPA" : "Confirmer mon accès SANISPA";
  return sendTransactionalEmail({
    to: email,
    subject: recovery ? "SANISPA Support — Réinitialisation de votre mot de passe" : signup ? "SANISPA Support — Confirmation de création de compte" : "SANISPA Support — Votre lien de connexion",
    idempotencyKey: key,
    replyTo: process.env.EMAIL_REPLY_TO || process.env.ADMIN_NOTIFICATION_EMAIL,
    html: `<div style="font-family:Arial,sans-serif;max-width:600px;color:#0a2342;line-height:1.6"><img src="${escapeHtml(origin)}/sanispa-logo.png" width="120" alt="SANISPA"/><h1>${title}</h1><p>${recovery ? "Vous avez demandé un lien pour choisir un nouveau mot de passe." : "Un seul clic confirme votre adresse et vous ramène directement à votre parcours SANISPA."}</p><p><a href="${escapeHtml(url)}" style="display:inline-block;background:#0a2342;color:white;padding:14px 20px;border-radius:8px;text-decoration:none">${title}</a></p><p>Ce lien est personnel, temporaire et à usage unique. Si vous n’êtes pas à l’origine de cette demande, ignorez cet e-mail.</p><p>SANISPA Support · <a href="https://www.sani-spa.fr">www.sani-spa.fr</a></p></div>`,
  });
}

export async function sendTourSlotNotification(input: {
  email: string; replyTo?: string; partnerName: string; startsAt: string; endsAt: string; diagnosticId?: string; key: string;
}) {
  const origin = process.env.NEXT_PUBLIC_APP_URL || "https://support.sani-spa.fr";
  const start = new Date(input.startsAt);
  const end = new Date(input.endsAt);
  const dayLabel = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", dateStyle: "full" });
  const timeLabel = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", timeStyle: "short" });
  const day = dayLabel.format(start);
  const lastDay = dayLabel.format(end);
  const slot = day === lastDay ? `Le ${day} de ${timeLabel.format(start)} à ${timeLabel.format(end)}`
    : `Du ${day} à ${timeLabel.format(start)} au ${lastDay} à ${timeLabel.format(end)}`;
  const url = input.diagnosticId ? origin + clientDossierPath(input.diagnosticId) + "#rendez-vous" : null;
  const replyTo = input.replyTo || process.env.EMAIL_REPLY_TO || process.env.ADMIN_NOTIFICATION_EMAIL;
  return sendTransactionalEmail({
    to: input.email, subject: "SANISPA — Nouvel horaire de votre rendez-vous", idempotencyKey: input.key, replyTo, privateRecipient: true,
    html: `<div style="font-family:Arial,sans-serif;max-width:600px;color:#193b5b;line-height:1.6">
      <img src="${escapeHtml(origin)}/sanispa-logo.png" width="120" alt="SANISPA"/>
      <h1>Votre rendez-vous a été déplacé</h1>
      <p>${escapeHtml(input.partnerName)} a mis à jour l’horaire de votre intervention.</p>
      <p><strong>${escapeHtml(slot)}</strong> (heure de Paris)</p>
      ${url ? `<p><a href="${escapeHtml(url)}">Voir mon rendez-vous</a></p>` : ""}
      ${replyTo ? "<p>Si ce créneau vous pose problème, répondez à cet e-mail.</p>" : ""}
    </div>`,
  });
}
export async function sendDiagnosticNotification(
  payload: DiagnosticEmailPayload,
) {
  const apiKey = process.env.RESEND_API_KEY;
  const to = process.env.ADMIN_NOTIFICATION_EMAIL;
  const from = process.env.EMAIL_FROM || "SANISPA <onboarding@resend.dev>";
  if (!apiKey || !to) {
    return { skipped: true };
  }
  const response = await fetch("https://api.resend.com/emails", {
    signal: AbortSignal.timeout(10000),
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "Idempotency-Key": `admin:${payload.diagnosticId}`,
    },
    body: JSON.stringify({
      from,
      to,
      reply_to: payload.customer.email,
      subject: `Nouvelle demande SANISPA Support - ${problemLabel(payload.problemType)}`,
      html: buildDiagnosticEmail(payload),
    }),
  });
  if (!response.ok) {
    const details = await response.text();
    throw new Error(`Email notification failed: ${details}`);
  }
  return { skipped: false };
}
export async function sendCustomerConfirmation(
  payload: DiagnosticEmailPayload,
) {
  console.log("[SANISPA email client] tentative d'envoi email client", {
    diagnosticId: payload.diagnosticId,
    to: payload.customer.email,
  });
  try {
    const result = await sendTransactionalEmail({
      to: payload.customer.email,
      subject: "SANISPA Support - Confirmation de votre demande d'assistance",
      html: buildCustomerConfirmationEmail(payload),
      replyTo:
        process.env.EMAIL_REPLY_TO || process.env.ADMIN_NOTIFICATION_EMAIL,
    });
    if (result.skipped) {
      console.log(
        "[SANISPA email client] email client ignoré : configuration incomplète",
        { diagnosticId: payload.diagnosticId },
      );
    } else {
      console.log("[SANISPA email client] email client envoyé", {
        diagnosticId: payload.diagnosticId,
      });
    }
    return result;
  } catch (error) {
    console.error("[SANISPA email client] erreur email client", {
      diagnosticId: payload.diagnosticId,
      error: error instanceof Error ? error.message : error,
    });
    throw error;
  }
}
export async function sendPartnerRegistrationNotification(companyName: string, key: string) {
  const url = new URL(adminPartnersPath, process.env.NEXT_PUBLIC_APP_URL || "https://support.sani-spa.fr");
  return sendTransactionalEmail({
    to: process.env.ADMIN_NOTIFICATION_EMAIL || "",
    privateRecipient: true,
    idempotencyKey: key,
    subject: "SANISPA Support — Nouvelle inscription partenaire",
    html: `<div style="font-family:Arial,Helvetica,sans-serif;color:#0a2342;line-height:1.5">
      <h1>Nouvelle inscription partenaire</h1>
      <p><strong>${escapeHtml(companyName)}</strong> a soumis sa demande d’inscription. Retrouvez ses coordonnées et son SIRET dans l’administration.</p>
      <p><a href="${escapeHtml(url.href)}">Ouvrir les inscriptions à vérifier</a></p>
    </div>`,
  });
}
export async function sendPartnerApprovalNotification(email: string, companyName: string, key: string) {
  const url = new URL("/partenaire/connexion", process.env.NEXT_PUBLIC_APP_URL || "https://support.sani-spa.fr");
  return sendTransactionalEmail({
    to: email,
    privateRecipient: true,
    idempotencyKey: key,
    replyTo: process.env.EMAIL_REPLY_TO || process.env.ADMIN_NOTIFICATION_EMAIL,
    subject: "SANISPA Support — Votre inscription partenaire est validée",
    html: `<div style="font-family:Arial,Helvetica,sans-serif;max-width:600px;color:#0a2342;line-height:1.6">
      <img src="${escapeHtml(url.origin)}/sanispa-logo.png" width="120" alt="SANISPA"/>
      <h1>Votre inscription partenaire est validée</h1>
      <p>SANISPA a validé l’inscription de <strong>${escapeHtml(companyName)}</strong>. Votre espace professionnel est accessible avec votre compte SANISPA.</p>
      <p><a href="${escapeHtml(url.href)}" style="display:inline-block;background:#0a2342;color:white;padding:14px 20px;border-radius:8px;text-decoration:none">Ouvrir mon espace partenaire</a></p>
      <p>L’équipe SANISPA Support</p>
    </div>`,
  });
}
export async function sendPartnerLeadNotification(
  payload: PartnerLeadNotificationPayload,
) {
  if (!payload.partners.length) {
    console.log(
      "[SANISPA email partenaires] aucun partenaire actif à notifier",
      {
        diagnosticId: payload.diagnosticId,
        department: payload.department,
      },
    );
    return { attempted: 0, sent: 0, failed: 0 };
  }
  console.log("[SANISPA email partenaires] partenaires trouvés", {
    diagnosticId: payload.diagnosticId,
    department: payload.department,
    count: payload.partners.length,
    partnerIds: payload.partners.map((partner) => partner.id),
  });
  let sent = 0;
  let failed = 0;
  for (const partner of payload.partners) {
    console.log("[SANISPA email partenaires] tentative d'envoi", {
      diagnosticId: payload.diagnosticId,
      partnerId: partner.id,
      to: partner.email,
    });
    try {
      const result = await sendTransactionalEmail({
        to: partner.email,
        subject: `SANISPA Support - Nouveau dossier technique - ${problemLabel(payload.problemType)} (${payload.department})`,
        replyTo:
          process.env.EMAIL_REPLY_TO || process.env.ADMIN_NOTIFICATION_EMAIL,
        html: buildPartnerLeadEmail(payload, partner),
        idempotencyKey: payload.notificationKey,
      });
      if (result.skipped) {
        failed += 1;
        console.log("[SANISPA email partenaires] envoi ignoré", {
          diagnosticId: payload.diagnosticId,
          partnerId: partner.id,
          to: partner.email,
        });
      } else {
        sent += 1;
        console.log("[SANISPA email partenaires] succès Resend", {
          diagnosticId: payload.diagnosticId,
          partnerId: partner.id,
          to: partner.email,
          status: result.status,
          response: result.response,
        });
      }
    } catch (error) {
      failed += 1;
      console.error("[SANISPA email partenaires] erreur Resend", {
        diagnosticId: payload.diagnosticId,
        partnerId: partner.id,
        to: partner.email,
        error: error instanceof Error ? error.message : error,
      });
    }
  }
  return { attempted: payload.partners.length, sent, failed };
}
export async function sendWaterAssistanceResumeLink({
  to,
  name,
  resumeUrl,
  expiresAt,
}: {
  to: string;
  name: string;
  resumeUrl: string;
  expiresAt: string;
}) {
  if (!to) {
    return { skipped: true };
  }
  return sendTransactionalEmail({
    to,
    subject:
      "SANISPA Support - Votre accès à l'assistance pour le traitement de l'eau",
    replyTo: process.env.EMAIL_REPLY_TO || process.env.ADMIN_NOTIFICATION_EMAIL,
    html: `
      <div style="font-family:Arial,Helvetica,sans-serif;color:#0a2342;line-height:1.6;max-width:680px;">
        <h1>Votre assistance pour le traitement de l'eau est disponible</h1>
        <p>Bonjour ${escapeHtml(name)},</p>
        <p>Vous recevez ce message à la suite de la confirmation de votre paiement pour l'assistance au traitement de l'eau SANISPA Support.</p>
        <p>Connectez-vous à votre espace client, puis ouvrez votre dossier pour reprendre l'assistance sans effectuer un nouveau paiement pendant sa période de validité.</p>
        <p>
          <a href="${escapeHtml(resumeUrl)}" style="display:inline-block;background:#0a2342;color:#fff;padding:12px 18px;border-radius:6px;text-decoration:none;font-weight:bold;">
            Accéder à mon espace client
          </a>
        </p>
        <p>Votre accès à l'assistance est valable jusqu'au ${escapeHtml(new Date(expiresAt).toLocaleDateString("fr-FR"))}.</p>
        <p>Merci pour votre confiance,<br /><strong>L'équipe SANISPA Support</strong></p>
      </div>
    `,
  });
}
async function sendTransactionalEmail({
  to,
  subject,
  html,
  replyTo,
  idempotencyKey,
  privateRecipient,
  attachment,
}: TransactionalEmail) {
  const provider = (process.env.EMAIL_PROVIDER || "resend").toLowerCase();
  const apiKey =
    provider === "resend"
      ? process.env.RESEND_API_KEY
      : process.env.EMAIL_API_KEY;
  const from = process.env.EMAIL_FROM || "SANISPA <onboarding@resend.dev>";
  console.log("[SANISPA email] préparation envoi", {
    provider,
    to: privateRecipient ? undefined : to,
    from,
    subject,
    hasResendKey: Boolean(process.env.RESEND_API_KEY),
    hasEmailApiKey: Boolean(process.env.EMAIL_API_KEY),
  });
  if (!apiKey || !to) {
    console.log("[SANISPA email] envoi ignoré", {
      provider,
      to: privateRecipient ? undefined : to,
      reason: !apiKey ? "clé API manquante" : "destinataire manquant",
    });
    return { skipped: true };
  }
  if (provider === "sendgrid") {
    const response = await fetch("https://api.sendgrid.com/v3/mail/send", {
      signal: AbortSignal.timeout(10000),
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        personalizations: [{ to: [parseEmailAddress(to)] }],
        from: parseEmailAddress(from),
        reply_to: replyTo ? parseEmailAddress(replyTo) : undefined,
        subject,
        content: [{ type: "text/html", value: html }],
        attachments: attachment ? [{ filename: attachment.filename, content: attachment.bytes.toString("base64"),
          type: "application/pdf", disposition: "attachment" }] : undefined,
      }),
    });
    if (!response.ok) {
      const details = await response.text();
      throw new Error(`SendGrid email failed: ${details}`);
    }
    return { skipped: false };
  }
  if (provider === "mailgun") {
    const domain = process.env.MAILGUN_DOMAIN;
    if (!domain) throw new Error("MAILGUN_DOMAIN manquant.");
    const form = new FormData();
    form.append("from", from);
    form.append("to", to);
    form.append("subject", subject);
    form.append("html", html);
    if (replyTo) form.append("h:Reply-To", replyTo);
    if (attachment) form.append("attachment", new Blob([new Uint8Array(attachment.bytes)], { type: "application/pdf" }), attachment.filename);
    const response = await fetch(
      `https://api.mailgun.net/v3/${domain}/messages`,
      {
        signal: AbortSignal.timeout(10000),
        method: "POST",
        headers: {
          Authorization: `Basic ${Buffer.from(`api:${apiKey}`).toString("base64")}`,
        },
        body: form,
      },
    );
    if (!response.ok) {
      const details = await response.text();
      throw new Error(`Mailgun email failed: ${details}`);
    }
    return { skipped: false };
  }
  if (provider === "smtp") {
    throw new Error(
      "SMTP nécessite un adaptateur serveur dédié. Utilisez Resend, SendGrid ou Mailgun pour l'instant.",
    );
  }
  const response = await fetch("https://api.resend.com/emails", {
    signal: AbortSignal.timeout(10000),
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "Idempotency-Key":
        idempotencyKey ||
        createHash("sha256").update(`${to}|${subject}|${html}`).digest("hex"),
    },
    body: JSON.stringify({
      from,
      to,
      reply_to: replyTo,
      subject,
      html,
      attachments: attachment ? [{ filename: attachment.filename, content: attachment.bytes.toString("base64") }] : undefined,
    }),
  });
  const resendResponse = await response.text();
  console.log("[SANISPA email] réponse Resend", {
    to: privateRecipient ? undefined : to,
    status: response.status,
    ok: response.ok,
    response: privateRecipient ? undefined : resendResponse,
  });
  if (!response.ok) {
    throw new Error(`Resend email failed: ${resendResponse}`);
  }
  return {
    skipped: false,
    provider: "resend",
    status: response.status,
    response: resendResponse,
  };
}
function buildDiagnosticEmail(payload: DiagnosticEmailPayload) {
  const dossierUrl = (process.env.NEXT_PUBLIC_APP_URL || "https://support.sani-spa.fr") + adminDossierPath(payload.diagnosticId);
  const answers = payload.answers
    .map(
      (answer) => `
        <tr>
          <td style="padding:8px;border-bottom:1px solid #d8e1ea;font-weight:700;">${escapeHtml(answer.question_label)}</td>
          <td style="padding:8px;border-bottom:1px solid #d8e1ea;">${escapeHtml(answer.answer)}</td>
        </tr>
      `,
    )
    .join("");
  const photos = payload.photos
    .map((photo) =>
      photo.public_url
        ? `<li><a href="${escapeHtml(photo.public_url)}">${escapeHtml(photoLabel(photo.photo_type))}</a></li>`
        : `<li>${escapeHtml(photoLabel(photo.photo_type))}</li>`,
    )
    .join("");
  return `
    <div style="font-family:Arial,Helvetica,sans-serif;color:#0a2342;line-height:1.5;">
      <h1>Nouvelle demande de pré-diagnostic SANISPA Support</h1>
      <p><strong>Dossier :</strong> ${escapeHtml(payload.dossierReference || "Référence en cours")}</p>
      <p>Vous recevez cette notification car une nouvelle demande client a été enregistrée dans SANISPA Support.</p>
      <h2>Client</h2>
      <p>
        <strong>Nom :</strong> ${escapeHtml(payload.customer.name)}<br />
        <strong>Téléphone :</strong> ${escapeHtml(payload.customer.phone)}<br />
        <strong>E-mail :</strong> ${escapeHtml(payload.customer.email)}<br />
        <strong>Adresse / secteur :</strong> ${escapeHtml(payload.customer.address)}
      </p>
      <h2>Spa</h2>
      <p>
        <strong>Marque :</strong> ${escapeHtml(payload.customer.spaBrand)}<br />
        <strong>Modèle :</strong> ${escapeHtml(payload.customer.spaModel || "Non renseigné")}<br />
        <strong>Année :</strong> ${escapeHtml(payload.customer.spaYear)}
      </p>
      <h2>Orientation</h2>
      <p>
        <strong>Type de panne :</strong> ${escapeHtml(problemLabel(payload.problemType))}<br />
        <strong>Choix client :</strong> ${escapeHtml(choiceLabel(payload.choice))}<br />
        <strong>Formule :</strong> ${escapeHtml(formatPlan(payload.paymentPlan))}
      </p>
      <h2>Réponses</h2>
      <table style="border-collapse:collapse;width:100%;max-width:760px;">${answers}</table>
      <h2>Photos</h2>
      <ul>${photos}</ul>
      <p style="margin-top:24px;"><a href="${escapeHtml(dossierUrl)}">Ouvrir cette demande dans l’administration</a></p>
    </div>
  `;
}
function buildCustomerConfirmationEmail(payload: DiagnosticEmailPayload) {
  if (payload.guest) return `<div style="font-family:Arial,Helvetica,sans-serif;color:#0a2342;line-height:1.6;max-width:720px">
    <h1>Votre demande est bien enregistrée</h1>
    <p>Bonjour ${escapeHtml(payload.customer.name)},</p>
    <p>Dossier n°<strong>${escapeHtml(payload.dossierReference || "Référence en cours")}</strong></p>
    <p>${escapeHtml(problemLabel(payload.problemType))} · ${escapeHtml(choiceLabel(payload.choice))}</p>
    <p>${payload.choice === "callback" ? "SANISPA a reçu votre demande de rappel et pourra vous contacter au numéro indiqué." : "SANISPA va examiner votre demande pour préparer votre mise en relation avec un technicien."}</p>
    <p>Vous n’avez rien à valider dans cet e-mail. Aucun compte ni abonnement n’a été créé. Conservez votre numéro de dossier pour tout échange avec SANISPA.</p>
    <p>SANISPA Support</p></div>`;
  const baseUrl = new URL(process.env.NEXT_PUBLIC_APP_URL || payload.appUrl || "https://support.sani-spa.fr").origin;
  const firstName = payload.customer.name.split(" ")[0] || "Client SANISPA";
  const espaceClientUrl = `${baseUrl}/espace-client`;
  const dossierUrl = baseUrl + clientDossierPath(payload.diagnosticId);
  const summaryPdfUrl = baseUrl + clientSummaryPdfPath(payload.diagnosticId);
  const isWaterAnalysis =
    payload.choice === "remote" && payload.paymentPlan === "water";
  const amountLine = customerAmountLine(payload);
  return `
    <div style="font-family:Arial,Helvetica,sans-serif;color:#0a2342;line-height:1.6;max-width:720px;">
      <h1 style="margin-bottom:16px;">Votre demande est bien enregistrée</h1>
      <p>Bonjour ${escapeHtml(firstName)},</p>
      <p>Vous recevez ce message car votre demande d'assistance a été enregistrée dans SANISPA Support.</p>
      <p>
        <strong>Numéro de dossier :</strong><br />
        ${escapeHtml(payload.dossierReference || "Référence en cours")}
      </p>
      <p>
        <strong>Type de demande :</strong> ${escapeHtml(problemLabel(payload.problemType))}<br />
        <strong>Formule choisie :</strong> ${escapeHtml(formatPlan(payload.paymentPlan))}<br />
        <strong>État :</strong> ${escapeHtml(statusLabel(payload.status || "Demande enregistrée"))}
        ${amountLine ? `<br />${amountLine}` : ""}
      </p>
      <p>Connectez-vous à votre espace client pour consulter votre dossier, suivre son avancement et télécharger son résumé PDF.</p>
      ${
        isWaterAnalysis
          ? paymentsPaused() ? `<p>L’assistance pour le traitement de l’eau est actuellement gratuite. Retrouvez votre assistant dans votre espace, sans abonnement ni règlement.</p>` : `<p>L'accès à l'assistance pour le traitement de l'eau s'active après confirmation du paiement. Vous pouvez consulter son état depuis votre dossier.</p>`
          : ""
      }
      <p>
        <a href="${escapeHtml(espaceClientUrl)}" style="display:inline-block;background:#0a2342;color:#fff;padding:12px 16px;border-radius:6px;text-decoration:none;font-weight:bold;margin-right:8px;">
          Accéder à mon espace client
        </a>
        <a href="${escapeHtml(dossierUrl)}" style="display:inline-block;background:#eef4f8;color:#0a2342;padding:12px 16px;border-radius:6px;text-decoration:none;font-weight:bold;margin-right:8px;">
          Consulter mon dossier
        </a>
        <a href="${escapeHtml(summaryPdfUrl)}" style="display:inline-block;background:#eef4f8;color:#0a2342;padding:12px 16px;border-radius:6px;text-decoration:none;font-weight:bold;">
          Accéder au résumé PDF
        </a>
      </p>
      <p style="margin-top:24px;">
        SANISPA Support<br />
        Réparation et assistance spa
      </p>
    </div>
  `;
}
export function buildPartnerLeadEmail(
  payload: PartnerLeadNotificationPayload,
  partner: PartnerLeadRecipient,
) {
  if (!process.env.NEXT_PUBLIC_APP_URL)
    throw new Error("Partner notification domain missing");
  const origin = new URL(process.env.NEXT_PUBLIC_APP_URL).origin;
  if (!/^[a-f0-9-]{36}$/i.test(payload.diagnosticId))
    throw new Error("Invalid partner notification destination");
  const leadUrl = `${origin}/partenaire/leads/${payload.diagnosticId}`;
  const partnerUrl = `${origin}/partenaire`;
  const answers = payload.answers.length
    ? payload.answers
        .map(
          (answer) => `
            <tr>
              <td style="padding:8px;border-bottom:1px solid #d8e1ea;font-weight:700;">${escapeHtml(answer.question_label)}</td>
              <td style="padding:8px;border-bottom:1px solid #d8e1ea;">${escapeHtml(answer.answer)}</td>
            </tr>
          `,
        )
        .join("")
    : `<tr><td style="padding:8px;border-bottom:1px solid #d8e1ea;">Aucun descriptif complémentaire renseigné.</td></tr>`;
  return `
    <div style="font-family:Arial,Helvetica,sans-serif;color:#0a2342;line-height:1.6;max-width:720px;">
      <h1>Nouveau dossier technique SANISPA Support</h1>
      <p>Bonjour ${escapeHtml(partner.contactName || partner.companyName)},</p>
      <p>Vous recevez cette notification car un nouveau dossier technique correspond à votre secteur dans SANISPA Support.</p>
      <p>
        <strong>Type de panne :</strong> ${escapeHtml(problemLabel(payload.problemType))}<br />
        <strong>Code postal :</strong> ${escapeHtml(payload.postalCode)}<br />
        <strong>Ville :</strong> ${escapeHtml(payload.city)}<br />
        <strong>Département :</strong> ${escapeHtml(payload.department)}<br />
        <strong>Marque :</strong> ${escapeHtml(payload.spaBrand || "Non renseignée")}<br />
        <strong>Modèle :</strong> ${escapeHtml(payload.spaModel || "Non renseigné")}
      </p>
      <h2>Descriptif déclaré</h2>
      <table style="border-collapse:collapse;width:100%;max-width:720px;">${answers}</table>
      <p style="margin-top:24px;padding:14px;background:#eef4f8;border-radius:6px;">
        Consultez la disponibilité de la demande et ses conditions de prise en charge. Une connexion à votre compte partenaire peut être nécessaire. Si la demande n’est plus disponible, votre espace vous l’indiquera.
      </p>
      <p><a href="${escapeHtml(leadUrl)}" style="display:inline-block;background:#0a2342;color:#ffffff;padding:14px 22px;text-decoration:none;border-radius:6px;font-weight:700;">Consulter la demande</a></p>
      <p>Si le bouton ne fonctionne pas, ouvrez votre espace partenaire :<br /><a href="${escapeHtml(partnerUrl)}">${escapeHtml(partnerUrl)}</a></p>
      <p>SANISPA Support</p>
    </div>
  `;
}
function formatPlan(plan?: string | null) {
  if (plan === "photo") return "Assistance téléphonique";
  if (plan === "guided") return "Assistance guidée par photos";
  if (plan === "premium") return "Assistance en visioconférence";
  if (plan === "water")
    return "Diagnostic du traitement de l'eau par intelligence artificielle";
  return "Non applicable";
}
function customerAmountLine(payload: DiagnosticEmailPayload) {
  const paymentConfirmed = [
    "paid",
    "Paiement confirmé",
    "Paiement validé",
  ].includes(payload.status || "");
  if (
    !paymentConfirmed ||
    typeof payload.amountPaid !== "number" ||
    !Number.isFinite(payload.amountPaid) ||
    payload.amountPaid < 0
  )
    return "";
  const amount = payload.amountPaid.toLocaleString("fr-FR", {
    style: "currency",
    currency: "EUR",
  });
  return `<strong>Montant payé :</strong> ${escapeHtml(amount)}`;
}
function parseEmailAddress(value: string) {
  const match = value.match(/^\s*(.*?)\s*<([^>]+)>\s*$/);
  if (match) {
    return { name: match[1], email: match[2] };
  }
  return { email: value };
}
function escapeHtml(value: string | number | null | undefined) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

export async function sendPartnerAcceptance(payload: {
  dossierReference?: string;
  diagnosticId: string;
  partnerName: string;
  notificationKey: string;
}, declined = false) {
  const url = (process.env.NEXT_PUBLIC_APP_URL || "https://support.sani-spa.fr") + adminDossierPath(payload.diagnosticId, "followup");
  const partner = escapeHtml(payload.partnerName);
  const reference = escapeHtml(payload.dossierReference || "Référence en cours");
  return sendTransactionalEmail({
    to: process.env.ADMIN_NOTIFICATION_EMAIL || "",
    subject: declined ? "SANISPA — Partenaire indisponible pour une demande" : "SANISPA — Un partenaire a accepté un dossier",
    idempotencyKey: payload.notificationKey,
    html: declined
      ? `<h2>Partenaire indisponible</h2><p>${partner} ne peut pas prendre en charge la demande ${reference}. Vous pouvez étudier une nouvelle attribution.</p><p><a href="${escapeHtml(url)}">Ouvrir l’administration</a></p>`
      : `<h2>Dossier accepté</h2><p>${partner} a accepté le dossier ${reference}. Les coordonnées sont disponibles dans son espace partenaire.</p><p><a href="${escapeHtml(url)}">Ouvrir l’administration</a></p>`,
  });
}

export async function sendClientReportNotification(payload: { diagnosticId: string; email: string; notificationKey: string }, reminder = false) {
  const url = `${process.env.NEXT_PUBLIC_APP_URL}/espace-client/interventions/${encodeURIComponent(payload.diagnosticId)}`;
  return sendTransactionalEmail({
    to: payload.email,
    subject: reminder ? "SANISPA — Votre avis sur l’intervention est attendu" : "SANISPA — Votre compte rendu d’intervention est disponible",
    idempotencyKey: payload.notificationKey,
    html: `<h2>Votre intervention</h2><p>Consultez le compte rendu de votre partenaire, confirmez la suite de votre dossier et donnez votre avis sur sa réactivité, son professionnalisme et son tarif.</p><p>Si une facture manque, votre partenaire doit encore compléter le dossier.</p><p><a href="${escapeHtml(url)}">Retrouver mon dossier et donner mon avis</a></p>`,
  });
}

export async function sendPremiumCareReminder(payload: { email: string; title: string; notificationKey: string }) {
  const url = `${process.env.NEXT_PUBLIC_APP_URL}/premium/carnet`;
  return sendTransactionalEmail({ to: payload.email, subject: "SANISPA — Votre rappel d’entretien du spa", idempotencyKey: payload.notificationKey,
    html: `<h2>Un entretien à prévoir</h2><p>${escapeHtml(payload.title)}</p><p>Ce rappel suit la date que vous avez choisie. Consultez la notice du spa et les indications de vos produits avant toute opération.</p><p><a href="${escapeHtml(url)}">Ouvrir mon carnet et mettre à jour le rappel</a></p>` });
}

export async function sendFieldReportPdfEmail({ email, company, pdf, filename, key }: {
  email: string; company: string; pdf: Buffer; filename: string; key: string;
}) {
  return sendTransactionalEmail({
    to: email,
    subject: "SANISPA Support — Votre compte rendu d’intervention signé",
    html: `<p>Bonjour,</p><p>Vous trouverez en pièce jointe le compte rendu signé de l’intervention réalisée par ${escapeHtml(company)}.</p><p>Bonne journée,<br>SANISPA Support</p>`,
    privateRecipient: true,
    idempotencyKey: key,
    attachment: { bytes: pdf, filename },
  });
}

export async function sendPartnerTeamInvitation(input: { email: string; name: string; company: string; url: string; key: string }) {
  return sendTransactionalEmail({to:input.email,subject:`SANISPA — Invitation technicien · ${input.company}`,idempotencyKey:input.key,
    html:`<div style="font-family:Arial,sans-serif;line-height:1.7;max-width:640px"><h1>Votre accès technicien</h1><p>Bonjour ${escapeHtml(input.name)},</p><p>${escapeHtml(input.company)} vous invite dans son équipe SANISPA Support.</p><p>Vous retrouverez votre planning et les fiches clients et documents des interventions qui vous sont affectées. Le responsable conserve la gestion de l’entreprise.</p><p>Depuis votre planning, installez l’application sur votre téléphone et activez les notifications pour être prévenu des affectations.</p><p><a href="${escapeHtml(input.url)}">Accepter l’invitation et ouvrir mon planning</a></p><p>Ce lien est personnel. Si vous n’attendiez pas cette invitation, vous pouvez l’ignorer. Aucun abonnement ni règlement n’est créé.</p></div>`});
}

export async function sendAppointmentConfirmation(input: {email:string;name:string;company:string;phone?:string|null;startsAt:string;endsAt:string;key:string}) {
  const date=new Date(input.startsAt).toLocaleDateString("fr-FR",{timeZone:"Europe/Paris",weekday:"long",day:"numeric",month:"long",year:"numeric"});
  const time=(value:string)=>new Date(value).toLocaleTimeString("fr-FR",{timeZone:"Europe/Paris",hour:"2-digit",minute:"2-digit"});
  return sendTransactionalEmail({to:input.email,subject:`${input.company} — Confirmation de votre rendez-vous`,idempotencyKey:input.key,privateRecipient:true,
    html:`<div style="font-family:Arial,sans-serif;line-height:1.7;max-width:640px"><h1>Confirmation de votre rendez-vous</h1><p>Bonjour ${escapeHtml(input.name)},</p><p>Votre intervention avec <strong>${escapeHtml(input.company)}</strong> est prévue le <strong>${escapeHtml(date)}</strong>, de <strong>${escapeHtml(time(input.startsAt))}</strong> à <strong>${escapeHtml(time(input.endsAt))}</strong> (heure de Paris).</p><p>Merci de prévoir l’accès au spa et aux équipements concernés.</p>${input.phone?`<p>Pour toute question, contactez l’entreprise au ${escapeHtml(input.phone)}.</p>`:""}<p>Vous n’avez rien à valider dans cet e-mail.</p></div>`});
}
