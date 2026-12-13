/**
 * Icons of the café's recurring things — order types, tenders, stations — used by the till, the kitchen display
 * and the registers alike, so the same thing always carries the same icon (always beside its label).
 */
import { Banknote, Bike, Car, ChefHat, Coffee, CreditCard, ShoppingBag, Smartphone, Utensils, type LucideIcon } from 'lucide-react';
import type { OrderMode, PaymentMethod, Station } from '@/sectors/restaurant/data';

export const MODE_ICON: Record<OrderMode, LucideIcon> = {
  dine_in: Utensils,
  takeaway: ShoppingBag,
  drive_up: Car,
  delivery: Bike,
};

export const TENDER_ICON: Record<PaymentMethod, LucideIcon> = {
  cash: Banknote,
  card: CreditCard,
  delivery_app: Smartphone,
};

export const STATION_ICON: Record<Station, LucideIcon> = {
  kitchen: ChefHat,
  barista: Coffee,
};
