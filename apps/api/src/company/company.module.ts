import { Module } from "@nestjs/common";
import { DocumentsController, DocumentsService } from "./documents.controller";
import { HrController } from "./hr.controller";
import { ShippingController } from "./shipping.controller";

/** Shipping & export documents, the document vault (expiry alerts) and HR / payroll. */
@Module({
  controllers: [ShippingController, DocumentsController, HrController],
  providers: [DocumentsService],
  exports: [DocumentsService],
})
export class CompanyModule {}
