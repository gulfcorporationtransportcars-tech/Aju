import { Module } from "@nestjs/common";
import { SalesModule } from "../sales/sales.module";
import { InventoryModule } from "../trading/inventory/inventory.module";
import { PAYMENT_PROVIDER, paymentProviderFactory } from "./payments";
import { StoreCatalogueController } from "./store-catalogue.controller";
import { StoreAccountController, StoreController } from "./store.controller";
import { StoreService } from "./store.service";

/** The online shop: public catalogue, bag, checkout, test payments and shopper accounts. */
@Module({
  imports: [SalesModule, InventoryModule],
  providers: [StoreService, { provide: PAYMENT_PROVIDER, useFactory: paymentProviderFactory }],
  controllers: [StoreCatalogueController, StoreController, StoreAccountController],
})
export class StoreModule {}
