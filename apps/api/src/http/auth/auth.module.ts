import { Module } from "@nestjs/common";
import { AuthController } from "./auth.controller.js";
import { EmailVerificationController } from "./email-verification.controller.js";

@Module({ controllers: [AuthController, EmailVerificationController] })
export class AuthModule {}
