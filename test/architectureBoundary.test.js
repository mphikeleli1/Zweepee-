import test from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const sourceRoot=fileURLToPath(new URL("../src/",import.meta.url));
async function sourceFiles(directory=sourceRoot) {
  const entries=await readdir(directory,{withFileTypes:true});
  const files=[];
  for(const entry of entries) {
    const full=path.join(directory,entry.name);
    if(entry.isDirectory())files.push(...await sourceFiles(full));
    else if(entry.isFile()&&entry.name.endsWith(".js"))files.push(full);
  }
  return files;
}

test("clean runtime contains no legacy execution engines or routing paths",async()=>{
  const forbidden=[
    "WhatsAppSessionEngine",
    "EmploymentJourneyEngine",
    "JobSeekerOnboardingEngine",
    "AgentExecutionEngine",
    "PersonalAgent",
    "EmploymentJourney",
    "JobSeekerOnboarding",
    "legacyRouter",
    "legacyFallback",
    "legacyInterpreter",
    "regexRouter",
    "commandRouter",
    "CVFlow",
    "menuRouter"
  ];
  const files=await sourceFiles();
  assert.ok(files.length>0,"runtime source tree must not be empty");
  const forbiddenPaths=new Set([
    "agents/personalAgent.js",
    "employment/journeyEngine.js",
    "employment/jobOnboarding.js",
    "lib/executionEngine.js",
    "core/adapters/employmentOnboardingJourney.js",
    "core/adapters/applicationPackJourney.js"
  ]);
  for(const file of files) {
    const relative=path.relative(sourceRoot,file).split(path.sep).join("/");
    assert.equal(forbiddenPaths.has(relative),false,
      `forbidden legacy runtime file found: ${relative}`);
    const source=await readFile(file,"utf8");
    for(const symbol of forbidden) {
      assert.equal(source.includes(symbol),false,
        `forbidden legacy symbol/path ${symbol} found in ${path.relative(sourceRoot,file)}`);
    }
  }
});

test("runtime modules import only local files inside the clean source tree",async()=>{
  const files=await sourceFiles();
  for(const file of files) {
    const source=await readFile(file,"utf8");
    assert.equal(/\bimport\s*\(/.test(source),false,
      `dynamic imports are not permitted in runtime module ${path.relative(sourceRoot,file)}`);
    const specifiers=[...source.matchAll(/\bfrom\s*["']([^"']+)["']|\bimport\s*["']([^"']+)["']/g)]
      .map(match=>match[1]??match[2]);
    for(const specifier of specifiers) {
      assert.ok(specifier.startsWith("./")||specifier.startsWith("../"),
        `non-local runtime dependency ${specifier} in ${path.relative(sourceRoot,file)}`);
      const resolved=path.resolve(path.dirname(file),specifier);
      assert.ok(resolved.startsWith(sourceRoot),`runtime import escapes clean source tree: ${specifier}`);
      await assert.doesNotReject(()=>stat(resolved),
        `runtime import does not resolve: ${specifier} from ${path.relative(sourceRoot,file)}`);
    }
  }
});

test("one WhatsApp ingress and one shared natural-language interpretation route are wired",async()=>{
  const worker=await readFile(path.join(sourceRoot,"worker.js"),"utf8");
  const core=await readFile(path.join(sourceRoot,"core","index.js"),"utf8");
  const gateway=await readFile(path.join(sourceRoot,"core","interpretationGateway.js"),"utf8");
  const transport=await readFile(path.join(sourceRoot,"transport","whatsappWebhook.js"),"utf8");
  assert.match(worker,/import\s*\{\s*CoreError,\s*routeInbound\s*\}\s*from\s*["']\.\/core\/index\.js["']/);
  assert.match(worker,/createInterpretationGateway/);
  assert.match(worker,/gateway\(\{event,task\}\)/);
  assert.match(worker,/handleWhatsAppWebhook/);
  assert.match(core,/event\.kind\s*===\s*"FREEFORM_TEXT"\s*\|\|\s*event\.kind\s*===\s*"VOICE_TRANSCRIPT"/);
  assert.match(core,/return ports\.interpret\(event\)/);
  assert.match(gateway,/model\.interpretStructured/);
  assert.match(transport,/routeInbound\(event,ports\.corePorts\)/);
});

test("approval issuance, approval consumption and execution require the active conversation task",async()=>{
  const approval=await readFile(new URL("../src/security/actionApprovalFlowStore.js",import.meta.url),"utf8");
  const execution=await readFile(new URL("../src/core/d1ExecutionStore.js",import.meta.url),"utf8");
  assert.match(approval,/JOIN mrai_channel_conversations c ON c\.identity_id=i\.identity_id[\s\S]*?c\.active_task_id=p\.task_id/);
  assert.match(approval,/c\.identity_id=\? AND c\.actor_id=\?[\s\S]*?c\.active_task_id=\?/);
  assert.match(execution,/mrai_channel_conversations c WHERE c\.identity_id=\? AND c\.actor_id=\? AND c\.active_task_id=\?/);
  assert.match(execution,/identity_id=\? AND status=\x27PENDING\x27/);
  assert.match(approval,/p\.identity_id=\?/);
});

test("new-task switching has a guarded rollback when encrypted interpretation cannot be committed",async()=>{
  const conversations=await readFile(new URL("../src/core/d1ConversationStore.js",import.meta.url),"utf8");
  const worker=await readFile(path.join(sourceRoot,"worker.js"),"utf8");
  assert.match(conversations,/state_version=1 AND interpretation_json IS NULL/);
  assert.match(conversations,/active_task_id=\?/);
  assert.match(worker,/rollbackNewTaskSwitch/);
  assert.match(worker,/Your previous request remains active/);
});

test("service-specific runtime branches require a registry-validated capability",async()=>{
  const worker=await readFile(path.join(sourceRoot,"worker.js"),"utf8");
  assert.match(worker,/validatedCapability==="EMPLOYMENT"[\s\S]*?requestedAction==="PREPARE_APPLICATION"/);
  assert.match(worker,/if\(!boundProposal\.missingInformation\.length&&validatedCapability&&/);
  assert.match(worker,/couldn't match that service request to an authorised capability/);
});

test("layer boundaries prevent authority inversion and cross-layer imports",async()=>{
  const files=await sourceFiles();
  const layers=new Set(["ai","core","providers","security","transport","vault"]);
  for(const file of files) {
    const relative=path.relative(sourceRoot,file).split(path.sep).join("/");
    const [layer]=relative.split("/");
    if(!layers.has(layer)||layer==="core")continue;
    const source=await readFile(file,"utf8");
    const imports=[...source.matchAll(/(?:from\s*|import\s*)["']([^"']+)["']/g)].map(match=>match[1]);
    for(const specifier of imports) {
      const resolved=path.resolve(path.dirname(file),specifier);
      const target=path.relative(sourceRoot,resolved).split(path.sep).join("/");
      const [targetLayer]=target.split("/");
      assert.ok(targetLayer==="core"||targetLayer===layer,
        `${relative} cannot import across authority boundary into ${target}`);
    }
  }
  const coreFiles=files.filter(file=>path.relative(sourceRoot,file).split(path.sep)[0]==="core");
  for(const file of coreFiles) {
    const source=await readFile(file,"utf8");
    const imports=[...source.matchAll(/(?:from\s*|import\s*)["']([^"']+)["']/g)].map(match=>match[1]);
    for(const specifier of imports) {
      const target=path.resolve(path.dirname(file),specifier);
      assert.equal(path.relative(sourceRoot,target).split(path.sep)[0],"core",
        `Core authority cannot depend on outer layer: ${path.relative(sourceRoot,file)} -> ${specifier}`);
    }
  }
});

test("provider execution is reachable only through the shared Core execution module",async()=>{
  const files=await sourceFiles();
  for(const file of files) {
    const relative=path.relative(sourceRoot,file).split(path.sep).join("/");
    const source=await readFile(file,"utf8");
    if(relative==="core/execution.js") {
      assert.match(source,/adapter\.execute\(/);
      continue;
    }
    assert.equal(/(?:adapter|provider)\.execute\s*\(/.test(source),false,
      `provider execution bypasses shared Core in ${relative}`);
  }
});
