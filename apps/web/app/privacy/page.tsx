import type { Metadata } from "next";
import { LegalPage } from "@/components/LegalPage";

export const metadata: Metadata = {
  title: "Privacy policy",
  description: "How Bloom Melbourne collects, uses and protects your personal information under the Privacy Act 1988 (Cth).",
  alternates: { canonical: "/privacy" },
};

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy policy" updated="27 November 2026">
      <p>
        Bloom Melbourne (&ldquo;we&rdquo;, &ldquo;us&rdquo;) respects your privacy. This policy explains how we handle personal
        information in line with the <strong>Privacy Act 1988 (Cth)</strong> and the Australian Privacy Principles (APPs).
      </p>

      <h2>What we collect</h2>
      <ul>
        <li>Your name, email address and phone number when you place an order or create an account.</li>
        <li>
          The recipient&apos;s name, phone number and delivery address, plus any delivery instructions and gift card message
          you give us.
        </li>
        <li>Saved bouquet designs and addresses, if you have an account.</li>
        <li>
          Payment details are collected and processed directly by our payment provider, <strong>Stripe</strong>. We never see
          or store your full card number.
        </li>
        <li>
          Basic technical information (pages visited, browser type) through privacy-friendly analytics that do not use
          cookies to track you across sites.
        </li>
      </ul>

      <h2>Why we collect it</h2>
      <ul>
        <li>To make, deliver and support your order, and send order confirmations and updates.</li>
        <li>To run your account (order history, saved designs and addresses).</li>
        <li>To prevent fraud and meet our legal obligations (for example, tax records).</li>
        <li>We only send marketing emails if you opt in, and every email has an unsubscribe link.</li>
      </ul>

      <h2>Recipients&apos; information</h2>
      <p>
        When you send flowers to someone, you confirm you&apos;re allowed to give us their details for delivery. We use them
        only to deliver the order and never for marketing.
      </p>

      <h2>Who we share it with</h2>
      <p>
        We share only what&apos;s needed with service providers who help us run the shop: Stripe (payments), our email
        provider (order emails), our hosting and storage providers, and our delivery drivers. Some providers may store data
        outside Australia (for example, in the United States); we take reasonable steps to ensure they protect it in line
        with the APPs. We don&apos;t sell personal information.
      </p>

      <h2>Precise location (drop-off pin)</h2>
      <p>
        At checkout, and when you save an address to your account, you can place a pin on a map to show exactly where the
        driver should leave the flowers (a side gate, an apartment lobby). The pin&apos;s coordinates identify a specific
        place linked to the recipient, so we treat them as <strong>personal information</strong> under the Australian
        Privacy Principles.
      </p>
      <ul>
        <li>
          <strong>Why we collect it:</strong> to deliver to the right spot and to work out which delivery zone (and fee)
          applies. Placing a pin is optional — the typed address alone is always enough. We never use your device&apos;s GPS
          location; the pin starts at the address you type.
        </li>
        <li>
          <strong>Who sees it:</strong> our staff and delivery drivers (through the admin system), and anyone with the
          order&apos;s private tracking link. It is never shown publicly or used for marketing.
        </li>
        <li>
          <strong>How long we keep it:</strong> order coordinates are removed 90 days after delivery (the typed address stays
          with the order record). A pin saved with an address in your account stays until you change or delete that address.
        </li>
        <li>
          <strong>Map and address providers:</strong> when you type an address we send the text you&apos;ve typed (not your
          name or contact details) to our address lookup provider (such as Google Places) through our own server to suggest
          and locate addresses. Map images are loaded from our map tile provider (such as MapTiler or Stadia Maps, and
          OpenStreetMap), which receives your IP address and the map area being viewed, as with any website. These providers
          may be located outside Australia.
        </li>
      </ul>

      <h2>Cookies</h2>
      <p>
        We use a single essential cookie to keep you signed in. Your cart is stored in your own browser (local storage). We
        don&apos;t use advertising cookies.
      </p>

      <h2>Security &amp; retention</h2>
      <p>
        Passwords are stored hashed, sessions use secure http-only cookies, and order links use long random tokens. We keep
        order records for as long as required by Australian tax law (generally 5 years) and delete other data when it&apos;s
        no longer needed.
      </p>

      <h2>Access, correction and complaints</h2>
      <p>
        You can view and update most of your information in your account, or ask us for access, correction or deletion by
        emailing hello@example.com.au (replace with the real address). If you&apos;re unhappy with how we handled a privacy
        matter, contact us first; if we can&apos;t resolve it you can complain to the Office of the Australian Information
        Commissioner (OAIC) at oaic.gov.au.
      </p>
    </LegalPage>
  );
}
