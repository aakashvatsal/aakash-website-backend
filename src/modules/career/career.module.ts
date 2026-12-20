import { Module } from "@nestjs/common";
import { HsakaaOwnerSessionGuard } from "../../hsakaa/guards/hsakaa-owner-session.guard";
import { AiModule } from "../ai/ai.module";
import { HsakaaRuntimeModule } from "../hsakaa-runtime/hsakaa-runtime.module";
import { HsakaaObservabilityModule } from "../hsakaa-observability/hsakaa-observability.module";
import { CareerController, CareerResumeController } from "./career.controller";
import { CareerService } from "./career.service";
@Module({
  imports: [AiModule, HsakaaRuntimeModule, HsakaaObservabilityModule],
  controllers: [CareerController, CareerResumeController],
  providers: [CareerService, HsakaaOwnerSessionGuard],
})
export class CareerModule {}
