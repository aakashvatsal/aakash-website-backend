import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { MediaStudioLifeEvent } from './schemas/media-studio-life-event.schema';
import { automaticOccasions, calendarContext, isLifeDate, LIFE_EVENT_KINDS, TRAVEL_CATEGORIES, MOVABLE_CALENDAR_YEAR, overlaps, type LifeEvent, type LifeEventKind, type TravelCategory } from './media-studio-life-calendar';
import { totalTravellers, validateTravelDetails } from './media-studio-travel';
import { studioAddDays, studioLocalDate } from './media-studio-policy';

type EventInput=Partial<Record<'title'|'kind'|'startDate'|'endDate'|'category'|'destination'|'notes'|'publicTheme'|'contentMode'|'replaces'|'companions'|'stays',unknown>>;
@Injectable()
export class MediaStudioLifeCalendarService {
  constructor(@InjectModel(MediaStudioLifeEvent.name) private readonly events:Model<MediaStudioLifeEvent>){}
  async list(from=studioLocalDate(),to?:string){
    if(!isLifeDate(from))throw new BadRequestException('Choose a valid start date.');
    to=to??studioAddDays(from,365);
    if(!isLifeDate(from)||!isLifeDate(to)||to<from||to>studioAddDays(from,370))
      throw new BadRequestException('Choose a valid date range of at most 370 days.');
    const builtins=automaticOccasions(from,to);
    const records=await this.events.find({$or:[{startDate:{$lte:to},endDate:{$gte:from}},{replaces:{$in:builtins.map(e=>e.id)}}]}).lean();
    const replaced=new Set(records.map(e=>e.replaces).filter(Boolean));
    const personal:LifeEvent[]=records.map(e=>({id:String(e._id),title:e.title,kind:e.kind,startDate:e.startDate,endDate:e.endDate,category:e.category,destination:e.destination,notes:e.notes,publicTheme:e.publicTheme,contentMode:e.contentMode,source:'personal',replaces:e.replaces,...(e.kind==='travel'?{companions:e.companions,stays:e.stays,totalPeople:e.companions===undefined?undefined:totalTravellers(e.companions)}:{})}));
    return {from,to,movableCalendarYear:MOVABLE_CALENDAR_YEAR,events:[...builtins.filter(e=>!replaced.has(e.id)),...personal.filter(e=>overlaps(e,from,to))].sort((a,b)=>a.startDate.localeCompare(b.startDate)||a.title.localeCompare(b.title))};
  }
  async day(date:string){const {events}=await this.list(date,studioAddDays(date,1));return calendarContext(date,events);}
  private validate(input:EventInput){
    if(!input||typeof input!=='object')throw new BadRequestException('Event details are required.');
    const str=(key:keyof EventInput,max:number,required=false)=>{
      const value=input[key];
      if(value===undefined&&!required)return '';
      if(typeof value!=='string'||value.trim().length>max||(required&&!value.trim()))throw new BadRequestException(`Invalid ${key} (maximum ${max} characters).`);
      return value.trim();
    };
    const title=str('title',120,true),kind=input.kind as LifeEventKind,startDate=input.startDate,endDate=input.endDate;
    if(!LIFE_EVENT_KINDS.includes(kind))throw new BadRequestException('Choose occasion, holiday or travel.');
    if(!isLifeDate(startDate)||!isLifeDate(endDate)||endDate<startDate||endDate>studioAddDays(startDate,366))throw new BadRequestException('Choose valid start and end dates (up to one year).');
    const category=kind==='travel'?input.category as TravelCategory:undefined;
    if(kind==='travel'&&(!category||!TRAVEL_CATEGORIES.includes(category)))throw new BadRequestException('Choose a travel category.');
    const mode=input.contentMode??'private';
    if(mode!=='theme'&&mode!=='private')throw new BadRequestException('Choose a valid content mode.');
    const contentMode:'theme'|'private'=mode;
    const replaces=str('replaces',130)||undefined;
    if(replaces){
      const date=replaces.split(':').at(-1);
      if(!isLifeDate(date)||!automaticOccasions(date,date).some(e=>e.id===replaces)||kind!=='occasion')throw new BadRequestException('Invalid automatic occasion override.');
    }
    let travelDetails:ReturnType<typeof validateTravelDetails>={companions:undefined,stays:undefined};
    if(kind==='travel'){try{travelDetails=validateTravelDetails(input,startDate,endDate,isLifeDate);}catch(error){throw new BadRequestException(error instanceof Error?error.message:'Invalid travel details.');}}
    return {title,kind,startDate,endDate,category,destination:kind==='travel'?str('destination',160):'',notes:str('notes',1000),publicTheme:kind!=='occasion'&&contentMode==='theme'?str('publicTheme',240):'',contentMode,replaces,...travelDetails};
  }
  async create(input:EventInput){
    const data=this.validate(input);
    try {const event=await this.events.create(data);return {id:String(event._id)};}
    catch(error){if((error as {code?:number}).code===11000)throw new ConflictException('This automatic date already has an override. Edit the saved entry.');throw error;}
  }
  async update(id:string,input:EventInput){
    if(!Types.ObjectId.isValid(id))throw new NotFoundException('Calendar event not found.');
    const current=await this.events.findById(id).lean();
    if(!current)throw new NotFoundException('Calendar event not found.');
    const data=this.validate({...input,replaces:current.replaces,companions:input.companions===undefined?current.companions:input.companions,stays:input.stays===undefined?current.stays:input.stays});
    const {category,replaces,companions,stays,...rest}=data;
    await this.events.updateOne({_id:id},{$set:{...rest,...(category?{category}:{}),...(replaces?{replaces}:{}),...(companions!==undefined?{companions}:{}),...(stays!==undefined?{stays}:{})},...(!category?{$unset:{category:1,companions:1,stays:1}}:{})});
    return {id};
  }
  async remove(id:string){
    if(!Types.ObjectId.isValid(id))throw new NotFoundException('Calendar event not found.');
    const result=await this.events.deleteOne({_id:id});
    if(!result.deletedCount)throw new NotFoundException('Calendar event not found.');
    return {id};
  }
}
