import { formatAud, ORDER_STATUS_LABELS, type OrderStatus } from "@bloom/shared";
import { env } from "../lib/env.js";
import { formatYmd } from "../lib/time.js";
import type { EmailMessage } from "../lib/email.js";

/** Plain HTML templates with inline styles (email clients ignore stylesheets). */

export const esc = (s: string | null | undefined) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export interface BusinessInfo {
  businessName: string;
  abn: string | null;
  address: string | null;
  phone: string | null;
}

export interface EmailOrder {
  orderNumber: number;
  accessToken: string;
  status: OrderStatus;
  buyerName: string;
  buyerEmail: string;
  recipientName: string;
  addressLine1: string;
  addressLine2: string | null;
  suburb: string;
  postcode: string;
  deliveryDate: string; // YYYY-MM-DD
  slotLabel: string;
  cardMessage: string | null;
  deliveryNotes: string | null;
  subtotalCents: number;
  deliveryFeeCents: number;
  discountCents: number;
  totalCents: number;
  gstCents: number;
  couponCode: string | null;
  paidAt: Date | null;
  items: { name: string; quantity: number; unitPriceCents: number; thumbnailUrl?: string | null }[];
}

const trackUrl = (token: string) => `${env.WEB_ORIGIN}/order/${token}`;

function layout(biz: BusinessInfo, title: string, body: string): string {
  return `<!doctype html><html><body style="margin:0;background:#f5f5f4;font-family:Helvetica,Arial,sans-serif;color:#1c1917">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px">
<table role="presentation" width="100%" style="max-width:560px;background:#ffffff;border-radius:12px;padding:32px">
<tr><td>
<p style="margin:0 0 24px;font-size:20px;font-weight:600">${esc(biz.businessName)}</p>
<h1 style="margin:0 0 16px;font-size:22px">${esc(title)}</h1>
${body}
<hr style="border:none;border-top:1px solid #e7e5e4;margin:32px 0 16px">
<p style="margin:0;font-size:12px;color:#78716c">${esc(biz.businessName)}${biz.abn ? ` · ABN ${esc(biz.abn)}` : ""}${biz.address ? ` · ${esc(biz.address)}` : ""}</p>
</td></tr></table></td></tr></table></body></html>`;
}

const button = (href: string, label: string) =>
  `<p style="margin:24px 0"><a href="${esc(href)}" style="background:#1c1917;color:#ffffff;padding:12px 20px;border-radius:999px;text-decoration:none;display:inline-block">${esc(label)}</a></p>`;

function itemsTable(o: EmailOrder): string {
  const rows = o.items
    .map(
      (i) =>
        `<tr><td style="padding:6px 0">${i.quantity} × ${esc(i.name)}</td><td align="right">${formatAud(i.unitPriceCents * i.quantity)}</td></tr>`,
    )
    .join("");
  const line = (label: string, cents: number, bold = false) =>
    `<tr><td style="padding:4px 0;${bold ? "font-weight:600" : "color:#57534e"}">${label}</td><td align="right" style="${bold ? "font-weight:600" : ""}">${formatAud(cents)}</td></tr>`;
  return `<table role="presentation" width="100%" style="font-size:14px;border-collapse:collapse">
${rows}
<tr><td colspan="2"><hr style="border:none;border-top:1px solid #e7e5e4"></td></tr>
${line("Subtotal", o.subtotalCents)}
${line("Delivery", o.deliveryFeeCents)}
${o.discountCents ? line(`Discount${o.couponCode ? ` (${esc(o.couponCode)})` : ""}`, -o.discountCents) : ""}
${line("Total (AUD, incl. GST)", o.totalCents, true)}
${line("GST included", o.gstCents)}
</table>`;
}

function deliveryBlock(o: EmailOrder): string {
  return `<p style="font-size:14px;line-height:1.5;margin:16px 0">
<strong>Delivering to</strong><br>${esc(o.recipientName)}<br>${esc(o.addressLine1)}${o.addressLine2 ? `<br>${esc(o.addressLine2)}` : ""}<br>${esc(o.suburb)} VIC ${esc(o.postcode)}<br>
<strong>${esc(formatYmd(o.deliveryDate))}, ${esc(o.slotLabel)}</strong></p>
${o.cardMessage ? `<p style="font-size:14px;background:#fff1f2;padding:12px;border-radius:8px"><em>Card message:</em> ${esc(o.cardMessage)}</p>` : ""}`;
}

export function orderConfirmationEmail(o: EmailOrder, biz: BusinessInfo): EmailMessage {
  const subject = `Order #${o.orderNumber} confirmed — tax invoice`;
  const html = layout(
    biz,
    `Thanks, ${o.buyerName.split(" ")[0]}! Your order is confirmed.`,
    `<p style="font-size:14px;color:#57534e">Tax invoice · Order #${o.orderNumber} · ${o.paidAt ? o.paidAt.toISOString().slice(0, 10) : ""}${biz.abn ? ` · ABN ${esc(biz.abn)}` : ""}</p>
${itemsTable(o)}
${deliveryBlock(o)}
${button(trackUrl(o.accessToken), "Track your order")}
<p style="font-size:12px;color:#78716c">Flowers are seasonal: we may substitute stems with similar flowers of equal or greater value.</p>`,
  );
  const text = `${subject}\n\nOrder #${o.orderNumber}\n${o.items.map((i) => `${i.quantity} x ${i.name} ${formatAud(i.unitPriceCents * i.quantity)}`).join("\n")}\nDelivery ${formatAud(o.deliveryFeeCents)}\n${o.discountCents ? `Discount -${formatAud(o.discountCents)}\n` : ""}Total ${formatAud(o.totalCents)} (GST ${formatAud(o.gstCents)})\n\nDelivering ${formatYmd(o.deliveryDate)}, ${o.slotLabel} to ${o.recipientName}, ${o.suburb} ${o.postcode}\n\nTrack: ${trackUrl(o.accessToken)}\n\n${biz.businessName}${biz.abn ? ` ABN ${biz.abn}` : ""}`;
  return { to: o.buyerEmail, subject, html, text };
}

export function newOrderAlertEmail(o: EmailOrder, biz: BusinessInfo, to: string, adminUrl: string): EmailMessage {
  const subject = `New order #${o.orderNumber} — ${formatYmd(o.deliveryDate)} ${o.slotLabel}`;
  const thumbs = o.items
    .filter((i) => i.thumbnailUrl)
    .map((i) => `<img src="${esc(i.thumbnailUrl)}" alt="${esc(i.name)}" width="160" style="border-radius:8px;margin:4px">`)
    .join("");
  const html = layout(
    biz,
    `New order #${o.orderNumber}`,
    `${thumbs}${itemsTable(o)}${deliveryBlock(o)}${o.deliveryNotes ? `<p style="font-size:14px"><strong>Notes:</strong> ${esc(o.deliveryNotes)}</p>` : ""}${button(adminUrl, "Open in admin")}`,
  );
  const text = `${subject}\n${o.items.map((i) => `${i.quantity} x ${i.name}`).join("\n")}\nTotal ${formatAud(o.totalCents)}\n${adminUrl}`;
  return { to, subject, html, text };
}

export function statusEmail(o: EmailOrder, biz: BusinessInfo): EmailMessage | null {
  if (o.status === "OUT_FOR_DELIVERY") {
    const subject = `Your flowers are on the way (order #${o.orderNumber})`;
    const html = layout(biz, "Your flowers are on the way 🌸", `<p>Our driver is delivering to ${esc(o.recipientName)} in ${esc(o.suburb)} during ${esc(o.slotLabel)}.</p>${button(trackUrl(o.accessToken), "Track your order")}`);
    return { to: o.buyerEmail, subject, html, text: `${subject}\n${trackUrl(o.accessToken)}` };
  }
  if (o.status === "DELIVERED") {
    const subject = `Delivered! (order #${o.orderNumber})`;
    const html = layout(biz, "Your flowers have been delivered", `<p>We hope ${esc(o.recipientName)} loves them. If you have a minute, we'd love a review — just reply to this email and tell us how we did.</p>`);
    return { to: o.buyerEmail, subject, html, text: `${subject}\nWe'd love a review: reply to this email.` };
  }
  return null;
}

export function refundEmail(o: EmailOrder, biz: BusinessInfo, amountCents: number): EmailMessage {
  const subject = `Refund of ${formatAud(amountCents)} for order #${o.orderNumber}`;
  const html = layout(biz, "We've issued a refund", `<p>We've refunded <strong>${formatAud(amountCents)}</strong> to your original payment method. It usually appears within 5–10 business days.</p>`);
  return { to: o.buyerEmail, subject, html, text: `${subject}\nIt usually appears within 5-10 business days.` };
}

export function verifyEmail(to: string, link: string, biz: BusinessInfo): EmailMessage {
  const html = layout(biz, "Confirm your email", `<p>Confirm your email to finish setting up your account. Any past orders made with this email will appear in your account.</p>${button(link, "Confirm email")}<p style="font-size:12px;color:#78716c">This link expires in 24 hours.</p>`);
  return { to, subject: "Confirm your email", html, text: `Confirm your email: ${link}` };
}

export function resetPasswordEmail(to: string, link: string, biz: BusinessInfo): EmailMessage {
  const html = layout(biz, "Reset your password", `<p>Someone asked to reset the password for this account. If that wasn't you, ignore this email.</p>${button(link, "Choose a new password")}<p style="font-size:12px;color:#78716c">This link expires in 1 hour.</p>`);
  return { to, subject: "Reset your password", html, text: `Reset your password: ${link}` };
}

export function lowStockEmail(to: string, rows: { name: string; stock: number; lowStockAt: number }[], biz: BusinessInfo): EmailMessage {
  const list = rows.map((r) => `<li>${esc(r.name)}: <strong>${r.stock}</strong> left (alert at ${r.lowStockAt})</li>`).join("");
  const html = layout(biz, `Low stock: ${rows.length} item${rows.length === 1 ? "" : "s"}`, `<ul style="font-size:14px">${list}</ul>${button(`${env.WEB_ORIGIN}/admin/stock`, "Update stock")}`);
  return { to, subject: `Low stock summary (${rows.length})`, html, text: rows.map((r) => `${r.name}: ${r.stock}`).join("\n") };
}

export function disputeAlertEmail(to: string, orderNumber: number | null, amountCents: number, reason: string, biz: BusinessInfo): EmailMessage {
  const subject = `⚠️ Payment dispute${orderNumber ? ` on order #${orderNumber}` : ""}`;
  const html = layout(biz, subject, `<p>A customer has disputed a payment of ${formatAud(amountCents)} (reason: ${esc(reason)}). Respond in the Stripe Dashboard before the deadline.</p>`);
  return { to, subject, html, text: `${subject}\n${formatAud(amountCents)} reason: ${reason}` };
}

export const statusLabel = (s: OrderStatus) => ORDER_STATUS_LABELS[s];
