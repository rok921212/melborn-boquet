import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage } from "@/components/LegalPage";

export const metadata: Metadata = {
  title: "Terms & conditions",
  description: "Terms for ordering flowers from Bloom Melbourne.",
  alternates: { canonical: "/terms" },
};

export default function TermsPage() {
  return (
    <LegalPage title="Terms & conditions" updated="27 November 2026">
      <p>
        These terms apply when you order from Bloom Melbourne (ABN to be inserted). By placing an order you agree to them.
        Nothing in these terms excludes, restricts or modifies any right or remedy you have under the{" "}
        <strong>Australian Consumer Law</strong> that cannot lawfully be excluded.
      </p>

      <h2>Orders and prices</h2>
      <ul>
        <li>All prices are in Australian dollars and include GST. A tax invoice is emailed with your order confirmation.</li>
        <li>
          Your order is confirmed once payment is received. We may cancel and fully refund an order if a product is
          unavailable, a price was clearly displayed in error, or we can&apos;t deliver to the address given.
        </li>
        <li>Coupon codes have their own conditions (expiry, minimum spend) shown when you apply them.</li>
      </ul>

      <h2>Flowers are natural products</h2>
      <ul>
        <li>
          Photos and 3D previews (including designs made in our bouquet builder) are representative. Each bouquet is
          hand-made, so colours, sizes and stem shapes vary naturally.
        </li>
        <li>
          <strong>Flowers may be substituted with similar ones of equal or greater value</strong> when a particular stem is
          out of season or out of stock. See <Link href="/refunds">refunds &amp; substitutions</Link>.
        </li>
        <li>Flowers are perishable. Follow the care instructions provided to get the most from your bouquet.</li>
      </ul>

      <h2>Delivery</h2>
      <ul>
        <li>
          We deliver to the postcodes listed on our <Link href="/delivery">delivery page</Link>, in the date and time slot you
          choose. Slots are a target window; traffic and weather can occasionally cause delays.
        </li>
        <li>Same-day orders must be placed before the cut-off time shown at checkout (usually 1pm Melbourne time).</li>
        <li>You are responsible for giving a correct address and a contactable phone number for the recipient.</li>
      </ul>

      <h2>Cancellations and refunds</h2>
      <p>
        See our <Link href="/refunds">refunds &amp; substitutions policy</Link>.
      </p>

      <h2>Accounts</h2>
      <p>
        Keep your password confidential. You can shop as a guest without an account. We may suspend accounts used for fraud
        or abuse.
      </p>

      <h2>Card messages and designs</h2>
      <p>
        We may decline to write card messages that are offensive or unlawful. Shared design links can be viewed by anyone who
        has the link.
      </p>

      <h2>Liability</h2>
      <p>
        To the extent permitted by law (and subject to your rights under the Australian Consumer Law), we are not liable for
        indirect or consequential loss. Where our liability for a failure to comply with a consumer guarantee can be limited,
        it is limited to supplying the goods or services again or paying the cost of doing so.
      </p>

      <h2>Governing law</h2>
      <p>These terms are governed by the laws of Victoria, Australia.</p>
    </LegalPage>
  );
}
