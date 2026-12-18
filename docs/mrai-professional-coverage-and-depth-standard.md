# mrAI Professional Coverage and Depth Standard

Status: implementation standard and assessment contract. It is not a claim that all professions, tools, integrations or workflows are production-ready.

## Product objective

mrAI should cover most professions and specialisations with unusual operational depth. The goal is to become indispensable through reliable work continuity, excellent domain fit, useful first-party tools and trustworthy coordination—not lock-in, inflated claims or generic chat.

The professional experience remains natural language. A person describes the outcome; mrAI identifies the relevant professional context, asks only material questions, proposes a tailored workspace and coordinates validated work. The user should not need to learn internal product names or rigid command syntax.

## The six mandatory layers

Every profession and specialisation is assessed against all six layers. A profile is not considered deeply covered merely because its name appears in a catalogue.

### 1. Profession coverage

Maintain a versioned, searchable taxonomy of professional families, professions, sub-professions and specialisations. Include employed practitioners, independent professionals, small practices, firms, teams, departments, institutions and field-based work.

The taxonomy must be broad and continually reviewed. At minimum, coverage planning must account for:

- Health and care: medicine and medical specialties, nursing, midwifery, dentistry, pharmacy, veterinary medicine, allied health, rehabilitation, psychology, psychiatry, public health, laboratory and diagnostic services, health administration.
- Natural and physical sciences: biology, microbiology, virology, genetics, chemistry, physics, astronomy, earth science, geology, geophysics, oceanography, ecology, climate science, materials science and laboratory sciences.
- Engineering and technology: civil, structural, mechanical, electrical, electronic, chemical, industrial, mining, metallurgical, biomedical, environmental, agricultural, aerospace, automotive, software, systems, telecommunications, robotics and automation.
- Built environment and infrastructure: architecture, quantity surveying, land surveying, town and regional planning, construction management, property, facilities, asset management and specialist trades.
- Business and finance: accounting, bookkeeping, audit, tax administration, treasury operations, actuarial work, economics, banking operations, insurance administration, procurement, supply chain, operations, entrepreneurship and management.
- Law, governance and public administration: legal practice administration, compliance operations, governance, policy, public service, municipal operations, programme administration and regulatory submission tracking.
- Education and research: early childhood, school education, vocational training, higher education, academic administration, research management, librarianship, scientific research and institutional operations.
- People and organisations: human resources, industrial/organisational psychology, learning and development, occupational health administration, organisational development and change management.
- Digital, creative and communications: IT operations, cybersecurity administration, data science, analytics, product management, design, architecture, marketing, advertising, journalism, publishing, film, audio and media production.
- Agriculture, food and natural resources: agronomy, horticulture, animal science, forestry, fisheries, food science, food production, conservation, mining and mineral processing.
- Logistics and service operations: transport, fleet, aviation ground operations, maritime operations, warehousing, hospitality, tourism, retail, automotive workshops, cleaning, security, funeral services and field services.
- Social, community and specialist services: social work administration, community development, NGO programme delivery, counselling practice administration, sport and recreation operations, event management and cultural institutions.

This is a coverage-planning taxonomy, not a claim that every listed specialisation already has a dedicated pack.

### 2. Specialisation depth

Each specialisation must define its own:
- specialist focus areas and terminology;
- lifecycle stages and work sequences;
- records, fields, evidence and provenance;
- dependencies, hand-offs, review points and exception types;
- deliverables and acceptance evidence;
- relevant capability domains and specialist-tool candidates;
- professional, ethical, privacy, safety and statutory boundaries;
- human roles responsible for decisions and sign-off.

A generic profile with a renamed title does not count as specialist depth. A new specialisation must have materially distinct workflows and records, and tests must prove the difference.

Unknown or mismatched specialisations fail closed. mrAI must say when it only has general-profile support rather than inventing specialist methods.

### 3. Professional operating workspace

A professional workspace should be assembled from shared platform foundations and specialist configuration, not a disconnected application per profession.

Depending on the work, it may include:
- practice, client, patient, case, matter, asset, site, sample, product, project or engagement registers;
- work queues, assignments, calendars, dependencies, milestones and handovers;
- document and evidence registers, version history and review comments;
- quality, issue, risk, assumption, decision and change registers;
- billing and operational administration where supported;
- reporting, dashboards, audit history and controlled exports.

The workspace must adapt to solo practice, small practice, consultancy, plant, field team, department and multi-organisation programme. It must preserve source records and distinguish reported, prepared, reviewed, approved, submitted, acknowledged, paid and verified states.

### 4. Real working tools

Build mrAI-owned tools when they are a core workflow, a South African last-mile differentiator or can be delivered more simply and reliably in-house. Integrate established specialist systems when they provide proprietary formats, certified calculations, hardware support, authoritative records or specialist functionality that mrAI should not recreate.

Every tool recommendation must be labelled separately from:
- provider discovered;
- connection available;
- user selected;
- permissions granted;
- adapter implemented;
- adapter tested;
- production enabled;
- external outcome verified.

A catalogue entry is not an integration. A connection is not permission for every operation. Users choose each service and scope independently and may add or revoke access later.

### 5. Team and organisation management

Support the real structures in which professionals work: assistants, administrators, bookkeepers, technicians, junior practitioners, supervisors, partners, managers, clients, suppliers, departments, institutions and multidisciplinary teams.

Every operation must enforce actor, organisation, workspace, project, resource, purpose and action scope. Delegation is not blanket access. Administrative staff must not automatically receive clinical, legal, assessment, personnel, student, research-participant or commercially restricted records. Revocation must take effect. High-impact actions may require separation of duties or dual approval.

Team coordination may be broad; confidential information and professional decisions remain narrowly controlled.

### 6. Continuous adaptation

The workspace must adapt to:
- profession and specialisation;
- experience level and supervision needs;
- project or practice complexity and lifecycle phase;
- objectives, deliverables and acceptance criteria;
- user-supplied standards references, constraints and jurisdiction context;
- disciplines, team structure, stakeholders and operating model;
- changes in scope, evidence, risks, decisions and external dependencies.

Adaptation must preserve approved baselines, prior records and provenance. It may propose changes and show impacts, but must not silently change approved scope, grant access, rewrite history or perform consequential actions. User-supplied standards and jurisdiction metadata are references until verified by an authoritative source and qualified reviewer.

## Quality benchmark and release gate

Every profession/specialisation receives a six-layer assessment. The assessment must report evidence and gaps per layer; it must not collapse unlike dimensions into a misleading single score.

Minimum evidence before a specialisation can be labelled deeply configured:
1. A canonical profession profile and clear taxonomy placement.
2. At least one distinct specialist depth pack with meaningful workflow stages and typed records.
3. A workspace blueprint with data classes, role assumptions and review boundaries.
4. A documented tool strategy that distinguishes owned functionality from optional third-party recommendations.
5. Team/practice models and an explicit access-control design review.
6. A passing adaptation probe for experience, complexity and structured project context.
7. Tests for normal use, malformed input, unsupported specialisation, interruption, permission denial, version conflicts and recovery where applicable.
8. Human review of domain accuracy, privacy, safety and professional boundaries.

Minimum evidence before any tool or workflow is labelled production available:
- deterministic typed adapter and authoritative persistence;
- user-selected provider connection and least-privilege scopes where applicable;
- actor/resource-scoped permissions and action-specific approvals;
- idempotency, concurrency, retries, interruption, recovery and reconciliation;
- audit evidence and authoritative provider receipts where external actions occur;
- export, retention and deletion behaviour;
- security, privacy, accessibility and realistic user testing;
- passing CI and explicit release approval.

## South African and global operating context

South African workflows should be prioritised where they create local value: local business administration, public-service navigation, professional registrations and institutions, local terminology, local supplier/customer processes, and locally relevant document and reporting practices. Jurisdictional requirements must be sourced, dated, reviewed and applied only through approved deterministic policy or qualified human review. Do not assume one country’s rules apply globally.

## Safety and professional accountability

mrAI coordinates work and manages records. It does not replace a qualified professional or authority. It must not provide medical, legal, financial, psychological, engineering, safety, tax, audit or other regulated professional advice, nor certify technical or statutory outcomes.

In health and mental-health settings, mrAI may coordinate practice administration and controlled records but must not diagnose, triage, prescribe, interpret clinical results or make treatment decisions. In engineering, construction and manufacturing, it may coordinate records and approvals but must not invent calculations, issue safety-critical instructions, operate machinery, change process controls or certify designs/products. Similar boundaries apply to every regulated profession.

## Current implementation truth

The professional coverage assessment module provides a read-only six-layer assessment of registered profiles. It explicitly labels tool metadata as recommendations rather than connected integrations and team/practice metadata as distinct from verified organisation authority. Its output is an assessment, not a production-readiness claim.

The existing operating profiles and specialist depth packs are a growing foundation. They are not proof that all professions are covered, that all listed workflows are executable, that specialist tools are connected, or that the production Worker is running the professional operating system.

The catalogue must expand through measured domain research, specialist review, differentiated workflows, tests and release gates—not by adding names alone.


## Manufacturing specialisation expansion (18 Dec 2026)

The manufacturing operating profile now has dedicated specialist packs for eight additional sectors:
- semiconductor fabrication and cleanroom operations;
- automotive manufacturing and assembly;
- aerospace manufacturing and maintenance traceability;
- steelmaking, foundry and metallurgy;
- plastics, polymers and injection moulding;
- textile, apparel and cut-make-trim production;
- additive manufacturing and industrial 3D-print production;
- chemical and continuous-process manufacturing.

These packs distinguish sector-specific product/lot genealogy, configuration and revision control, process-stage records, supplier and material traceability, inspection evidence, nonconformance/change control, and release dossiers. They are workflow/record blueprints, not machine-control integrations, process recipes, engineering certification or quality release authority. Qualified production, engineering, safety and quality personnel remain accountable for operational decisions.


## Accounting and finance operations expansion (18 Dec 2026)

Five specialist workflows extend the accounting and chartered-accountancy profiles:
- tax compliance administration and filing coordination;
- payroll operations and employee-pay administration;
- management accounting and performance reporting;
- forensic accounting and investigation case administration;
- insolvency, business rescue and restructuring case administration.

These are operational workflow blueprints: obligation calendars, evidence intake, reconciliations, review queues, case records, custody history, approvals, authoritative receipts and controlled reporting. They do not provide tax, legal, financial, investment, employment or insolvency advice; they do not make statutory determinations, approve payroll or payments, issue audit opinions, or decide creditor claims and distributions.
