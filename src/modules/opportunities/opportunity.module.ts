import { Module } from '@nestjs/common';
import { HsakaaOwnerSessionGuard } from '../../hsakaa/guards/hsakaa-owner-session.guard';
import { AiModule } from '../ai/ai.module';
import { HsakaaObservabilityModule } from '../hsakaa-observability/hsakaa-observability.module';
import { OpportunityController } from './opportunity.controller';
import { OpportunityService } from './opportunity.service';
import { OpportunityResearchProvider } from './opportunity-research.provider';

@Module({
  imports: [AiModule, HsakaaObservabilityModule],
  controllers: [OpportunityController],
  providers: [
    OpportunityService,
    OpportunityResearchProvider,
    HsakaaOwnerSessionGuard,
  ],
})
export class OpportunityModule {}
