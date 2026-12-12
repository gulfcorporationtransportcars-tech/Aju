/**
 * Error codes returned by the logistics store actions (`Result<T, Code>`).
 * `messages.ts` maps every code to a bilingual message (`LOGISTICS_ERRORS`,
 * `errorMessage(code)`), so the UI never needs its own wording.
 */
import type { DispatchIssueCode } from './types';

/** The signed-in user's role may not perform the action (or nobody is signed in). */
export type AccessError = 'forbidden';

/** `addClient`, `updateClient` */
export type ClientError = AccessError | 'client_not_found' | 'name_required' | 'invalid_terms' | 'invalid_amount' | 'duplicate_cr';

/** `addVehicle`, `updateVehicle` */
export type VehicleError =
  | AccessError
  | 'vehicle_not_found'
  | 'plate_required'
  | 'name_required'
  | 'duplicate_plate'
  | 'duplicate_code'
  | 'invalid_type'
  | 'invalid_year'
  | 'invalid_capacity'
  | 'invalid_odometer'
  | 'invalid_service_interval'
  | 'invalid_dates'
  | 'duplicate_document'
  | 'number_required'
  | 'driver_not_found';

/** `setVehicleStatus` */
export type VehicleStatusError = AccessError | 'vehicle_not_found' | 'vehicle_on_trip' | 'invalid_status' | 'open_maintenance_job';

/** `addVehicleDocument`, `renewDocument` */
export type DocumentError = AccessError | 'vehicle_not_found' | 'document_not_found' | 'duplicate_document' | 'number_required' | 'invalid_dates';

/** `addDriver`, `updateDriver`, `renewDriverDocument` and its three shorthands */
export type DriverError =
  | AccessError
  | 'driver_not_found'
  | 'name_required'
  | 'license_required'
  | 'duplicate_license'
  | 'duplicate_code'
  | 'invalid_dates'
  | 'invalid_amount';

/** `setDriverStatus` */
export type DriverStatusError = AccessError | 'driver_not_found' | 'driver_on_trip' | 'invalid_status';

/** Validation errors shared by `createTrip` and `updateTrip`. */
export type TripInputError =
  | 'client_not_found'
  | 'client_inactive'
  | 'contract_not_found'
  | 'contract_client_mismatch'
  | 'contract_not_active'
  | 'shipper_required'
  | 'consignee_required'
  | 'invalid_route'
  | 'cargo_required'
  | 'invalid_weight'
  | 'invalid_cargo'
  | 'invalid_schedule'
  | 'invalid_amount';

/** `createTrip` */
export type CreateTripError = AccessError | TripInputError;
/** `updateTrip` */
export type UpdateTripError = AccessError | 'trip_not_found' | 'trip_closed' | 'trip_locked' | TripInputError;

/** `assignTrip` */
export type AssignTripError =
  | AccessError
  | 'trip_not_found'
  | 'trip_not_booked'
  | 'truck_not_found'
  | 'trailer_not_found'
  | 'driver_not_found'
  | 'trailer_required'
  | 'trailer_not_supported'
  | 'invalid_amount';

/** `dispatchTrip` — a blocking or overridable `DispatchIssueCode`, or a status / permission error */
export type DispatchTripError = AccessError | 'trip_not_found' | 'trip_not_booked' | 'override_forbidden' | DispatchIssueCode;

/** `advanceTrip` */
export type AdvanceTripError = AccessError | 'trip_not_found' | 'illegal_transition' | 'pod_required' | 'location_not_found';

/** `recordPod` */
export type RecordPodError =
  | AccessError
  | 'trip_not_found'
  | 'illegal_transition'
  | 'receiver_required'
  | 'invalid_received_at'
  | 'invalid_signature'
  | 'invalid_condition';

/** `cancelTrip` */
export type CancelTripError = AccessError | 'trip_not_found' | 'trip_closed' | 'reason_required';

/** `updateTripCosts` */
export type TripCostsError = AccessError | 'trip_not_found' | 'trip_cancelled' | 'trip_invoiced' | 'trip_under_contract' | 'invalid_amount';

/** `addFuelLog` */
export type FuelLogError =
  | AccessError
  | 'vehicle_not_found'
  | 'not_a_truck'
  | 'driver_not_found'
  | 'trip_not_found'
  | 'trip_vehicle_mismatch'
  | 'trip_not_dispatched'
  | 'invalid_litres'
  | 'invalid_amount'
  | 'invalid_date'
  | 'invalid_odometer'
  | 'odometer_below_previous'
  | 'odometer_above_later';

/** `removeFuelLog` */
export type RemoveFuelLogError = AccessError | 'fuel_log_not_found' | 'reason_required';

/** `addMaintenanceJob`, `updateMaintenanceJob`, `completeMaintenanceJob`, `cancelMaintenanceJob` */
export type MaintenanceError =
  | AccessError
  | 'vehicle_not_found'
  | 'job_not_found'
  | 'job_already_completed'
  | 'description_required'
  | 'invalid_type'
  | 'invalid_amount'
  | 'invalid_date'
  | 'invalid_odometer';

/** `addContract`, `updateContract` */
export type ContractError =
  | AccessError
  | 'client_not_found'
  | 'contract_not_found'
  | 'title_required'
  | 'invalid_amount'
  | 'invalid_dates'
  | 'vehicle_not_found'
  | 'contract_period_invoiced';

/** `createContractInvoice` */
export type ContractInvoiceError =
  | AccessError
  | 'contract_not_found'
  | 'invalid_month'
  | 'month_outside_contract'
  | 'month_already_invoiced'
  | 'month_in_future'
  | 'invalid_date';

/** `createInvoiceFromTrips` */
export type TripInvoiceError =
  | AccessError
  | 'client_not_found'
  | 'no_trips'
  | 'trip_not_found'
  | 'duplicate_trip'
  | 'trip_wrong_client'
  | 'trip_not_delivered'
  | 'trip_already_invoiced'
  | 'trip_under_contract'
  | 'nothing_to_invoice'
  | 'invalid_date';

/** `recordPayment` */
export type PaymentError =
  | AccessError
  | 'invoice_not_found'
  | 'invoice_void'
  | 'invalid_amount'
  | 'invalid_method'
  | 'invalid_date'
  | 'overpayment';

/** `reversePayment` */
export type ReversePaymentError =
  | AccessError
  | 'invoice_not_found'
  | 'invoice_void'
  | 'payment_not_found'
  | 'payment_already_reversed'
  | 'reason_required';

/** `voidInvoice` */
export type VoidInvoiceError = AccessError | 'invoice_not_found' | 'invoice_already_void' | 'invoice_has_payments' | 'reason_required';

/** Every error code any logistics action can return. */
export type LogisticsErrorCode =
  | ClientError
  | VehicleError
  | VehicleStatusError
  | DocumentError
  | DriverError
  | DriverStatusError
  | CreateTripError
  | UpdateTripError
  | AssignTripError
  | DispatchTripError
  | AdvanceTripError
  | RecordPodError
  | CancelTripError
  | TripCostsError
  | FuelLogError
  | RemoveFuelLogError
  | MaintenanceError
  | ContractError
  | ContractInvoiceError
  | TripInvoiceError
  | PaymentError
  | ReversePaymentError
  | VoidInvoiceError;
