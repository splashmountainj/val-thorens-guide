// The Open-Meteo request, and the answer in the form the page needs. The server and the online copy both use this file.
export const url='https://api.open-meteo.com/v1/forecast?latitude=45.29774&longitude=6.58068&elevation=2300&hourly=temperature_2m,wind_speed_10m,precipitation,weather_code,snowfall,is_day&daily=weather_code,temperature_2m_max,temperature_2m_min,sunshine_duration,snowfall_sum&forecast_hours=12&forecast_days=16&timezone=Europe%2FParis&timeformat=unixtime'
export function shape(x,fetched_ms,now=Date.now()){
 const d=x.daily,h=x.hourly
 const daily=d.time.map((t,i)=>({t:t*1000,code:d.weather_code[i],high:d.temperature_2m_max[i],low:d.temperature_2m_min[i],sun:d.sunshine_duration?.[i],snow:d.snowfall_sum[i]})).filter(x=>[x.code,x.high,x.low,x.snow].every(Number.isFinite))
 const forecast=h.time.map((t,i)=>({fetched_ms,valid_ms:t*1000,temp_c:h.temperature_2m[i],wind_kmh:h.wind_speed_10m[i],code:h.weather_code?.[i],snow:h.snowfall?.[i],day:h.is_day?.[i]})).filter(x=>x.valid_ms>now-36e5).slice(0,12)
 return {daily,weekly:daily.slice(0,7),forecast}
}
