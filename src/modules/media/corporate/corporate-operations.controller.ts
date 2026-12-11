import { Body, Controller, Get, Header, Headers, Param, Patch, Post, Query, Redirect, UseGuards } from '@nestjs/common';
import { HsakaaOwnerSessionGuard } from '../../../hsakaa/guards/hsakaa-owner-session.guard';
import { CorporateOperationsService } from './corporate-operations.service';
@UseGuards(HsakaaOwnerSessionGuard)
@Controller('media/studio/brands/:brand/operations')
export class CorporateOperationsController {
  constructor(private readonly service:CorporateOperationsService){}
  @Get() overview(@Param('brand') brand:string){return this.service.overview(brand);}
  @Get('campaigns') campaigns(@Param('brand') brand:string){return this.service.campaigns(brand);}
  @Post('research') research(@Param('brand') brand:string,@Body() body:unknown){return this.service.research(brand,body);}
  @Patch('research/settings') researchSettings(@Param('brand') brand:string,@Body() body:unknown){return this.service.researchSettings(brand,body);}
  @Post('research/:id/approve') approveResearch(@Param('brand') brand:string,@Param('id') id:string,@Body() body:unknown){return this.service.approveResearch(brand,id,body);}
  @Post('sources') source(@Param('brand') brand:string,@Body() body:unknown){return this.service.source(brand,body);}
  @Post('sources/:id/withdraw') sourceWithdraw(@Param('brand') brand:string,@Param('id') id:string){return this.service.sourceWithdraw(brand,id);}
  @Post('campaigns') campaign(@Param('brand') brand:string,@Body() body:unknown){return this.service.campaign(brand,body);}
  @Patch('campaigns/:id') campaignStatus(@Param('brand') brand:string,@Param('id') id:string,@Body() body:unknown){return this.service.campaignStatus(brand,id,body);}
  @Post('assets') upload(@Param('brand') brand:string,@Body() body:unknown){return this.service.upload(brand,body);}
  @Post('assets/:id/complete') finish(@Param('brand') brand:string,@Param('id') id:string){return this.service.finishUpload(brand,id);}
  @Get('assets/:id/url') asset(@Param('brand') brand:string,@Param('id') id:string){return this.service.assetUrl(brand,id);}
  @Patch('visual-settings') visuals(@Param('brand') brand:string,@Body() body:unknown){return this.service.visualSettings(brand,body);}
  @Get('production/:draftId') plan(@Param('brand') brand:string,@Param('draftId') draftId:string){return this.service.productionPlan(brand,draftId);}
  @Get('videos') videos(@Param('brand') brand:string){return this.service.videoOverview(brand);}
  @Get('videos/plan/:draftId') videoPlan(@Param('brand') brand:string,@Param('draftId') draftId:string){return this.service.videoPlan(brand,draftId);}
  @Post('videos') queueVideo(@Param('brand') brand:string,@Body() body:unknown){return this.service.queueVideo(brand,body);}
  @Get('videos/:id/preview') previewVideo(@Param('brand') brand:string,@Param('id') id:string){return this.service.videoPreview(brand,id);}
  @Post('videos/:id/approve') approveVideo(@Param('brand') brand:string,@Param('id') id:string,@Body() body:unknown){return this.service.approveVideo(brand,id,body);}
  @Get('production/:draftId/ai-carousel') carousel(@Param('brand') brand:string,@Param('draftId') draftId:string){return this.service.carouselStatus(brand,draftId);}
  @Post('production/:draftId/ai-carousel') queueCarousel(@Param('brand') brand:string,@Param('draftId') draftId:string,@Body() body:unknown){return this.service.queueCarousel(brand,draftId,body);}
  @Post('production/:draftId/ai-carousel/approve') approveCarousel(@Param('brand') brand:string,@Param('draftId') draftId:string,@Body() body:unknown){return this.service.approveCarousel(brand,draftId,body);}
  @Post('production/images') image(@Param('brand') brand:string,@Body() body:unknown){return this.service.imageBackground(brand,body);}
  @Post('production/sets') set(@Param('brand') brand:string,@Body() body:unknown){return this.service.creativeSet(brand,body);}
  @Post('deliveries') delivery(@Param('brand') brand:string,@Body() body:unknown){return this.service.delivery(brand,body);}
  @Patch('deliveries/:id') publication(@Param('brand') brand:string,@Param('id') id:string,@Body() body:unknown){return this.service.publication(brand,id,body);}
  @Post('metrics') metric(@Param('brand') brand:string,@Body() body:unknown){return this.service.metric(brand,body);}
  @Post('tasks') task(@Param('brand') brand:string,@Body() body:unknown){return this.service.task(brand,body);}
  @Post('tasks/:id/done') done(@Param('brand') brand:string,@Param('id') id:string){return this.service.taskDone(brand,id);}
  @Patch('events/:id') eventStatus(@Param('brand') brand:string,@Param('id') id:string,@Body() body:unknown){return this.service.eventStatus(brand,id,body);}
  @Patch('settings') settings(@Param('brand') brand:string,@Body() body:unknown){return this.service.settings(brand,body);}
}
// Public reads are restricted to explicitly released website articles. Event intake uses its own brand secret.
@Controller('corporate-content/:brand')
export class CorporateContentController {
  constructor(private readonly service:CorporateOperationsService){}
  @Get('blogs') @Header('Cache-Control','no-store') list(@Param('brand') brand:string,@Query('page') page?:string,@Query('limit') limit?:string){return this.service.publicBlogs(brand,undefined,page,limit);}
  @Get('blogs/:slug/cover') @Header('Cache-Control','no-store') @Redirect(undefined,302) cover(@Param('brand') brand:string,@Param('slug') slug:string){return this.service.publicCover(brand,slug);}
  @Get('blogs/:slug') @Header('Cache-Control','no-store') article(@Param('brand') brand:string,@Param('slug') slug:string){return this.service.publicBlogs(brand,slug);}
  @Post('events') event(@Param('brand') brand:string,@Headers('x-brand-event-token') token:string|undefined,@Body() body:unknown){return this.service.event(brand,token,body);}
}
