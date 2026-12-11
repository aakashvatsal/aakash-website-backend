import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AiModule } from '../ai/ai.module';
import { HsakaaOwnerSessionGuard } from '../../hsakaa/guards/hsakaa-owner-session.guard';
import { WealthController } from './wealth.controller';
import { WealthService } from './wealth.service';
import { Schema } from 'mongoose';

@Module({
  imports: [AiModule, MongooseModule.forFeature([{ name: 'WealthRecord', schema: new Schema({ key: { type: String, unique: true, required: true }, data: Schema.Types.Mixed }, { timestamps: true, collection: 'wealth_records' }) }])],
  controllers: [WealthController],
  providers: [WealthService, HsakaaOwnerSessionGuard],
})
export class WealthModule {}
