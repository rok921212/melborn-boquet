import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage } from "@/components/LegalPage";

export const metadata: Metadata = {
  title: "Refunds & substitutions",
  description: "Our refund, replacement and flower substitution policy, consistent with the Australian Consumer Law.",
  alternates: { canonical: "/refunds" },
};

export default function RefundsPage() {
  return (
    <LegalPage title="Refunds & substitutions" updated="27 November 2026">
      <p>
        We want every bouquet to arrive fresh and beautiful. Flowers are perishable, so this policy explains what happens if
        something goes wrong. Nothing in this policy limits your rights under the <strong>Australian Consumer Law</strong>{" "}
        (ACL).
      </p>

      <h2>Your rights under the Australian Consumer Law</h2>
      <p>
        Our goods come with guarantees that cannot be excluded under the Australian Consumer Law. You are entitled to a
        replacement or refund for a major failure and compensation for any other reasonably foreseeable loss or damage. You
        are also entitled to have the goods repaired or replaced if the goods fail to be of acceptable quality and the failure
        does not amount to a major failure.
      </p>
      <p>
        For flowers, this means a bouquet must be of acceptable quality, match its description, and be reasonably fit for
        purpose when delivered. If it isn&apos;t, we will make it right with a replacement, a redelivery, or a refund.
      </p>

      <h2>If something is wrong with your order</h2>
      <ul>
        <li>
          Contact us within <strong>48 hours of delivery</strong> where possible, with your order number and a photo. Because
          flowers are perishable, prompt notice helps us assess the issue — but a late report does not remove your ACL
          rights.
        </li>
        <li>We may offer a replacement bouquet, a redelivery, or a full or partial refund depending on the problem.</li>
        <li>Refunds are paid to the original payment method. Card refunds usually appear within 5–10 business days.</li>
      </ul>

      <h2>Change of mind</h2>
      <p>
        Because flowers are perishable and arranged to order, we don&apos;t usually offer refunds for change of mind once a
        bouquet has been prepared. You can cancel or change an order for a full refund until <strong>5pm the day before
        delivery</strong> (or before we start preparing a same-day order). This does not affect your ACL rights.
      </p>

      <h2>Substitutions</h2>
      <p>
        <strong>Flowers may be substituted with similar ones of equal or greater value.</strong> Seasonal availability,
        weather and market supply mean a specific stem or colour is sometimes unavailable. When that happens our florists
        will substitute flowers of similar style, colour and equal or greater value, and keep the overall look of the
        arrangement — including for custom designs made in our bouquet builder. Containers, wraps and ribbons may also vary.
        If a substitution would significantly change your order, we will try to contact you first.
      </p>

      <h2>Delivery problems</h2>
      <ul>
        <li>
          If no one is home, we&apos;ll leave the bouquet in a safe, shaded place (unless you told us not to) or with a
          neighbour, and let you know.
        </li>
        <li>
          If delivery fails because the address or phone number given was incorrect, a redelivery fee may apply. If we made
          a mistake, redelivery is free.
        </li>
        <li>
          See <Link href="/delivery">delivery information</Link> for zones, time slots and cut-off times.
        </li>
      </ul>

      <h2>Contact</h2>
      <p>Email us at hello@example.com.au (replace with the real address) with your order number.</p>
    </LegalPage>
  );
}
