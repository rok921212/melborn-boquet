/** Print CSS for admin sheets: hides the storefront header/footer and admin sidebar. */
export function PrintStyles() {
  return (
    <style>{`
      @media print {
        @page { size: A4; margin: 12mm; }
        body > header, body > footer, [data-admin-chrome], .print-hide { display: none !important; }
        body { background: #fff !important; }
        .print-break { break-after: page; }
        .print-avoid-break { break-inside: avoid; }
      }
    `}</style>
  );
}
