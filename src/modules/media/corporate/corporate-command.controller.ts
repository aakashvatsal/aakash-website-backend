import { Controller, Get, Header, Param, UseGuards } from '@nestjs/common';
import { HsakaaOwnerSessionGuard } from '../../../hsakaa/guards/hsakaa-owner-session.guard';
import { CorporateCommandService } from './corporate-command.service';
@UseGuards(HsakaaOwnerSessionGuard)
@Controller('media/studio/brands/:brand/operations/command')
export class CorporateCommandController {
 constructor(private readonly service:CorporateCommandService){}
 @Get() @Header('Cache-Control','no-store') overview(@Param('brand') brand:string){return this.service.overview(brand);}
}
