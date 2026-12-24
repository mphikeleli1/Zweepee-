import { CoreError } from "../core/index.js";

const tokenPattern=/^[A-Za-z0-9_-]{1,100}$/;
const firstText=(...values)=>values.find(value=>typeof value==="string"&&value.trim())?.trim()??"";
const cleanText=value=>String(value??"").replace(/<[^>]*>/g," ").replace(/&nbsp;/gi," ")
  .replace(/&amp;/gi,"&").replace(/&#39;/g,"'").replace(/&quot;/gi,'"')
  .replace(/\s+/g," ").trim();
const tokens=value=>String(value??"").toLowerCase().normalize("NFKD")
  .replace(/[^a-z0-9]+/g," ").trim().split(/\s+/).filter(token=>token.length>1);
function safeJobUrl(value,type) {
  try {
    const url=new URL(value);
    if(url.protocol!=="https:")return null;
    const host=url.hostname.toLowerCase();
    const allowed=type==="GREENHOUSE"
      ?host==="boards.greenhouse.io"||host==="job-boards.greenhouse.io"||host.endsWith(".greenhouse.io")
      :host==="jobs.lever.co"||host==="jobs.eu.lever.co";
    return allowed?url.toString():null;
  } catch {return null;}
}
function normalizeGreenhouse(job,source) {
  const url=safeJobUrl(job.absolute_url,"GREENHOUSE");
  if(!url||!job.id||!job.title)return null;
  return {id:"GREENHOUSE:"+source.company+":"+String(job.id),providerJobId:String(job.id),title:cleanText(job.title),company:source.company,
    location:cleanText(job.location?.name),description:cleanText(job.content).slice(0,1200),
    url,updatedAt:job.updated_at??null,sourceType:"GREENHOUSE"};
}
function normalizeLever(job,source) {
  const url=safeJobUrl(job.hostedUrl,"LEVER");
  if(!url||!job.id||!job.text)return null;
  return {id:"LEVER:"+source.company+":"+String(job.id),providerJobId:String(job.id),title:cleanText(job.text),company:source.company,
    location:cleanText(job.categories?.location),description:cleanText(job.descriptionPlain??job.description).slice(0,1200),
    url,updatedAt:job.createdAt?new Date(job.createdAt).toISOString():null,sourceType:"LEVER"};
}
function scoreJob(job,roleTokens,location) {
  const title=tokens(job.title),body=tokens(job.description);
  const roleHits=roleTokens.filter(token=>title.includes(token)||body.includes(token)).length;
  if(!roleHits)return -1;
  if(location) {
    const wanted=tokens(location),actual=tokens(job.location);
    if(!wanted.length||!actual.length||!wanted.some(token=>actual.includes(token)))return -1;
  }
  return roleHits*10+roleTokens.filter(token=>title.includes(token)).length*4;
}
async function fetchJson(fetchImpl,url) {
  const response=await fetchImpl(url,{method:"GET",headers:{accept:"application/json"},
    redirect:"manual",signal:AbortSignal.timeout(10000)});
  if(response.status>=300&&response.status<400)throw new CoreError("JOB_SOURCE_REDIRECT_REJECTED");
  if(!response.ok)throw new CoreError("JOB_SOURCE_HTTP_ERROR");
  const length=Number(response.headers.get("content-length")||0);
  if(length>5*1024*1024)throw new CoreError("JOB_SOURCE_RESPONSE_TOO_LARGE");
  return response.json();
}
export function createJobBoardSearchAdapter({fetchImpl=fetch,clock=()=>Date.now()}={}) {
  return {
    providerKey:"sa-job-board-search",
    supports(capability,action){return capability==="EMPLOYMENT"&&action==="SEARCH";},
    async read({request,configuration={}}) {
      const entities=request?.entities??{};
      const role=firstText(entities.role,entities.jobTitle,entities.job_title,entities.position);
      const location=firstText(entities.location,entities.city,entities.province,entities.region);
      if(!role)throw new CoreError("JOB_SEARCH_ROLE_REQUIRED");
      if(!location)throw new CoreError("JOB_SEARCH_LOCATION_REQUIRED");
      const sources=Array.isArray(configuration.sources)?configuration.sources:[];
      if(!sources.length)return {summary:"No employer job-board sources are configured yet. I have not searched or invented vacancies.",
        results:[],sourceEvidence:{checkedAt:new Date(clock()).toISOString(),checkedSources:0,failedSources:0}};
      if(sources.length>50)throw new CoreError("JOB_SOURCE_CONFIGURATION_TOO_LARGE");
      const jobs=[],failures=[];
      for(const source of sources) {
        if(!source||!["GREENHOUSE","LEVER"].includes(source.type)||
          typeof source.company!=="string"||!source.company.trim()) {
          failures.push("INVALID_SOURCE_CONFIGURATION");continue;
        }
        let url;
        if(source.type==="GREENHOUSE"&&typeof source.boardToken==="string"&&tokenPattern.test(source.boardToken))
          url="https://boards-api.greenhouse.io/v1/boards/"+encodeURIComponent(source.boardToken)+"/jobs?content=true";
        else if(source.type==="LEVER"&&typeof source.site==="string"&&tokenPattern.test(source.site))
          url="https://api.lever.co/v0/postings/"+encodeURIComponent(source.site)+"?mode=json&limit=100";
        else {failures.push("INVALID_SOURCE_CONFIGURATION");continue;}
        try {
          const data=await fetchJson(fetchImpl,url);
          const records=source.type==="GREENHOUSE"?(data?.jobs??[]):(Array.isArray(data)?data:[]);
          for(const record of records) {
            const job=source.type==="GREENHOUSE"?normalizeGreenhouse(record,source):normalizeLever(record,source);
            if(job)jobs.push(job);
          }
        } catch {failures.push(source.company);}
      }
      const roleTokens=tokens(role);
      const matches=jobs.map(job=>({...job,score:scoreJob(job,roleTokens,location)}))
        .filter(job=>job.score>=0).sort((a,b)=>b.score-a.score).slice(0,10)
        .map(({score,...job},index)=>({...job,displayIndex:index+1}));
      const checkedAt=new Date(clock()).toISOString();
      const summary=matches.length
        ?["I found these matching vacancies in connected employer job boards (checked "+checkedAt+"):",...matches.map((job,index)=>
          (index+1)+". "+job.title+" — "+job.company+" — "+(job.location||"Location not stated")+"\n"+job.url),
          failures.length?"Some configured employer feeds could not be reached.":""
        ].filter(Boolean).join("\n")
        :"I found no matching vacancies in the connected employer feeds. This does not mean no vacancies exist elsewhere."+
          (failures.length?" Some configured feeds could not be reached.":"");
      return {summary,results:matches,sourceEvidence:{checkedAt,checkedSources:sources.length-failures.length,
        failedSources:failures.length,sourceNames:sources.filter(source=>!failures.includes(source.company)).map(source=>source.company)}};
    }
  };
}
