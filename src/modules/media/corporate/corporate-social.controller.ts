import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { HsakaaOwnerSessionGuard } from '../../../hsakaa/guards/hsakaa-owner-session.guard';
import { CorporateSocialService } from './corporate-social.service';
@UseGuards(HsakaaOwnerSessionGuard)
@Controller('media/studio/brands/:brand/operations/social')
export class CorporateSocialController {
  constructor(private readonly service:CorporateSocialService){}
  @Get() overview(@Param('brand') brand:string){return this.service.overview(brand);}
  @Get('history') history(@Param('brand') brand:string){return this.service.historyOverview(brand);}
  @Post('history/import') importHistory(@Param('brand') brand:string,@Body() body:unknown){return this.service.importHistory(brand,body);}
  @Get('analytics') analytics(@Param('brand') brand:string){return this.service.analyticsOverview(brand);}
  @Post('analytics/sync') syncAnalytics(@Param('brand') brand:string){return this.service.syncAllAnalytics(brand);}
  @Post(':id/send') send(@Param('brand') brand:string,@Param('id') id:string,@Body() body:unknown){return this.service.send(brand,id,body);}
  @Post(':id/refresh') refresh(@Param('brand') brand:string,@Param('id') id:string){return this.service.refresh(brand,id);}
}
