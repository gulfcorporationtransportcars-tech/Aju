import "server-only";
import { api } from "@/lib/api";
import type { Company } from "@/components/print/Doc";

export const company = () => api<Company>("/settings/public/company.profile").catch(() => ({ legalName: "LUXORA Perfume & Cosmetics Trading LLC" }) as Company);
