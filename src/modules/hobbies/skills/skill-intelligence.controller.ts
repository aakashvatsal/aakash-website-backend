import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { HsakaaOwnerSessionGuard } from '../../../hsakaa/guards/hsakaa-owner-session.guard';
import {
  AssessmentCycleDto,
  NumericBenchmarkDto,
  PitchAssessmentDto,
  QuizAssessmentDto,
  StoryAssessmentDto,
} from './skill-assessment.dto';
import { SkillIntelligenceService } from './skill-intelligence.service';

@UseGuards(HsakaaOwnerSessionGuard)
@Controller('hsakaa/private/skills')
export class SkillIntelligenceController {
  constructor(private readonly service: SkillIntelligenceService) {}
  @Get() list() {
    return this.service.list();
  }
  @Get(':hobbyId') detail(@Param('hobbyId') id: string) {
    return this.service.detail(id);
  }
  @Post(':hobbyId/pitch')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 500000, files: 1, fields: 2, fieldSize: 80 },
    }),
  )
  pitch(
    @Param('hobbyId') id: string,
    @Body() body: PitchAssessmentDto,
    @UploadedFile() file?: { buffer: Buffer },
  ) {
    return this.service.pitch(id, body.note, file?.buffer, body.cycleId);
  }
  @Post(':hobbyId/spanish') spanish(
    @Param('hobbyId') id: string,
    @Body() body: QuizAssessmentDto,
  ) {
    return this.service.spanish(id, body.answers, body.cycleId);
  }
  @Post(':hobbyId/chess-checkpoint')
  chessCheckpoint(
    @Param('hobbyId') id: string,
    @Body() body: AssessmentCycleDto,
  ) {
    return this.service.chessCheckpoint(id, body.cycleId);
  }
  @Post(':hobbyId/story') story(
    @Param('hobbyId') id: string,
    @Body() body: StoryAssessmentDto,
  ) {
    return this.service.story(id, body.text, body.cycleId);
  }
  @Post(':hobbyId/benchmark') benchmark(
    @Param('hobbyId') id: string,
    @Body() body: NumericBenchmarkDto,
  ) {
    return this.service.benchmark(id, body);
  }
}
