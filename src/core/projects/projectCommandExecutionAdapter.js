/**
 * Deterministic project-command connector.
 *
 * Preparation is read-only and binds the exact typed command to the current
 * project version. Execution is reachable only through Core's single-use,
 * action/task/payload/preview-bound approval gateway. The project service then
 * independently checks current organisation grants and, for baseline/procurement
 * award commands, consumes its own project-specific approval.
 */
const ID = /^[A-Za-z0-9:_-]{1,128}$/;
const CORE_ACTION = 'project.command.apply';
const ALLOWED = new Set([
  'WORK_ITEM_CREATE','WORK_ITEM_STATUS_SET','WORK_ITEM_UPDATE',
  'WORK_ITEM_REVIEW_REQUEST','WORK_ITEM_REVIEW_DECIDE','DEPENDENCY_ADD',
  'RISK_CREATE','ASSUMPTION_RECORD','ASSUMPTION_STATUS_SET','ISSUE_CREATE',
  'DECISION_RECORD','CHANGE_PROPOSE','RESOURCE_ASSIGN','RESOURCE_ASSIGNMENT_RELEASE',
  'BUDGET_LINE_CREATE','COST_RECORD','SCHEDULE_BASELINE_SET','BUDGET_BASELINE_SET',
  'PROCUREMENT_REQUEST_CREATE','PROCUREMENT_BID_RECORD','PROCUREMENT_AWARD_PROPOSE',
  'PROJECT_ACTIVATE','PROJECT_PAUSE','PROJECT_RESUME','PROJECT_CLOSE','PROJECT_COMPLETE'
]);
const INTERNAL_APPROVAL = Object.freeze({
  SCHEDULE_BASELINE_SET: 'project.schedule.baseline',
  BUDGET_BASELINE_SET: 'project.budget.baseline',
  PROCUREMENT_AWARD_PROPOSE: 'project.procurement.award',
  PROJECT_COMPLETE: 'project.lifecycle.complete'
});

export class ProjectCommandExecutionAdapter {
  constructor({ projectService, now = () => Date.now() } = {}) {
    if (!projectService ||
        typeof projectService.readWorkQueue !== 'function' ||
        typeof projectService.applyCommand !== 'function' ||
        typeof projectService.readCommandStatus !== 'function' ||
        typeof projectService.issueApproval !== 'function' ||
        typeof now !== 'function') {
      throw new TypeError('A trusted project application service is required');
    }
    this.projectService = projectService;
    this.now = now;
  }

  async prepare(input = {}, context = {}) {
    const projectId = String(input.projectId || '');
    const command = input.command;
    if (!ID.test(projectId) || !command || typeof command !== 'object' ||
        Array.isArray(command) || !ALLOWED.has(command.type) ||
        typeof context.userId !== 'string' || !context.userId.trim() ||
        context.action !== CORE_ACTION) {
      throw new Error('PROJECT_COMMAND_INPUT_INVALID');
    }
    const commandId = crypto.randomUUID();
    const current = await this.projectService.readWorkQueue({
      actorId: context.userId, projectId
    });
    if (current?.ok !== true || !Number.isSafeInteger(current.project?.version)) {
      const error = new Error(current?.code || 'PROJECT_READ_BEFORE_WRITE_FAILED');
      error.code = current?.code || 'PROJECT_READ_BEFORE_WRITE_FAILED';
      throw error;
    }
    const boundCommand = { ...command, commandId, expectedVersion: current.project.version };
    if (boundCommand.type === 'SCHEDULE_BASELINE_SET' || boundCommand.type === 'BUDGET_BASELINE_SET') {
      boundCommand.baseline = { ...boundCommand.baseline, approvalRef: commandId };
    } else if (boundCommand.type === 'PROCUREMENT_AWARD_PROPOSE') {
      boundCommand.award = { ...boundCommand.award, approvalRef: commandId };
    } else if (boundCommand.type === 'PROJECT_COMPLETE') {
      boundCommand.approvalRef = commandId;
    }
    const timestamp = this.now();
    if (!Number.isSafeInteger(timestamp) || timestamp < 0) throw new Error('PROJECT_CLOCK_INVALID');
    return {
      preview: {
        provider: 'mrAI Core project service',
        action: 'Apply project command',
        projectId,
        projectName: current.project.name,
        currentVersion: current.project.version,
        commandType: boundCommand.type,
        command: boundCommand,
        notice: 'No project change has been made. This exact command will be applied only after your specific approval and a fresh authority/version check.'
      },
      operation: {
        kind: 'core.project_command',
        actorId: context.userId,
        projectId,
        command: boundCommand
      }
    };
  }

  async execute(operation, context = {}) {
    if (operation?.kind !== 'core.project_command' ||
        context.action !== CORE_ACTION ||
        operation.actorId !== context.userId ||
        !ID.test(operation.projectId || '') ||
        !ALLOWED.has(operation.command?.type) ||
        !ID.test(operation.command?.commandId || '') ||
        !Number.isSafeInteger(operation.command?.expectedVersion) ||
        (['SCHEDULE_BASELINE_SET', 'BUDGET_BASELINE_SET'].includes(operation.command.type) && operation.command.baseline?.approvalRef !== operation.command.commandId) ||
        (operation.command.type === 'PROCUREMENT_AWARD_PROPOSE' && operation.command.award?.approvalRef !== operation.command.commandId) ||
        (operation.command.type === 'PROJECT_COMPLETE' && operation.command.approvalRef !== operation.command.commandId)) {
      throw new Error('PROJECT_COMMAND_OPERATION_INVALID');
    }
    const action = INTERNAL_APPROVAL[operation.command.type];
    if (action) {
      const timestamp = this.now();
      const issued = await this.projectService.issueApproval({
        actorId: operation.actorId,
        projectId: operation.projectId,
        action,
        approvalRef: operation.command.commandId,
        command: operation.command,
        expiresAt: timestamp + 10 * 60 * 1000
      });
      if (issued?.ok !== true) {
        const error = new Error(issued?.code || 'PROJECT_APPROVAL_ISSUE_FAILED');
        error.code = issued?.code || 'PROJECT_APPROVAL_ISSUE_FAILED';
        throw error;
      }
    }
    const applied = await this.projectService.applyCommand({
      actorId: operation.actorId,
      projectId: operation.projectId,
      command: operation.command
    });
    if (applied?.ok !== true) {
      const error = new Error(applied?.code || 'PROJECT_COMMAND_APPLY_FAILED');
      error.code = applied?.code || 'PROJECT_COMMAND_APPLY_FAILED';
      throw error;
    }
    return {
      provider: 'core-project-command',
      projectId: operation.projectId,
      commandId: operation.command.commandId,
      commandType: operation.command.type,
      projectVersion: applied.project?.version || applied.event?.projectVersion || null,
      status: 'COMMAND_APPLIED'
    };
  }

  async verify(submission, context = {}) {
    if (context.action !== CORE_ACTION ||
        submission?.provider !== 'core-project-command' ||
        typeof submission.projectId !== 'string' ||
        typeof submission.commandId !== 'string' ||
        typeof submission.commandType !== 'string') {
      return { verified: false, evidence: { status: 'PROJECT_COMMAND_NOT_VERIFIED' } };
    }
    const result = await this.projectService.readCommandStatus({
      actorId: context.userId, projectId: submission.projectId,
      commandId: submission.commandId
    });
    const verified = result?.ok === true && result.applied === true &&
      result.event?.actorId === context.userId &&
      result.event?.type === submission.commandType &&
      result.event?.projectVersion === submission.projectVersion;
    return {
      verified,
      evidence: verified ? {
        status: 'PROJECT_COMMAND_APPLIED',
        projectId: submission.projectId,
        commandId: submission.commandId,
        commandType: submission.commandType,
        projectVersion: submission.projectVersion
      } : { status: 'PROJECT_COMMAND_NOT_VERIFIED' }
    };
  }
}
