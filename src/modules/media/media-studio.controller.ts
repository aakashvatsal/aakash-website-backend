import { MediaStudioLifeCalendarService } from './media-studio-life-calendar.service';
import { MediaPersonalBufferService } from './media-personal-buffer.service';
import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { HsakaaOwnerSessionGuard } from '../../hsakaa/guards/hsakaa-owner-session.guard';
import { MediaStudioService } from './media-studio.service';
import { MediaStudioReleaseService } from './media-studio-release.service';

@UseGuards(HsakaaOwnerSessionGuard)
@Controller('media/studio')
export class MediaStudioController {
  constructor(private readonly studio: MediaStudioService, private readonly release: MediaStudioReleaseService, private readonly personalBuffer:MediaPersonalBufferService, private readonly lifeCalendar:MediaStudioLifeCalendarService) {}
  @Get() overview() { return this.studio.overview(); }
  @Get('life-calendar') calendar(@Query('from') from?:string,@Query('to') to?:string){return this.lifeCalendar.list(from,to);}
  @Post('life-calendar') async addEvent(@Body() body:Parameters<MediaStudioLifeCalendarService['create']>[0]){this.studio.assertWritingIdle();const result=await this.lifeCalendar.create(body);return {...result,refresh:await this.studio.refreshCalendarWriting()};}
  @Patch('life-calendar/:id') async editEvent(@Param('id') id:string,@Body() body:Parameters<MediaStudioLifeCalendarService['update']>[1]){this.studio.assertWritingIdle();const result=await this.lifeCalendar.update(id,body);return {...result,refresh:await this.studio.refreshCalendarWriting()};}
  @Delete('life-calendar/:id') async deleteEvent(@Param('id') id:string){this.studio.assertWritingIdle();const result=await this.lifeCalendar.remove(id);return {...result,refresh:await this.studio.refreshCalendarWriting()};}
  @Get('release') releaseOverview() { return this.release.overview(); }
  @Get('release/analytics') releaseAnalytics() { return this.release.analytics(); }
  @Post('posts/:date/:id/handoff') handoff(@Param('date') date:string,@Param('id') id:string) {this.studio.assertWritingIdle();return this.release.handoff(date,id);}
  @Get('growth/buffer') bufferGrowth(){return this.personalBuffer.overview();}
  @Get('growth/buffer/channels') bufferChannels(){return this.personalBuffer.discover();}
  @Post('growth/buffer/channels') bufferSelect(@Body() body:{channelIds?:unknown}={}){return this.personalBuffer.select(body.channelIds);}
  @Post('growth/buffer/sync') bufferSync(){return this.personalBuffer.sync();}
  @Get('growth') growth() { return this.studio.growth(); }
  @Get('generation') generationStatus() { return this.studio.generationStatus(); }
  @Post('generation') startGeneration(@Body() body:{date?:string;replace?:boolean;postId?:string;brief?:string}={}) {
    return this.studio.startGeneration(body.date,body.replace===true,body.postId===undefined?undefined:{id:body.postId,brief:body.brief??''});
  }
  @Post('generate') generate(@Body() body: {date?:string;replace?:boolean}={}) {
    if(body.date){this.studio.assertWritingIdle();return this.studio.generateDate(body.date,body.replace===true);}
    return this.studio.startGeneration(undefined,body.replace===true);
  }
  @Post('posts/:date/:id/improve')
  improve(@Param('date') date:string,@Param('id') id:string) {return this.studio.improvePost(date,id);}
  @Patch('posts/:date/:id') update(
    @Param('date') date:string,@Param('id') id:string,
    @Body() body:{status?:string;title?:string;hook?:string;script?:string;copy?:string;caption?:string},
  ){ return this.studio.updatePost(date,id,body); }
}
