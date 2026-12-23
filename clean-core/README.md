# mrAI Clean Core

This directory is the isolated replacement foundation. It is deliberately not imported by the legacy Worker and has no production bindings.

## Current scope

The first implementation slice establishes:
- one public Core ingress for free-form messages;
- strict interpretation-result validation;
- one actor-scoped task lifecycle;
- a repository contract that production persistence must implement;
- deterministic tests for clarification and task ownership.

The in-memory repository is test-only. It is not production storage. No WhatsApp webhook, provider execution or production deployment is claimed by this slice.

## Rules

- Do not import code from the legacy application.
- Do not add a second ingress or task coordinator.
- Do not call provider APIs from interpretation or task lifecycle modules.
- Do not treat AI output as trusted; validate it.
- Do not report a provider action as completed unless the execution layer later supplies verified evidence.
- Add production D1 persistence only with migrations and integration tests.
