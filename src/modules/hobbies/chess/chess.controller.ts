import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { HsakaaOwnerSessionGuard } from '../../../hsakaa/guards/hsakaa-owner-session.guard';
import { ChessIntelligenceService } from './chess.service';
import { IsString, MaxLength, MinLength } from 'class-validator';
class AnalyzeGameDto {
  @IsString() @MinLength(1) @MaxLength(512) url: string;
}

@UseGuards(HsakaaOwnerSessionGuard)
@Controller('hsakaa/private/chess')
export class ChessIntelligenceController {
  constructor(private readonly service: ChessIntelligenceService) {}
  @Get('dashboard') dashboard() {
    return this.service.dashboard();
  }
  @Post('sync') async sync() {
    const result = await this.service.sync();
    return { ...result, dashboard: await this.service.dashboard() };
  }
  @Post('analyze-game') async analyzeGame(@Body() dto: AnalyzeGameDto) {
    const result = await this.service.analyzeNext(dto.url);
    return { ...result, dashboard: await this.service.dashboard() };
  }
  @Post('analyze-next') async analyzeNext() {
    const result = await this.service.analyzeNext();
    return { ...result, dashboard: await this.service.dashboard() };
  }
}
