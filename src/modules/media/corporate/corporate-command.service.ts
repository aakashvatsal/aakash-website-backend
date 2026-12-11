import { Injectable, NotFoundException } from '@nestjs/common';
import { CorporateBrandService } from './corporate-brand.service';
import { CorporateOperationsService } from './corporate-operations.service';
import { CorporateSocialService } from './corporate-social.service';
import { CorporateAttributionService } from './corporate-attribution.service';
import { isBrand, istDate } from './corporate-brand-policy';
import { commandPlan } from './corporate-command-policy';
@Injectable()
export class CorporateCommandService {
  constructor(private readonly brandService:CorporateBrandService,private readonly operations:CorporateOperationsService,private readonly social:CorporateSocialService,private readonly attribution:CorporateAttributionService){}
  async overview(brand:string){
    if(!isBrand(brand))throw new NotFoundException('Unknown corporate brand');
    const today=istDate(),end=new Date(Date.parse(`${today}T00:00:00Z`)+6*86400000).toISOString().slice(0,10);
    const [cal,ops,video,history,attribution]=await Promise.allSettled([this.brandService.overview(brand,today),this.operations.overview(brand),this.operations.videoOverview(brand),this.social.historyOverview(brand),this.attribution.overview(brand)] as const);
    const errors=[['Calendar',cal],['Operations',ops],['Video allowance',video],['Historical intelligence',history],['Attribution',attribution]] as const;
    const plan=commandPlan(cal.status==='fulfilled'?cal.value:null,ops.status==='fulfilled'?ops.value:null,today,end,process.env,brand);
    return {brandId:brand,today,end,asOf:new Date().toISOString(),...plan,unavailable:errors.filter(([,r])=>r.status==='rejected').map(([label])=>label),video:video.status==='fulfilled'?{enabled:video.value.enabled,storageConfigured:video.value.storageConfigured,used:video.value.used,limit:video.value.dailyLimit}:null,history:history.status==='fulfilled'?{configured:history.value.configured,posts:history.value.posts,withMeasurements:history.value.withMeasurements,cohorts:history.value.cohorts.length,learningEnabled:history.value.learningEnabled,limited:history.value.limited}:null,attribution:attribution.status==='fulfilled'?{configured:attribution.value.configured,events:attribution.value.events,total:attribution.value.total,matched:attribution.value.matched}:null};
  }
}
