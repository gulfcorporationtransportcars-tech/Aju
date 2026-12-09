export function Wordmark({ className = "" }: { className?: string }) {
  // The wordmark stays in Latin letters in both languages (it is the brand name)
  return (
    <span dir="ltr" className={`font-heading font-semibold tracking-[0.32em] text-gold ${className}`}>
      LUXORA
    </span>
  );
}
