import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { HsakaaOwnerSessionGuard } from '../../../hsakaa/guards/hsakaa-owner-session.guard';
import { CorporateBrandService } from './corporate-brand.service';
@UseGuards(HsakaaOwnerSessionGuard)
@Controller('media/studio/brands')
export class CorporateBrandController {
  constructor(private readonly service:CorporateBrandService){}
  @Get(':brand') overview(@Param('brand') brand:string,@Query('start') start?:string){return this.service.overview(brand,start);}
  @Patch(':brand/profile') profile(@Param('brand') brand:string,@Body() body:unknown){return this.service.saveProfile(brand,body);}
  @Patch(':brand/editorial') editorial(@Param('brand') brand:string,@Body() body:unknown){return this.service.saveEditorial(brand,body);}
  @Post(':brand/generate') generate(@Param('brand') brand:string,@Body() body:{date?:unknown;replace?:unknown;slotId?:unknown;campaignId?:unknown}={}){return this.service.generate(brand,body?.date,body?.replace,body?.slotId,body?.campaignId);}
  @Post(':brand/revise') revise(@Param('brand') brand:string,@Body() body:{date?:unknown;slotId?:unknown;draftId?:unknown;expectedRevision?:unknown;mode?:unknown;draft?:unknown}={}){return this.service.generate(brand,body?.date,true,body?.slotId,undefined,{draftId:body?.draftId,expectedRevision:body?.expectedRevision,mode:body?.mode,draft:body?.draft});}
  @Post(':brand/approve') approve(@Param('brand') brand:string,@Body() body:{date?:unknown;draftId?:unknown;confirmed?:unknown;slotId?:unknown;override?:unknown;expectedRevision?:unknown}={}){return this.service.approve(brand,body?.date,body?.draftId,body?.confirmed,body?.slotId,body?.override,body?.expectedRevision);}
  @Get(':brand/archive') archive(@Param('brand') brand:string){return this.service.archive(brand);}
}
