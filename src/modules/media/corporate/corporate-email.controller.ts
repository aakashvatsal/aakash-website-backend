import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { HsakaaOwnerSessionGuard } from '../../../hsakaa/guards/hsakaa-owner-session.guard';
import { CorporateEmailService } from './corporate-email.service';
@UseGuards(HsakaaOwnerSessionGuard)
@Controller('media/studio/brands/:brand/operations/email')
export class CorporateEmailController {
 constructor(private readonly service:CorporateEmailService){}
 @Get() overview(@Param('brand') brand:string){return this.service.overview(brand);}
 @Post(':id/send') send(@Param('brand') brand:string,@Param('id') id:string,@Body() body:unknown){return this.service.send(brand,id,body);}
 @Post(':id/refresh') refresh(@Param('brand') brand:string,@Param('id') id:string){return this.service.refresh(brand,id);}
 @Post(':id/metrics') metrics(@Param('brand') brand:string,@Param('id') id:string){return this.service.metrics(brand,id);}
}
