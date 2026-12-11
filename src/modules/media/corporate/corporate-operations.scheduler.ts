import { Injectable } from '@nestjs/common';
import { Cron, Interval } from '@nestjs/schedule';
import { CorporateOperationsService } from './corporate-operations.service';
@Injectable()
export class CorporateOperationsScheduler {
  constructor(private readonly operations:CorporateOperationsService){}
  @Interval(15000)
  async carousels(){await this.operations.runCarouselWorker();}
  @Interval(10000)
  async videos(){await this.operations.runVideoWorker();}
  @Cron('0 0 5 * * *',{timeZone:'Asia/Kolkata'})
  async research(){await this.operations.runResearch();}
  @Cron('0 20 5 * * *',{timeZone:'Asia/Kolkata'})
  async daily(){if(process.env.HSAKAA_CORPORATE_AUTOMATION_ENABLED==='true')await this.operations.runDaily();}
}
