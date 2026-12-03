import { Module } from "@nestjs/common";
import { AdvertisingModule } from "../advertising/advertising.module";
import { AgencyController } from "./agency.controller";
import { AgencyService } from "./agency.service";
import { ClientPortalController } from "./portal.controller";

/** 8B: advertising agency services for outside clients, and their portal. */
@Module({
  imports: [AdvertisingModule],
  controllers: [AgencyController, ClientPortalController],
  providers: [AgencyService],
})
export class AgencyModule {}
