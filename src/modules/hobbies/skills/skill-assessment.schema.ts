import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { SchemaTypes, Types } from 'mongoose';

export type SkillSource =
  | 'recording_measured'
  | 'answer_key'
  | 'ai_review'
  | 'owner_reported'
  | 'chess_com';
export type CustomBenchmarkConfig = {
  name: string;
  protocol: string;
  unit: string;
  direction: 'higher' | 'lower';
  target: number;
};
export type SkillMetric = { label: string; value: number; unit: string };
export type SkillFinding = {
  label: string;
  score?: number;
  outOf?: number;
  evidence: string;
  improvement: string;
};

@Schema({ collection: 'hobby_skill_assessments', timestamps: true })
export class HobbySkillAssessment {
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'Hobby',
    required: true,
    index: true,
  })
  hobbyId: Types.ObjectId;
  @Prop({ required: true }) hobbyName: string;
  @Prop({ required: true }) benchmarkKey: string;
  @Prop({ required: true }) benchmarkLabel: string;
  @Prop({ required: true }) protocol: string;
  @Prop({
    type: String,
    enum: [
      'recording_measured',
      'answer_key',
      'ai_review',
      'owner_reported',
      'chess_com',
    ],
    required: true,
  })
  source: SkillSource;
  @Prop({
    required: true,
    min: 0,
    max: 3500,
    validate: {
      validator: function (this: HobbySkillAssessment, value: number) {
        return this.source === 'chess_com'
          ? Number.isInteger(value) && value >= 100
          : value <= 100;
      },
      message: 'Invalid benchmark score or native rapid rating.',
    },
  })
  score: number;
  @Prop({ select: false }) assessmentCycleId?: string;
  @Prop() evidenceMeasuredAt?: Date;
  @Prop({ type: [SchemaTypes.Mixed], default: [] }) metrics: SkillMetric[];
  @Prop({ type: [SchemaTypes.Mixed], default: [] }) findings: SkillFinding[];
  @Prop({ required: true }) limitation: string;
  @Prop({ required: true }) nextPractice: string;
  @Prop({ type: SchemaTypes.Mixed }) customConfig?: CustomBenchmarkConfig;
  @Prop({ required: true, select: false }) evidenceHash: string;
  @Prop({ required: true, default: Date.now }) assessedAt: Date;
}
export const HobbySkillAssessmentSchema =
  SchemaFactory.createForClass(HobbySkillAssessment);
HobbySkillAssessmentSchema.index(
  { hobbyId: 1, benchmarkKey: 1, evidenceHash: 1 },
  { unique: true },
);
HobbySkillAssessmentSchema.index({ hobbyId: 1, assessedAt: -1 });

HobbySkillAssessmentSchema.index(
  { hobbyId: 1, assessmentCycleId: 1 },
  {
    unique: true,
    partialFilterExpression: { assessmentCycleId: { $type: 'string' } },
  },
);
