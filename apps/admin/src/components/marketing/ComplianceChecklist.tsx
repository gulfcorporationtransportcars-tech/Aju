import { getTranslations } from "next-intl/server";

/** The 6-point UAE advertising check (8C), as saved on the campaign. */
export interface ComplianceCheck {
  result: "PASSED" | "FAILED";
  brandPermissionOk: boolean;
  authenticityProofOk: boolean;
  pricingNotMisleading: boolean;
  arabicCopyReviewed: boolean;
  influencerPermitsOk: boolean;
  companyMediaLicenceOk: boolean;
  notes?: string | null;
  checkedAt?: string;
  createdAt?: string;
}

export const CHECKS = ["brandPermissionOk", "authenticityProofOk", "pricingNotMisleading", "arabicCopyReviewed", "influencerPermitsOk", "companyMediaLicenceOk"] as const;

/**
 * Each check with a tick or a cross and a word ("Passed"/"Needs fixing"), never colour alone.
 * When the API returned problems, they are listed under the checks in plain language.
 */
export async function ComplianceChecklist({ check, problems }: { check: ComplianceCheck | null; problems?: string[] }) {
  const t = await getTranslations("compliance");
  if (!check) return <p className="text-sm text-muted">{t("notChecked")}</p>;
  return (
    <div>
      <ol className="divide-y divide-line">
        {CHECKS.map((k, i) => {
          const ok = check[k];
          return (
            <li key={k} className="flex items-start gap-3 py-2.5">
              <span aria-hidden className={`mt-0.5 grid size-6 shrink-0 place-items-center rounded-full text-sm font-bold ${ok ? "bg-good-bg text-good" : "bg-danger-bg text-danger"}`}>
                {ok ? "✓" : "✗"}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">
                  {i + 1}. {t(`${k}.title`)}
                </p>
                <p className="text-xs text-muted">{t(`${k}.rule`)}</p>
              </div>
              <span className={`shrink-0 text-xs font-medium ${ok ? "text-good" : "text-danger"}`}>{ok ? t("passed") : t("needsFixing")}</span>
            </li>
          );
        })}
      </ol>
      {problems && problems.length > 0 && (
        <div role="alert" className="mt-3 rounded-md bg-danger-bg p-3 text-sm text-danger">
          <p className="font-medium">{t("toFix")}</p>
          <ul className="mt-1 list-inside list-disc">
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
