import { Module } from "@nestjs/common";
import { InventoryModule } from "../trading/inventory/inventory.module";
import { AdSpendService } from "./ad-spend.service";
import { TemplateCopyProvider } from "./ai-copy";
import { CampaignsController, MarketingAnalyticsController } from "./campaigns.controller";
import { ComplianceService } from "./compliance.service";
import { COPY_PROVIDER, CreativesController } from "./creatives.controller";
import { InfluencersController } from "./influencers.controller";
import { MarketingController } from "./marketing.controller";
import { PublicMarketingController } from "./public.controller";

/** 8A in-house marketing, influencers and 8C compliance. */
@Module({
  imports: [InventoryModule],
  controllers: [CampaignsController, MarketingAnalyticsController, CreativesController, MarketingController, InfluencersController, PublicMarketingController],
  providers: [AdSpendService, ComplianceService, { provide: COPY_PROVIDER, useClass: TemplateCopyProvider }],
  exports: [AdSpendService],
})
export class AdvertisingModule {}
