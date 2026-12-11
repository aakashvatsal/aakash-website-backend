import { Body, Controller, Get, Header, Param, Post, Query, UseGuards } from '@nestjs/common';
import { HsakaaOwnerSessionGuard } from '../../../hsakaa/guards/hsakaa-owner-session.guard';
import { CorporateStrategyService } from './corporate-strategy.service';
@UseGuards(HsakaaOwnerSessionGuard)
@Controller('media/studio/brands/:brand/operations/strategy')
export class CorporateStrategyController{
 constructor(private readonly service:CorporateStrategyService){}
 @Get() @Header('Cache-Control','no-store') overview(@Param('brand') brand:string,@Query('period') period?:string,@Query('anchor') anchor?:string){return this.service.overview(brand,period,anchor);}
 @Post('goals') goal(@Param('brand') brand:string,@Body() body:unknown){return this.service.goal(brand,body);}
 @Post('competitors') competitor(@Param('brand') brand:string,@Body() body:unknown){return this.service.competitor(brand,body);}
 @Post('experiments') experiment(@Param('brand') brand:string,@Body() body:unknown){return this.service.experiment(brand,body);}
 @Post('experiments/:id/result') result(@Param('brand') brand:string,@Param('id') id:string,@Body() body:unknown){return this.service.result(brand,id,body);}
}
