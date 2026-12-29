import { Module } from '@nestjs/common';
import { HobbyRoadmapController } from './roadmap/roadmap.controller';
import { HobbyRoadmapService } from './roadmap/roadmap.service';
import { NowStatus, NowStatusSchema } from '../now/schemas/now-status.schema';
import { MongooseModule } from '@nestjs/mongoose';

import { HsakaaOwnerSessionGuard } from '../../hsakaa/guards/hsakaa-owner-session.guard';
import { SkillIntelligenceController } from './skills/skill-intelligence.controller';
import { SkillIntelligenceService } from './skills/skill-intelligence.service';
import {
  HobbySkillAssessment,
  HobbySkillAssessmentSchema,
} from './skills/skill-assessment.schema';
import { ChessIntelligenceController } from './chess/chess.controller';
import { ChessIntelligenceService } from './chess/chess.service';
import {
  ChessAccount,
  ChessAccountSchema,
  ChessGame,
  ChessGameSchema,
} from './chess/chess.schemas';
import { AiModule } from '../ai/ai.module';
import {
  LibraryItem,
  LibraryItemSchema,
} from '../library/schemas/library-item.schema';
import { NowModule } from '../now/now.module';
import { Task, TaskSchema } from '../tasks/schemas/task.schema';
import { HobbiesCoachingService } from './hobbies-coaching.service';
import { HobbiesController } from './hobbies.controller';
import { HobbiesScheduler } from './hobbies.scheduler';
import { HobbiesService } from './hobbies.service';
import { Hobby, HobbySchema } from './schemas/hobby.schema';
import {
  HobbyPracticeSession,
  HobbyPracticeSessionSchema,
} from './schemas/hobby-practice-session.schema';
import { HobbyReview, HobbyReviewSchema } from './schemas/hobby-review.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: NowStatus.name, schema: NowStatusSchema },
      { name: HobbySkillAssessment.name, schema: HobbySkillAssessmentSchema },
      { name: ChessAccount.name, schema: ChessAccountSchema },
      { name: ChessGame.name, schema: ChessGameSchema },
      { name: Hobby.name, schema: HobbySchema },
      { name: HobbyPracticeSession.name, schema: HobbyPracticeSessionSchema },
      { name: HobbyReview.name, schema: HobbyReviewSchema },
      { name: Task.name, schema: TaskSchema },
      { name: LibraryItem.name, schema: LibraryItemSchema },
    ]),
    NowModule,
    AiModule,
  ],
  controllers: [
    HobbiesController,
    HobbyRoadmapController,
    ChessIntelligenceController,
    SkillIntelligenceController,
  ],
  providers: [
    HobbiesService,
    HobbyRoadmapService,
    HobbiesCoachingService,
    HobbiesScheduler,
    ChessIntelligenceService,
    SkillIntelligenceService,
    HsakaaOwnerSessionGuard,
  ],
  exports: [HobbiesService, HobbiesCoachingService, MongooseModule],
})
export class HobbiesModule {}
