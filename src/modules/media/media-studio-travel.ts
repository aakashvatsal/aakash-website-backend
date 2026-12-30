/** Owner-entered trip preferences. Only explicitly opted-in, broad content topics leave the owner workspace. */
export const TRAVEL_COMPANION_KINDS = ['partner','friends','family','colleagues','other','pets'] as const;
export const TRAVEL_MEDIA_PERMISSIONS = ['private','anonymous','consented'] as const;
export type TravelCompanionKind = typeof TRAVEL_COMPANION_KINDS[number];
export type TravelMediaPermission = typeof TRAVEL_MEDIA_PERMISSIONS[number];
export type TravelCompanion = {kind:TravelCompanionKind;count:number;media:TravelMediaPermission};
export type TravelStay = {
  city:string;region:string;country:string;publicPlace:string;lodging:string;
  startDate:string;endDate:string;researchAllowed:boolean;
};
export type PublicTravelLocation = Pick<TravelStay,'city'|'region'|'country'|'publicPlace'>;
export type PublicTravelCompanion = {kind:TravelCompanionKind;count:number;media:'anonymous'|'consented'};
export const totalTravellers=(companions:TravelCompanion[])=>1+companions.reduce((total,c)=>total+(c.kind==='pets'?0:c.count),0);
export function travelLocationLabel(location:PublicTravelLocation){return [location.publicPlace,location.city,location.region,location.country].filter(Boolean).join(', ');}
export function validateTravelDetails(input:{companions?:unknown;stays?:unknown},start:string,end:string,isDate:(v:unknown)=>v is string){
  const str=(value:unknown,label:string,max:number,required=false)=>{
    if(value===undefined&&!required)return '';
    if(typeof value!=='string'||value.trim().length>max||(required&&!value.trim()))throw new Error(label+' is invalid (maximum '+max+' characters).');
    return value.trim();
  };
  let companions:TravelCompanion[]|undefined;
  if(input.companions!==undefined){
    if(!Array.isArray(input.companions)||input.companions.length>TRAVEL_COMPANION_KINDS.length)throw new Error('Choose valid companion groups.');
    const kinds=new Set<TravelCompanionKind>();
    companions=input.companions.map(value=>{
      if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('Invalid companion group.');
      const v=value as Record<string,unknown>,kind=v.kind as TravelCompanionKind,media=v.media as TravelMediaPermission,count=v.count;
      if(!TRAVEL_COMPANION_KINDS.includes(kind)||kinds.has(kind)||!TRAVEL_MEDIA_PERMISSIONS.includes(media))throw new Error('Each companion group needs a unique category and a media permission.');
      if(typeof count!=='number'||!Number.isInteger(count)||count<1||count>100)throw new Error('Companion count must be a whole number from 1 to 100.');
      kinds.add(kind);return {kind,count,media};
    });
    if(totalTravellers(companions)>101)throw new Error('Maximum travel party size is 101 including you.');
  }
  let stays:TravelStay[]|undefined;
  if(input.stays!==undefined){
    if(!Array.isArray(input.stays)||input.stays.length>12)throw new Error('Add up to 12 stay locations.');
    stays=input.stays.map(value=>{
      if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('Invalid stay location.');
      const v=value as Record<string,unknown>;
      if(!isDate(v.startDate)||!isDate(v.endDate)||v.startDate<start||v.endDate>end||v.startDate>v.endDate)throw new Error('Stay dates must be within the trip dates.');
      if(typeof v.researchAllowed!=='boolean')throw new Error('Choose whether this city can be used for content research.');
      return {city:str(v.city,'City',100,true),region:str(v.region,'Region',100),country:str(v.country,'Country',100,true),publicPlace:str(v.publicPlace,'Public place',140),lodging:str(v.lodging,'Private lodging',200),startDate:v.startDate,endDate:v.endDate,researchAllowed:v.researchAllowed};
    }).sort((a,b)=>a.startDate.localeCompare(b.startDate)||a.city.localeCompare(b.city));
  }
  return {companions,stays};
}
