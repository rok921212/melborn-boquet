import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage } from "@/components/LegalPage";
import { PostcodeChecker } from "@/components/PostcodeChecker";
import { ZonesMapSection } from "@/components/map/ZonesMapSection";

export const metadata: Metadata = {
  title: "Delivery information",
  description: "Flower delivery across Melbourne: zones, fees, time slots and the 1pm same-day cut-off.",
  alternates: { canonical: "/delivery" },
};

export default function DeliveryPage() {
  return (
    <LegalPage title="Delivery information" updated="27 November 2026">
      <p>We hand-deliver across inner and middle Melbourne, seven days a week (some slots are weekdays only).</p>

      <PostcodeChecker mapToggle={false} />

      <h2>Where we deliver</h2>
      <p>
        Shaded areas are our delivery zones — hover over or tap a zone to see its fee. At checkout you can drop a pin on the exact
        spot (a side gate, an apartment lobby) and we&apos;ll price delivery by the zone the pin is in.
      </p>
      <ZonesMapSection />

      <h2>Zones &amp; fees</h2>
      <p>
        Delivery fees depend on the recipient&apos;s address (or drop-off pin) and are shown in your cart and at checkout before you
        pay. Our current zones include:
      </p>
      <ul>
        <li>
          <strong>CBD &amp; Inner City</strong> — e.g. Melbourne 3000, Southbank 3006, Fitzroy 3065, Richmond 3121
        </li>
        <li>
          <strong>Inner East</strong> — e.g. Kew 3101, Hawthorn 3122, Camberwell 3124, Malvern 3144
        </li>
        <li>
          <strong>Bayside &amp; South</strong> — e.g. St Kilda 3182, Elwood 3184, Brighton 3186, Albert Park 3206
        </li>
      </ul>
      <p>Zones and fees can change. The postcode checker above always has the latest information.</p>

      <h2>Time slots</h2>
      <ul>
        <li>9am – 12pm</li>
        <li>12pm – 3pm</li>
        <li>3pm – 6pm (weekdays)</li>
      </ul>
      <p>Slots have limited capacity, so popular days (Valentine&apos;s Day, Mother&apos;s Day) can book out early.</p>

      <h2>Same-day delivery</h2>
      <p>
        Order by <strong>1:00pm Melbourne time</strong> for same-day delivery, subject to slot availability. Orders after the
        cut-off can be booked for the next available day. Peak days may carry a small surcharge, shown at checkout.
      </p>

      <h2>Substitutions</h2>
      <p>
        <strong>Flowers may be substituted with similar ones of equal or greater value.</strong> See our{" "}
        <Link href="/refunds">refunds &amp; substitutions policy</Link>.
      </p>

      <h2>If nobody is home</h2>
      <p>
        Add delivery instructions at checkout (gate codes, &ldquo;leave with reception&rdquo;). If no one answers we&apos;ll
        leave the bouquet somewhere safe and shaded or with a neighbour, and let you know.
      </p>
    </LegalPage>
  );
}
