import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { SchemaTypes } from 'mongoose';

export type ChessRating = { rating: number; date?: number; best?: number };
export type ChessLineStep = {
  san: string;
  fen: string;
  from: string;
  to: string;
  description: string;
};
export type CriticalPosition = {
  move: number;
  phase: 'opening' | 'middlegame' | 'endgame';
  played: string;
  alternative: string;
  fen: string;
  lossCp: number;
  bestEval?: number;
  playedEval?: number;
  bestLine?: ChessLineStep[];
  playedLine?: ChessLineStep[];
  explanation?: string;
  lesson?: string;
};
export type ChessAnalysis = {
  version?: number;
  reviewedMoves: number;
  meanLossCp: number;
  mistakes: number;
  blunders: number;
  positions: CriticalPosition[];
};

@Schema({ collection: 'chess_intelligence_accounts', timestamps: true })
export class ChessAccount {
  @Prop({ required: true, unique: true }) username: string;
  @Prop({ type: SchemaTypes.Mixed, default: {} }) ratings: Record<
    string,
    ChessRating
  >;
  @Prop({ type: SchemaTypes.Mixed, default: {} }) etags: Record<string, string>;
  @Prop() syncedAt?: Date;
  @Prop() lastAttemptAt?: Date;
  @Prop() retryAt?: Date;
  @Prop() busyUntil?: Date;
  @Prop() lease?: string;
  @Prop() job?: string;
  @Prop() error?: string;
  @Prop() analysisError?: string;
}
export const ChessAccountSchema = SchemaFactory.createForClass(ChessAccount);

@Schema({ collection: 'chess_intelligence_games', timestamps: true })
export class ChessGame {
  @Prop({ required: true }) username: string;
  @Prop({ required: true }) url: string;
  @Prop({ required: true }) endedAt: Date;
  @Prop({ required: true }) color: 'white' | 'black';
  @Prop({ required: true }) opponent: string;
  @Prop() rating?: number;
  @Prop() opponentRating?: number;
  @Prop({ required: true }) timeClass: string;
  @Prop() timeControl?: string;
  @Prop({ required: true }) rated: boolean;
  @Prop({ required: true }) result: 'win' | 'draw' | 'loss';
  @Prop({ required: true }) outcome: string;
  @Prop() opening?: string;
  @Prop() eco?: string;
  @Prop({ select: false }) pgn?: string;
  @Prop() analyzedAt?: Date;
  @Prop({ type: SchemaTypes.Mixed }) analysis?: ChessAnalysis;
  @Prop() analysisFailure?: string;
}
export const ChessGameSchema = SchemaFactory.createForClass(ChessGame);
ChessGameSchema.index({ username: 1, url: 1 }, { unique: true });
ChessGameSchema.index({ username: 1, timeClass: 1, endedAt: -1 });
