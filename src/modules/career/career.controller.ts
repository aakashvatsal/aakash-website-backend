import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Put,
  Res,
  UseGuards,
} from "@nestjs/common";
import { HsakaaOwnerSessionGuard } from "../../hsakaa/guards/hsakaa-owner-session.guard";
import type { Response } from "express";
import { CareerService } from "./career.service";
@UseGuards(HsakaaOwnerSessionGuard)
@Controller("hsakaa/private/career")
export class CareerController {
  constructor(private service: CareerService) {}
  @Get() overview() {
    return this.service.overview();
  }
  @Put("profile") profile(@Body() input: Record<string, unknown>) {
    return this.service.saveProfile(input);
  }
  @Post("integrations/check") checkIntegrations() {
    return this.service.checkIntegrations();
  }
  @Post("integrations/tsenta/check") checkTsenta() {
    return this.service.tsentaConnection();
  }
  @Post("discover") discover() {
    return this.service.discover();
  }
  @Post("opportunities/:id/draft") draft(@Param("id") id: string) {
    return this.service.draft(id);
  }
  @Get("applications/:id/resume.pdf") async pdf(
    @Param("id") id: string,
    @Res() res: Response,
  ) {
    const data = await this.service.getPdf(id);
    res
      .set({
        "Content-Type": "application/pdf",
        "Content-Disposition": "attachment; filename=career-resume.pdf",
        "Cache-Control": "private, no-store",
      })
      .send(data);
  }
  @Post("applications/:id/start") start(
    @Param("id") id: string,
    @Body() input: Record<string, unknown>,
  ) {
    return this.service.startApplication(id, input);
  }
  @Post("applications/:id/refresh") refresh(@Param("id") id: string) {
    return this.service.refreshApplication(id);
  }
}

@Controller("career/resume")
export class CareerResumeController {
  constructor(private service: CareerService) {}
  @Get(":token") async pdf(
    @Param("token") token: string,
    @Res() res: Response,
  ) {
    const data = await this.service.getSharedPdf(token);
    res
      .set({
        "Content-Type": "application/pdf",
        "Content-Disposition": "attachment; filename=career-resume.pdf",
        "Cache-Control": "private, no-store",
        "Referrer-Policy": "no-referrer",
      })
      .send(data);
  }
}
