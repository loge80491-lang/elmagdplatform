export type NearbyCaptain = { id:string; availability?:string; verificationStatus?:string; lastLocation?:{lat:number;lng:number}; lastLocationAt?:{toMillis?:()=>number}; };
export const distanceKm = (a:{lat:number;lng:number}, b:{lat:number;lng:number}) => {
  const rad=(n:number)=>n*Math.PI/180, dLat=rad(b.lat-a.lat), dLng=rad(b.lng-a.lng);
  const h=Math.sin(dLat/2)**2+Math.cos(rad(a.lat))*Math.cos(rad(b.lat))*Math.sin(dLng/2)**2;
  return 6371*2*Math.atan2(Math.sqrt(h),Math.sqrt(1-h));
};
export const rankNearbyCaptains = (pickup:{lat:number;lng:number}, captains:NearbyCaptain[], now=Date.now(), radiusKm=15, maxCaptains=20) =>
  captains.filter(c=>c.availability==="online"&&c.verificationStatus==="verified"&&c.lastLocation
    &&Number.isFinite(c.lastLocation.lat)&&Number.isFinite(c.lastLocation.lng)
    &&c.lastLocationAt&&typeof c.lastLocationAt.toMillis==="function"
    &&now-c.lastLocationAt.toMillis()<=120000)
    .map(c=>({id:c.id,distanceKm:distanceKm(pickup,c.lastLocation!)}))
    .filter(c=>c.distanceKm<=radiusKm)
    .sort((a,b)=>a.distanceKm-b.distanceKm)
    .slice(0,maxCaptains);
