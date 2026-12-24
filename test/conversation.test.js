import test from "node:test";
import assert from "node:assert/strict";
import { D1ConversationStore } from "../src/core/d1ConversationStore.js";

test("a protected task cannot be switched out of the active conversation",async()=>{
  let created=false;
  const tasks={
    async get(){return {id:"task-1",actorId:"actor-1",status:"READY_FOR_VALIDATION",stateVersion:3};},
    async create(){created=true;throw new Error("must not create a task");}
  };
  const store=new D1ConversationStore({prepare(){throw new Error("database must not be touched");}},tasks);
  await assert.rejects(
    store.startNewTask({actorId:"actor-1",identityId:"identity-1",expectedTaskId:"task-1",capability:"TRAVEL"}),
    error=>error.code==="CONVERSATION_TASK_NOT_PARKABLE"
  );
  assert.equal(created,false);
});
