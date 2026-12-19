/**
 * Consume one exact approval control and schedule only its original task/event.
 * Plain text confirmations and unrelated button IDs are never accepted here.
 */
export async function handleCore3ApprovalButton({event,claims,senderLocks,store,scheduler}) {
  if (event?.message?.kind!=="BUTTON" ||
      typeof event.message.button?.id!=="string" ||
      !/^mrai:approve:[0-9a-f-]{36}$/.test(event.message.button.id)) {
    return {handled:false};
  }
  await claims.assertOwned(event);
  await senderLocks.assertOwned(event);
  const approval=await store.consumeApprovalFromButton({
    provider:event.provider,eventId:event.eventId,actorId:event.actorId,
    buttonId:event.message.button.id
  });
  await senderLocks.assertOwned(event);
  const scheduled=await scheduler.advance({
    limit:25,actorId:event.actorId,provider:approval.provider,eventId:approval.eventId,
    assertOwned:()=>senderLocks.assertOwned(event)
  });
  return {
    handled:true,
    approval:{status:approval.status,duplicate:approval.duplicate===true},
    scheduled
  };
}
