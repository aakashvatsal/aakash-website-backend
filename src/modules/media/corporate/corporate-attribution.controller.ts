import { Body, Controller, Get, Header, Headers, Param, Post, UseGuards } from '@nestjs/common';
import { HsakaaOwnerSessionGuard } from '../../../hsakaa/guards/hsakaa-owner-session.guard';
import { CorporateAttributionService } from './corporate-attribution.service';

@UseGuards(HsakaaOwnerSessionGuard)
@Controller('media/studio/brands/:brand/operations/attribution')
export class CorporateAttributionController {
  constructor(private readonly service:CorporateAttributionService){}
  @Get() @Header('Cache-Control','no-store') overview(@Param('brand') brand:string){return this.service.overview(brand);}
}
@Controller('corporate-content/:brand/attribution')
export class CorporateAttributionIntakeController {
  constructor(private readonly service:CorporateAttributionService){}
  @Post('events') ingest(@Param('brand') brand:string,@Headers('x-brand-attribution-token') secret:string|undefined,@Body() body:unknown){return this.service.ingest(brand,secret,body);}
}
