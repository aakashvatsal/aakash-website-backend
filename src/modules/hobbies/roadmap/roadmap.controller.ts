import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { HsakaaOwnerSessionGuard } from '../../../hsakaa/guards/hsakaa-owner-session.guard';
import { RoadmapGoalDto, RoadmapResetDto } from './roadmap.dto';
import { HobbyRoadmapService } from './roadmap.service';

@UseGuards(HsakaaOwnerSessionGuard)
@Controller('hsakaa/private/hobby-roadmap')
export class HobbyRoadmapController {
  constructor(private readonly service: HobbyRoadmapService) {}
  @Get() list() {
    return this.service.list();
  }
  @Get('reset-preview') preview() {
    return this.service.preview();
  }
  @Post('reset') reset(@Body() body: RoadmapResetDto) {
    return this.service.reset(body.confirmation);
  }
  @Put(':hobbyId/goal') goal(
    @Param('hobbyId') id: string,
    @Body() body: RoadmapGoalDto,
  ) {
    return this.service.setGoal(id, body);
  }
}
