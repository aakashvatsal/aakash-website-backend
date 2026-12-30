import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import type { TravelCompanion, TravelStay } from '../media-studio-travel';
import type { LifeEventKind, TravelCategory } from '../media-studio-life-calendar';

@Schema({timestamps:true,collection:'media_studio_life_events'})
export class MediaStudioLifeEvent {
  @Prop({required:true}) title:string;
  @Prop({type:String,required:true,enum:['occasion','holiday','travel']}) kind:LifeEventKind;
  @Prop({required:true,index:true}) startDate:string;
  @Prop({required:true,index:true}) endDate:string;
  @Prop({type:String,enum:['business','leisure','romantic','family','adventure','other']}) category?:TravelCategory;
  @Prop({default:''}) destination?:string;
  // Mixed arrays are explicitly validated by the owner-only calendar service.
  // Undefined (legacy unknown) is intentionally distinct from [] (solo / no stays).
  @Prop({type:[Object],default:undefined}) companions?:TravelCompanion[];
  @Prop({type:[Object],default:undefined}) stays?:TravelStay[];
  @Prop({default:''}) notes?:string;
  @Prop({default:''}) publicTheme?:string;
  @Prop({type:String,required:true,enum:['theme','private']}) contentMode:'theme'|'private';
  @Prop({type:String}) replaces?:string;
}
export const MediaStudioLifeEventSchema=SchemaFactory.createForClass(MediaStudioLifeEvent);
MediaStudioLifeEventSchema.index({replaces:1},{unique:true,sparse:true});
