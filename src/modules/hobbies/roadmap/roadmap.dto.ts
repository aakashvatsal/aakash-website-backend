import {
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class RoadmapGoalDto {
  @IsString() @MaxLength(1200) goal: string;
  @IsString() @MaxLength(10) deadline: string;
  @IsOptional() @IsString() @MaxLength(150) benchmarkKey?: string;
  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(3500)
  target?: number;
  @IsInt() @Min(5) @Max(600) weeklyMinutes: number;
  @IsInt() @Min(1) @Max(7) weeklySessions: number;
}
export class RoadmapResetDto {
  @IsString() confirmation: string;
}
