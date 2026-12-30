import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { HsakaaOwnerSessionGuard } from '../../hsakaa/guards/hsakaa-owner-session.guard';
import { OpportunityService } from './opportunity.service';

@UseGuards(HsakaaOwnerSessionGuard)
@Controller('hsakaa/private/opportunities')
export class OpportunityController {
  constructor(private readonly opportunities: OpportunityService) {}
  @Get() overview() {
    return this.opportunities.overview();
  }
  @Put('settings') settings(@Body() input: unknown) {
    return this.opportunities.saveSettings(input);
  }
  @Post('research') research() {
    return this.opportunities.startResearch('manual');
  }
  @Post('ideas/:id/explanation') explain(@Param('id') id: string) {
    return this.opportunities.startExplanation(id);
  }
  @Post('ideas/:id/decision') decide(
    @Param('id') id: string,
    @Body() input: unknown,
  ) {
    return this.opportunities.decide(id, input);
  }
  @Get('history/:id') history(@Param('id') id: string) {
    return this.opportunities.getHistory(id);
  }
}
