import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { HsakaaOwnerSessionGuard } from '../../hsakaa/guards/hsakaa-owner-session.guard';
import { WealthService } from './wealth.service';

@UseGuards(HsakaaOwnerSessionGuard)
@Controller('wealth/studio')
export class WealthController {
  constructor(private readonly wealth: WealthService) {}
  @Get() overview() { return this.wealth.overview(); }
  @Post('connect') connect(@Body() body: { accessToken?: string }) { return this.wealth.connect(body?.accessToken); }
  @Post('sync') sync() { return this.wealth.sync(); }
  @Post('research') research(@Body() body: { symbol?: string; refreshPeers?: boolean }) { return this.wealth.research(body?.symbol,body?.refreshPeers===true); }
  @Post('watchlist') watchlist(@Body() body: { symbols?: string[] }) { return this.wealth.saveWatchlist(body?.symbols); }
  @Post('discover') discover(@Body() body:{cachedOnly?:boolean}) { return this.wealth.discover(body?.cachedOnly===true); }
  @Post('universe') importUniverse(@Body() body:{csv?:string}) { return this.wealth.importUniverse(body?.csv); }
  @Post('allocation') allocation(@Body() body:{budget?:number}) { return this.wealth.allocation(body?.budget); }
  @Post('validation/record') recordValidationSignals() { return this.wealth.recordValidationSignals(); }
  @Get('validation/observations') validationObservations() { return this.wealth.validationObservations(); }
  @Post('validation/replay') replayValidation(@Body() body:unknown) { return this.wealth.replayValidation(body); }
  @Post('thesis') thesis(@Body() body:unknown) { return this.wealth.saveThesis(body); }
  @Post('scan') scan() { return this.wealth.scan(); }
}
