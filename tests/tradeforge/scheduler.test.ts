import {describe,it,expect,vi} from "vitest";
import {cronAuthorized,schedulerConnection,runScheduledBriefing,sqlFor} from "../../lib/tradeforge/scheduler";
import {evidenceCandidates,londonDay,type WorkEvidence} from "../../lib/tradeforge/proactive-rules";
const id="aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",other="aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeef";
const date="2027-01-01T06:30:00.000Z";
const evidence:WorkEvidence={tool:"get_invoices",retrievedAt:date,rows:[{invoice:"WR-I-TEST",job:"WR-J-TEST",status:"Sent",due:"2026-12-01",balancePence:10000}]};
describe("unattended Trade Forge scheduler",()=>{
 it("requires the production cron secret and rejects short or wrong credentials",()=>{
  const secret="test-only-32-character-secret-123";
  const request=(value:string)=>new Request("https://example.test",{headers:{authorization:value}});
  expect(cronAuthorized(request("Bearer "+secret),secret)).toBe(true);
  expect(cronAuthorized(request("Bearer "+secret+"x"),secret)).toBe(false);
  expect(cronAuthorized(request("Bearer short"),"short")).toBe(false);
  expect(cronAuthorized(request(""),undefined)).toBe(false);
 });
 it("accepts only the scheduler-specific Neon role, host and database",()=>{
  expect(schedulerConnection("postgresql://tf_scheduler_v1:test@ep-test.eu-west-2.aws.neon.tech/tradeforge?sslmode=require")).toBeTruthy();
  expect(schedulerConnection("postgresql://tradeforge_owner:test@ep-test.eu-west-2.aws.neon.tech/tradeforge?sslmode=require")).toBeNull();
  expect(schedulerConnection("postgresql://tf_scheduler_v1:test@evil.example/tradeforge?sslmode=require")).toBeNull();
 });
 it("reads once per role even for several opted-in accounts and only creates pending task proposals",async()=>{
  const read=vi.fn().mockResolvedValue(evidence),sql=vi.fn()
    .mockResolvedValueOnce([{claim:id,recipe:"finance"},{claim:other,recipe:"finance"}])
    .mockResolvedValue([{found:"1",queued:"1",finished:"t"}]);
  expect(await runScheduledBriefing(sql,read)).toEqual({claimed:2,finished:2,failed:0,queued:2});
  expect(read).toHaveBeenCalledTimes(1);
  for(const args of sql.mock.calls.slice(1)){expect(args[0]).toContain("tradeforge_scheduler.finish_daily");expect(JSON.parse(args[1][2])[0]).toMatchObject({key:"invoice-followup:WR-I-TEST",payload:{kind:"task",job_ref:"WR-J-TEST"}});}
 });
 it("does not read any business records when no owner has opted in",async()=>{
  const read=vi.fn(),sql=vi.fn().mockResolvedValueOnce([]);
  expect(await runScheduledBriefing(sql,read)).toEqual({claimed:0,finished:0,failed:0,queued:0});expect(read).not.toHaveBeenCalled();
 });
 it("records isolated read failures without creating proposals",async()=>{
  const read=vi.fn().mockRejectedValue(Error("unavailable")),sql=vi.fn().mockResolvedValueOnce([{claim:id,recipe:"finance"}]).mockResolvedValue([{found:"0",queued:"0",finished:"t"}]);
  expect(await runScheduledBriefing(sql,read)).toEqual({claimed:1,finished:0,failed:1,queued:0});
  expect(sql.mock.calls[1][1]).toEqual([id,"finance","[]","false"]);
 });
 it("supports both invoice reference formats and local calendar day",()=>{
  expect(evidenceCandidates("finance",evidence)[0].key).toBe("invoice-followup:WR-I-TEST");
  expect(evidenceCandidates("finance",{...evidence,rows:[{...evidence.rows[0],invoice:"WR-INV-TEST"}]})[0].key).toBe("invoice-followup:WR-INV-TEST");
  expect(londonDay(new Date("2027-07-01T23:30:00Z"))).toBe("2027-07-02");
 });
 it("uses the limited database connection only on its verified Neon host",async()=>{
  const c=schedulerConnection("postgresql://tf_scheduler_v1:test@ep-test.eu-west-2.aws.neon.tech/tradeforge?sslmode=require")!;
  const fetcher=vi.fn(async(_url:unknown,_options?:RequestInit)=>Response.json({rows:[]}));
  expect(await sqlFor(c,fetcher as typeof fetch)("SELECT claim,recipe FROM tradeforge_scheduler.claim_daily()",[])).toEqual([]);
  expect(fetcher.mock.calls[0][0]).toBe("https://ep-test.eu-west-2.aws.neon.tech/sql");
 });
});
