import {
  IsIn,
  IsNumber,
  IsObject,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class AssessmentCycleDto {
  @IsString() @MaxLength(64) @MinLength(64) cycleId: string;
}
export class PitchAssessmentDto extends AssessmentCycleDto {
  @IsString() @MaxLength(4) note: string;
}
export class QuizAssessmentDto extends AssessmentCycleDto {
  @IsObject() answers: Record<string, string>;
}
export class StoryAssessmentDto extends AssessmentCycleDto {
  @IsString() @MinLength(80) @MaxLength(6000) text: string;
}
export class NumericBenchmarkDto extends AssessmentCycleDto {
  @IsString() @MinLength(3) @MaxLength(100) name: string;
  @IsString() @MinLength(10) @MaxLength(500) protocol: string;
  @IsString() @MinLength(1) @MaxLength(30) unit: string;
  @IsIn(['higher', 'lower']) direction: 'higher' | 'lower';
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0.000001)
  @Max(1000000000)
  target: number;
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(1000000000)
  measured: number;
  @IsString() @MinLength(10) @MaxLength(500) evidence: string;
}
