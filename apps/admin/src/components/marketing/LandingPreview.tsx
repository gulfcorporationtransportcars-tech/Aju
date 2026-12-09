/** A simple preview of a landing page's blocks, as the public page will order them. */
export interface Block {
  type: string;
  props: Record<string, unknown>;
}
export interface FormField {
  key: string;
  labelEn: string;
  labelAr?: string;
  type: string;
  required: boolean;
}

export function LandingPreview({ blocks, formFields, locale, thankYou }: { blocks: Block[]; formFields: FormField[]; locale: "EN" | "AR"; thankYou?: string | null }) {
  const ar = locale === "AR";
  const s = (v: unknown) => (typeof v === "string" ? v : "");
  return (
    <div dir={ar ? "rtl" : "ltr"} lang={ar ? "ar" : "en"} className="overflow-hidden rounded-lg border border-line bg-paper text-start">
      {blocks.map((b, i) => {
        const p = b.props ?? {};
        switch (b.type) {
          case "hero":
            return (
              <div key={i} className="relative bg-noir px-6 py-12 text-center text-ivory">
                {s(p.imageUrl) && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={s(p.imageUrl)} alt="" className="absolute inset-0 size-full object-cover opacity-40" />
                )}
                <div className="relative">
                  <p className="font-heading text-3xl font-semibold text-gold">{s(p.headline)}</p>
                  {s(p.text) && <p className="mt-2 text-sm">{s(p.text)}</p>}
                  {s(p.buttonText) && <span className="mt-4 inline-block rounded-md bg-gold px-4 py-2 text-sm font-medium text-noir">{s(p.buttonText)}</span>}
                </div>
              </div>
            );
          case "image":
            return s(p.imageUrl) ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={i} src={s(p.imageUrl)} alt={s(p.headline)} className="w-full" />
            ) : null;
          case "form":
            return (
              <div key={i} className="space-y-2 px-6 py-6">
                {s(p.headline) && <p className="font-heading text-xl font-semibold">{s(p.headline)}</p>}
                {formFields.map((f) => (
                  <div key={f.key}>
                    <p className="text-xs font-medium">
                      {ar ? (f.labelAr ?? f.labelEn) : f.labelEn}
                      {f.required && " *"}
                    </p>
                    <div className={`mt-1 rounded-md border border-line bg-ivory ${f.type === "textarea" ? "h-16" : "h-8"}`} />
                  </div>
                ))}
                <span className="inline-block rounded-md bg-noir px-4 py-2 text-sm text-gold">{s(p.buttonText) || (ar ? "إرسال" : "Send")}</span>
                {thankYou && <p className="text-xs text-muted">↳ {thankYou}</p>}
              </div>
            );
          case "cta":
            return (
              <div key={i} className="bg-ivory px-6 py-6 text-center">
                <p className="font-heading text-xl font-semibold">{s(p.headline)}</p>
                {s(p.buttonText) && <span className="mt-2 inline-block rounded-md bg-noir px-4 py-2 text-sm text-gold">{s(p.buttonText)}</span>}
              </div>
            );
          default:
            return (
              <div key={i} className="px-6 py-5">
                {s(p.headline) && <p className="font-heading text-xl font-semibold">{s(p.headline)}</p>}
                {s(p.text) && <p className="mt-1 text-sm">{s(p.text)}</p>}
                {!s(p.headline) && !s(p.text) && <p className="text-xs uppercase tracking-wide text-muted">[{b.type}]</p>}
              </div>
            );
        }
      })}
    </div>
  );
}
