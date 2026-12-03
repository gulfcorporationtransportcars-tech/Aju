import { useTranslations } from "next-intl";
import { Wordmark } from "@/components/Wordmark";
import { Link } from "@/i18n/navigation";

export default function NotFound() {
  const t = useTranslations("common");
  const tn = useTranslations("nav");
  return (
    <main className="grid min-h-dvh place-items-center px-4 text-center">
      <div>
        <Wordmark className="text-3xl" />
        <p className="mt-4 text-lg">{t("notFound")}</p>
        <Link href="/" className="mt-6 inline-block rounded-md bg-noir px-4 py-2 text-sm text-gold">
          {tn("dashboard")}
        </Link>
      </div>
    </main>
  );
}
