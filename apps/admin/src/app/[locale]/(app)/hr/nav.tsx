import { getTranslations } from "next-intl/server";
import { SubNav } from "@/components/list";

export async function HrNav({ active }: { active: string }) {
  const t = await getTranslations("pages");
  return (
    <SubNav
      active={active}
      items={[
        { key: "employees", href: "/hr", label: t("employees") },
        { key: "leave", href: "/hr/leave", label: t("leave") },
        { key: "payroll", href: "/hr/payroll", label: t("payroll") },
        { key: "expiries", href: "/hr/expiries", label: t("hrExpiries") },
      ]}
    />
  );
}
