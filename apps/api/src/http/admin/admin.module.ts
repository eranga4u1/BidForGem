import { Module } from "@nestjs/common";
import { AdminController } from "./admin.controller.js";
import { SellerVerificationController } from "./seller-verification.controller.js";

@Module({ controllers: [AdminController, SellerVerificationController] })
export class AdminModule {}
