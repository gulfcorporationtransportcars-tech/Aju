import { agencyActions, agencyForms } from "./modules/agency";
import { companyActions, companyForms, settingsForms } from "./modules/company";
import { hrActions, hrForms } from "./modules/hr";
import { marketingActions, marketingForms } from "./modules/marketing";
import { financeActions, financeForms } from "./modules/money";
import { salesActions, salesForms } from "./modules/sales";
import { catalogueForms, inventoryActions, inventoryForms, purchasingActions, purchasingForms } from "./modules/trading";
import type { ActionSpec, FormSpec } from "./types";

/** Every form and action button in the staff panel, by key. Each module adds its own. */
export const FORMS = { ...hrForms, ...catalogueForms, ...inventoryForms, ...purchasingForms, ...salesForms, ...financeForms, ...companyForms, ...settingsForms, ...marketingForms, ...agencyForms } satisfies Record<string, FormSpec>;
export const ACTIONS = { ...hrActions, ...inventoryActions, ...purchasingActions, ...salesActions, ...financeActions, ...companyActions, ...marketingActions, ...agencyActions } satisfies Record<string, ActionSpec>;
export type FormKey = keyof typeof FORMS;
export type ActionKey = keyof typeof ACTIONS;
