/**
 * Deterministic South African job-seeker onboarding.
 * Collects only applicant-supplied facts and persists progress after every answer.
 */
const QUESTIONS = {
  AWAITING_INTENT: 'What kind of work are you looking for? You can describe a job, trade, industry or qualification in your own words.',
  AWAITING_CV: 'Before we build or update anything, do you already have a CV? Please answer yes or no.',
  AWAITING_CV_UPLOAD: 'Please upload your existing CV as a PDF, DOC or DOCX. I will keep the original and use it as the source for your job profile. If you do not want to upload it, reply SKIP.',
  AWAITING_CV_CONFIRMATION: 'I have received your document. Does it contain your CV? Reply CV to confirm, or OTHER if it is another document.',
  AWAITING_CV_PROFILE_CONFIRMATION: 'I extracted some details from your CV. Would you like me to add these details to your private job profile? Reply yes to add them, or no to attach the original CV only.',
  DRIVER_LICENSE_CODE: 'What driving licence code do you hold? For example Code 8, Code 10 or Code 14. If you do not have one, say skip.',
  DRIVER_PDP: 'Do you currently have a valid Professional Driving Permit (PDP)? Please answer yes or no.',
  GRAD_QUALIFICATION: 'What qualification or course should appear on your CV? Include its exact name, institution and dates if known. Options: completed / currently studying / started but did not complete / no qualification / skip. Example: BCom degree, University of Johannesburg, currently studying. You can also answer in your own words.',
  FIRST_TIME_EDUCATION: 'What is your highest school or college qualification? Include the year if you can.',
  FIRST_TIME_INTERESTS: 'What kind of work interests you? Have you done volunteering, school leadership, projects, sport or informal work?',
  FIRST_TIME_EVIDENCE: 'Outside formal employment, have you helped in a family business, sold or made things, cared for people, volunteered, organised activities, repaired or built things, helped in your community, or completed personal or school projects? You can answer yes or no, choose examples, or describe something else.',
  FIRST_TIME_EVIDENCE_DETAIL: 'Tell me about one example. What was the situation, what did you personally do, and who benefited or used the result? If you have no example yet, reply NONE.',
  TARGET_ROLE: 'Which specific job titles or roles should mrAI target for you? You can list more than one.',
  CONSTRAINT_WEEKENDS: 'Are you willing and able to work weekends or public holidays when a job requires it? Please answer yes, no or depends.',
  EXPERIENCE_SKILLS: 'Tell me about your work experience and practical skills. Include employers, roles and dates if you remember them. If you have never worked, say so.',
  EDUCATION: 'What is your highest completed school or college qualification? Include the exact name, institution and year if known. Options: National Senior Certificate (matric) / diploma / degree / trade certificate / still studying / did not complete / skip. You can also answer in your own words.',
  LANGUAGES: 'Which languages can you use comfortably at work? For example isiZulu, isiXhosa, Sesotho, Afrikaans or English.',
  EMAIL: 'What email address can employers use to contact you? Reply SKIP if you do not have one.',
  CONSTRAINT_LOCATION: 'Which town or suburb do you live in, and how would you travel to work? Do not send your full home address.',
  WORK_TYPE: 'What work arrangement are you looking for: permanent, fixed-term, contract, temporary, part-time, casual, internship, SETA learnership, apprenticeship, graduate programme, seasonal, freelance/gig work or any? You can answer in your own words.',
  AVAILABILITY: 'When could you start, and are there days, shifts or travel requirements you cannot manage? You can answer in your own words.',
  SALARY_EXPECTATION: 'What monthly pay range are you hoping for? You can say negotiable or prefer not to disclose.',
  EMPLOYMENT_CONTEXT: 'Which best describes your current work situation? For example: first job/no experience; student; recent graduate; apprentice or learnership candidate; informal work; self-employed; freelance or gig work; seasonal work; currently employed; retrenched; changing careers; returning after a break. You may choose more than one, explain in your own words or reply SKIP.',
  WORK_ELIGIBILITY: 'Are you currently eligible to work in South Africa? You can say South African citizen, permanent resident, valid work permit (include expiry only if you wish), need sponsorship, unsure or prefer not to say. You may reply SKIP.',
  WORK_MODE: 'What work setting would you consider: on-site, hybrid, remote, shift-based, rotational/rostered, or any? You can choose more than one or explain in your own words.',
  EMPLOYER_SCOPE: 'Which employer types would you consider: national or provincial government, municipality, public entity or state-owned company, private company, NGO/NPO, international employer, or any? You can choose more than one or reply in your own words.',
  WORK_ADJUSTMENTS: 'Would any practical workplace, interview or access arrangements help you take part in recruitment or do the job? You do not need to disclose a diagnosis or medical details. Describe only the adjustment you need, or reply NO or SKIP.',
  PROFESSIONAL_CREDENTIALS: 'Do you hold any relevant professional registrations, trade tests, licences, permits or certificates? For example SACE, ECSA, HPCSA, PSIRA, PrDP, trade test or equipment licences. List only what applies, or reply NONE or SKIP. These are recorded as candidate-declared, not independently verified.',
  EMPLOYMENT_MANDATE: 'May mrAI search for suitable jobs and prepare applications for your approval? You will approve EACH application separately before your CV is shared or an application is submitted. Reply YES or NO.',
  ACADEMIC_RESEARCH_PROFILE: 'Academic CV (1/11): Describe your research focus and doctoral thesis/dissertation. Include the exact title, institution, department, supervisor, completion year and a short summary if relevant. You may reply SKIP to omit details.',
  ACADEMIC_RESEARCH_EXPERIENCE: 'Academic CV (2/11): List research appointments, postdoctoral roles, fellowships, research projects, methods, specialist equipment, software and datasets. Include institutions, titles and dates where possible. Reply SKIP if none.',
  ACADEMIC_TEACHING: 'Academic CV (3/11): Describe teaching, lecturing, tutorials, curriculum design, assessment, student supervision and mentoring. Include course names, level, class sizes and dates where known. Reply SKIP if none.',
  ACADEMIC_PUBLICATIONS: 'Academic CV (4/11): List peer-reviewed journal articles with full citations and DOI/URL where available. Clearly label each as published, accepted/in press, submitted or under review. Never describe an unpublished paper as published. Reply SKIP if none.',
  ACADEMIC_BOOKS: 'Academic CV (5/11): List books, edited volumes and book chapters with full citations, publisher and year. Reply SKIP if none.',
  ACADEMIC_WORKS: 'Academic CV (6/11): List works in progress separately: manuscripts in preparation, submitted work, working papers, datasets, software, policy outputs or other research products. State the exact status. Reply SKIP if none.',
  ACADEMIC_FUNDING: 'Academic CV (7/11): List scholarships, fellowships, grants, awards and prizes. Include funder, award name, amount if relevant, year and your role as lead/co-investigator/recipient. Reply SKIP if none.',
  ACADEMIC_PRESENTATIONS: 'Academic CV (8/11): List conference papers, posters, invited talks and keynote presentations. Include title, event, location and date, and identify oral presentation versus poster. Reply SKIP if none.',
  ACADEMIC_SERVICE: 'Academic CV (9/11): List editorial work, peer review, journal or conference committees, professional memberships, academic administration, community engagement and patents. Include dates and roles. Reply SKIP if none.',
  ACADEMIC_SKILLS: 'Academic CV (10/11): Add specialist research and technical skills, software, laboratory or field methods, data analysis tools, supervision, student mentoring and relevant professional training. Include proficiency or level where possible. Reply SKIP if none.',
  ACADEMIC_CREDENTIALS: 'Academic CV (11/11): Add academic referees who have agreed to be contacted (name, title, institution, relationship, email and phone), ORCID, professional website and relevant professional registrations. Reply SKIP for anything you do not want included.'
};


// Role-specific interview banks. The engine selects one professional path, then
// inserts evidence-seeking follow-ups only when an answer makes them useful.
const WORK_HISTORY_BANKS = {
  droneAviation: [
    ['droneEmployerAndTitle','Which company or organisation engaged you, and what was your exact drone or UAV role?'],
    ['droneDates','When did you start and finish this work, or are you currently active?'],
    ['droneAircraft','Which drone or UAV makes, models and weight classes have you operated? List only what you have actually flown.'],
    ['droneMissionTypes','What missions have you personally flown: aerial photography, surveying, mapping, inspections, agriculture, security, search and rescue, construction progress or another task?'],
    ['droneFlightExperience','Approximately how many flight hours or missions have you completed? Give an estimate only if you can support it.'],
    ['droneQualifications','Which drone-pilot training, licences, Remote Pilot Licence (RPL), aviation medical or other credentials do you hold? State exact status; these remain candidate-declared.'],
    ['droneOperatingAuthority','Were you operating under an organisation or Remote Operator Certificate (ROC), or independently? Describe your actual role and authority.'],
    ['droneAirspaceSafety','How did you check airspace, permissions, weather, site hazards and flight risks before a mission?'],
    ['dronePlanning','How did you plan missions, flight paths, launch and recovery areas, battery reserves and emergency procedures?'],
    ['dronePayloadsSensors','Which cameras, thermal sensors, LiDAR, multispectral payloads or other equipment have you used?'],
    ['droneSoftware','Which flight-planning, mapping, photogrammetry, GIS or data-processing software have you used?'],
    ['droneDataDeliverables','What did you deliver after flights: images, video, orthomosaics, 3D models, inspection reports, measurements or processed datasets?'],
    ['droneMaintenance','What pre-flight inspections, maintenance, battery management or fault checks did you personally perform?'],
    ['droneTeamCoordination','Did you work with visual observers, surveyors, clients, site managers or other aviation personnel? What did you coordinate?'],
    ['droneIncidents','Have you handled an abnormal event, equipment fault or safety incident? Describe only what happened and your role. Reply SKIP if none.'],
    ['droneEvidence','What portfolio, sample deliverables, references or measurable results can demonstrate your drone-pilot capability? Do not include confidential client material.']
  ],
  engineering: [
    ['employerAndTitle','What is your engineering title or discipline, and which employer engaged you?'],
    ['dates','What were your employment dates?'],
    ['engineeringDiscipline','Which engineering discipline did you work in?'],
    ['engineeringSpecialisation','What was your technical specialisation?'],
    ['projectsAndSites','Which projects or sites did you work on?'],
    ['projectPurpose','What was the purpose of your main project?'],
    ['projectScale','What was its approximate value or scale, if known?'],
    ['projectStage','Which project stages were you involved in?'],
    ['projectRole','What was your personal role on that project?'],
    ['teamSize','How large was the team you worked with?'],
    ['technicalDesign','Did you personally produce engineering designs or calculations?'],
    ['technicalDocuments','Which specifications, drawings, models or technical documents did you prepare or review?'],
    ['engineeringTools','Which engineering software or technical tools did you use?'],
    ['engineeringProficiency','How independently could you use those tools?'],
    ['engineeringStandards','Which engineering standards, codes or regulations did you apply?'],
    ['siteActivities','Which site activities did you personally perform?'],
    ['qualityAssurance','What quality checks or assurance duties did you perform?'],
    ['engineeringSafety','What safety or risk-control duties did you hold?'],
    ['technicalAuthority','Which technical decisions could you make independently?'],
    ['technicalSignoff','Were you authorised to sign off engineering work?'],
    ['engineeringStakeholders','Which clients, contractors, consultants or authorities did you work with?'],
    ['engineeringOutcomes','What measurable engineering outcomes did your work achieve?'],
    ['engineeringEvidence','How were those outcomes measured or evidenced?'],
    ['engineeringRegistration','What professional registration or candidate status do you currently hold?'],
    ['engineeringCredentials','Which engineering qualifications, licences or memberships do you hold?'],
  ],
  architecture: [
    ['employerAndTitle','Which architectural practice or employer did you work for?'],
    ['dates','What were your employment dates?'],
    ['architectureTitle','What was your exact job title?'],
    ['architectureStatus','Were you employed as an architect, technologist, candidate or in another capacity?'],
    ['projectTypes','What types of buildings or projects did you work on?'],
    ['projectScale','What was the approximate size or value of your main project?'],
    ['projectComplexity','What made the project technically or operationally complex?'],
    ['projectResponsibility','What was your personal responsibility on it?'],
    ['designStages','Which project stages did you personally work on?'],
    ['designDocuments','Which drawings, specifications, schedules or models did you prepare?'],
    ['documentCoordination','Which design documents did you coordinate or review?'],
    ['architectureSoftware','Which CAD, BIM or visualisation tools did you use?'],
    ['softwareProficiency','How independently could you use those tools?'],
    ['buildingCodes','Which building regulations or SANS standards did you apply?'],
    ['planningApprovals','Did you prepare or coordinate zoning, planning or municipal submissions?'],
    ['consultants','Which consultants or technical disciplines did you coordinate?'],
    ['designClashes','Did you resolve design clashes or technical coordination issues?'],
    ['siteAttendance','Did you attend construction sites?'],
    ['contractAdministration','Did you perform contract-administration duties?'],
    ['siteAuthority','Were you authorised to inspect, certify or approve work?'],
    ['clientContact','What direct client responsibilities did you hold?'],
    ['architectureOutcomes','What project outcomes can you demonstrate?'],
    ['sacapStatus','What is your exact current SACAP registration category or candidate status?'],
    ['architectureCredentials','Which architectural qualifications or memberships do you hold?'],
  ],
  retail: [
    ['employerAndTitle','Which company did you work for, and what was your exact job title?'],
    ['dates','What were your employment dates?'],
    ['industryAndEnvironment','Was it a supermarket, FMCG wholesaler, convenience retailer or another type of operation?'],
    ['departmentAndProducts','Which department did you manage or work in?'],
    ['productRange','What types of products did that department cover?'],
    ['customerSegments','Did you serve business customers, walk-in retail customers, or both?'],
    ['teamAndLeadership','How many employees did you lead or work alongside?'],
    ['directReports','How many employees reported directly to you?'],
    ['supervision','Which staff duties did you personally supervise?'],
    ['salesTargets','Were you responsible for setting, allocating, monitoring or contributing to sales targets?'],
    ['targetPerformance','Did your department meet or exceed its sales targets?'],
    ['targetPeriod','Over what period were those results achieved?'],
    ['dailySalesMonitoring','How did you monitor daily turnover and sales performance?'],
    ['commercialTurnover','What was the approximate monthly turnover under your responsibility?'],
    ['turnoverContext','Was that figure typical turnover, a peak, or a target?'],
    ['skuVolume','Approximately how many product lines or SKUs did your department manage?'],
    ['grossMargin','What gross-profit margin was monitored in your department?'],
    ['marginContribution','What did you personally do to maintain or improve that margin?'],
    ['stockManagement','Which stock duties did you personally handle?'],
    ['supplierManagement','Did you negotiate supplier prices or trading terms?'],
    ['supplierAdministration','Did you check supplier invoices or follow up orders and deliveries?'],
    ['supplierApproval','What supplier or purchasing decisions could you approve?'],
    ['financialControls','Did you personally handle cash-ups or banking?'],
    ['financialReconciliation','Did you perform financial reconciliations or expense controls?'],
    ['customerService','What customer complaints or service escalations did you personally resolve?'],
    ['accountManagement','Did you manage wholesale or business customer accounts?'],
    ['accountTasks','Which account tasks did you personally handle: quotations, bulk orders, discounts, credit queries or invoicing?'],
    ['peopleManagement','Did you train or coach staff?'],
    ['staffScheduling','Did you manage staff schedules or attendance?'],
    ['staffPerformance','Did you monitor or review staff performance?'],
    ['recruitment','Did you participate in staff recruitment?'],
    ['storeOperations','Did you oversee opening and closing or daily store operations?'],
    ['storeCompliance','Which company, health, safety or compliance standards did you oversee?'],
    ['reporting','Which sales, stock or operational reports did you prepare?'],
    ['reportingAudience','Who received or reviewed those reports?'],
    ['decisionAuthority','Which decisions could you make independently?'],
    ['seniorApproval','Which decisions required senior-management approval?'],
    ['achievements','What awards, recognition or measurable results did you achieve?'],
  ],
  hr: [
    ['hrWorkforceScope','What workforce size did your HR role support?'],
    ['hrSites','How many sites or business units did you support?'],
    ['hrLifecycle','Which HR lifecycle area was your main responsibility?'],
    ['hrRecruitment','Which roles did you recruit for?'],
    ['hrRecruitmentVolume','How many vacancies or hires did you typically handle in a month or year?'],
    ['hrRecruitmentStages','Which recruitment stages did you personally own?'],
    ['hrOnboarding','Did you manage employee onboarding?'],
    ['hrEmployeeRelations','Did you handle employee-relations cases?'],
    ['hrCaseTypes','Which case types did you handle: grievances, discipline, investigations or disputes?'],
    ['hrCaseAuthority','What was your role in resolving those cases?'],
    ['hrLabourLaw','Which labour laws or collective agreements did you apply?'],
    ['hrPolicies','Which HR policies or compliance processes did you administer?'],
    ['hrSystems','Which HRIS, payroll or applicant-tracking systems did you use?'],
    ['hrAnalytics','Which HR reports or workforce insights did you prepare?'],
    ['hrLearning','Did you manage training or skills-development activities?'],
    ['hrPerformance','Did you administer performance reviews or performance-management processes?'],
    ['hrSuccession','Did you contribute to succession planning?'],
    ['hrAdvisory','Which managers or executives did you advise on people matters?'],
    ['hrRecommendations','What recommendations did you personally make?'],
    ['hrApproval','Who approved final HR or employee-relations decisions?'],
    ['hrOutcomes','What measurable HR outcomes can you evidence?'],
    ['hrAuthority','Which HR decisions could you make independently?'],
  ],
  procurement: [
    ['procurementCategory','Which categories, materials, services or goods did you source?'],
    ['procurementIndustry','In which industry or organisation did you do this?'],
    ['procurementSpend','What approximate annual or monthly spend was within your scope?'],
    ['supplierCount','How many suppliers did you work with regularly?'],
    ['purchaseOrderVolume','Approximately how many purchase orders or sourcing events did you handle?'],
    ['sourcingDocuments','Did you prepare specifications, RFQs, RFPs or tender documents?'],
    ['bidEvaluation','Did you evaluate supplier bids or quotations?'],
    ['awardRecommendations','Did you recommend suppliers for appointment or award?'],
    ['supplierOnboarding','Did you assess or onboard new suppliers?'],
    ['supplierPerformance','How did you monitor supplier performance?'],
    ['supplierKpis','Which supplier performance measures did you track?'],
    ['contractDuties','Did you draft, negotiate or administer supplier contracts?'],
    ['contractAuthority','What contract decisions were you authorised to make?'],
    ['procurementSystems','Which procurement, ERP or tendering systems did you use?'],
    ['procurementCompliance','Which procurement policies or audit requirements applied?'],
    ['bbbEE','Did your role include BBBEE or public-sector procurement requirements?'],
    ['procurementSavings','What cost savings or cost avoidance did you achieve?'],
    ['savingsMeasurement','How were those savings calculated or verified?'],
    ['leadTimeQuality','Did you improve supplier lead times or quality? Give an example.'],
    ['procurementStakeholders','Which internal departments or external suppliers did you coordinate?'],
    ['procurementApproval','What spending or award value could you approve yourself?'],
    ['procurementFinalSignoff','Who held final procurement approval?'],
  ],
  media: [
    ['mediaFormat','Which media format did you work in: print, digital, radio, television, film, audio, social or live production?'],
    ['mediaRole','What was your exact role in the media team or production?'],
    ['mediaAudience','Who was the intended audience, and how was it reached?'],
    ['mediaContent','What content, programmes, stories or productions did you personally create or deliver?'],
    ['mediaResearch','How did you research, verify or fact-check material before publication or broadcast?'],
    ['mediaTools','Which editing, publishing, newsroom, camera, audio or production systems did you use?'],
    ['mediaWorkflow','Which stages did you handle: commissioning, planning, scripting, recording, editing, publishing or distribution?'],
    ['mediaCompliance','What editorial standards, rights, permissions, privacy or broadcasting rules applied?'],
    ['mediaDeadlines','How did you manage live deadlines, production schedules or breaking stories?'],
    ['mediaTeam','Which contributors, presenters, crews, freelancers or agencies did you coordinate?'],
    ['mediaMetrics','Which audience, circulation, reach, engagement or production measures were tracked?'],
    ['mediaPortfolio','Which published work or portfolio examples can you point to?'],
    ['mediaOutcomes','What audience, quality, reach or commercial outcomes can you substantiate?'],
    ['mediaAuthority','Which editorial or production decisions could you make, and who had final sign-off?']
  ],
  research: [
    ['researchDomain','What type of research did you do: academic, scientific, market, social, policy, clinical, user or operational research?'],
    ['researchQuestion','What research question, problem or objective were you investigating?'],
    ['researchDesign','Which research design or methodology did you use?'],
    ['researchMethods','Which methods did you personally carry out: interviews, surveys, experiments, observation, sampling or desk research?'],
    ['researchPopulation','Who or what was studied, and what was the sample size or scope?'],
    ['researchEthics','What consent, ethics approval, privacy or safeguarding requirements applied?'],
    ['researchData','How did you collect, clean, store and manage the data?'],
    ['researchAnalysis','Which qualitative, statistical or analytical methods did you use?'],
    ['researchTools','Which research software, databases or tools did you use?'],
    ['researchQuality','How did you address bias, validity, reliability or data quality?'],
    ['researchOutputs','What reports, datasets, publications, presentations or recommendations did you produce?'],
    ['researchStakeholders','Who commissioned, funded, participated in or used the research?'],
    ['researchDelivery','What timelines, budgets or workstreams were you responsible for?'],
    ['researchImpact','What decisions, policy changes, products or practical outcomes did the research inform?'],
    ['researchAuthority','Which parts did you lead independently, and which required a supervisor or principal investigator?']
  ],
  academia: [
    ['academiaInstitution','What type of institution and faculty, school or department did you work in?'],
    ['academiaAppointment','What was your academic appointment or employment status?'],
    ['academiaDiscipline','Which academic discipline or subject area was your work in?'],
    ['academiaTeaching','What teaching, tutoring, curriculum or academic-support duties did you perform?'],
    ['academiaResearch','What research responsibilities did you hold, and were you lead, co-investigator or contributor?'],
    ['academiaSupervision','Did you supervise or mentor undergraduate, honours, masters or doctoral students? Specify level and role.'],
    ['academiaOutputs','Which publications, conference papers, patents, creative works or other scholarly outputs did you produce?'],
    ['academiaGrants','Did you apply for, administer or report on research grants or funded projects?'],
    ['academiaGovernance','Which faculty boards, senate committees, accreditation or quality-assurance activities did you support?'],
    ['academiaAdministration','Which academic administration duties did you handle: admissions, timetabling, examinations, records or programme coordination?'],
    ['academiaSystems','Which learning, student-record, research or library systems did you use?'],
    ['academiaEngagement','What external examining, peer review, editorial, industry or community engagement did you undertake?'],
    ['academiaWorkload','What teaching, supervision, research or administration workload did you carry?'],
    ['academiaImpact','What evidence demonstrates teaching quality, research impact or student progression?'],
    ['academiaAuthority','Which academic decisions could you make, and which required departmental or institutional approval?']
  ],
  factory: [
    ['factoryType','What did the factory or plant manufacture or process?'],
    ['factoryRole','What was your exact role on the production floor or in the plant?'],
    ['factoryProcess','Which production stages, machines or processes did you personally operate or oversee?'],
    ['factoryEquipment','Which machines, tools, control panels or production systems could you use?'],
    ['factoryVolume','What production volume, line speed, shift output or batch size did you handle?'],
    ['factoryQuality','Which quality checks, specifications or defect procedures did you follow?'],
    ['factorySafety','Which safety procedures, PPE, permits or machine-isolation rules applied to your work?'],
    ['factoryMaintenance','Did you perform routine cleaning, changeovers, inspections or basic maintenance?'],
    ['factoryMaterials','How did you handle raw materials, stock, packaging or finished goods?'],
    ['factoryRecords','Which production, downtime, waste, traceability or shift records did you complete?'],
    ['factoryTeam','How many people or production lines did you work with or supervise?'],
    ['factoryTargets','Which output, waste, quality or efficiency targets applied to your role?'],
    ['factoryImprovement','Did you help reduce downtime, defects, waste or changeover time? Give an example.'],
    ['factoryAuthority','Which machine, quality-stop or production decisions could you make independently?']
  ],
  leisure: [
    ['leisureSetting','What type of leisure facility or service did you work in: a resort, recreation centre, club, attraction or community facility?'],
    ['leisureRole','What was your exact role and which services did you deliver?'],
    ['leisureCustomers','Who used the facility or service, and roughly how many visitors or members did you serve?'],
    ['leisureActivities','Which recreational activities, programmes or experiences did you organise or supervise?'],
    ['leisureBookings','Did you handle memberships, bookings, admissions or customer enquiries?'],
    ['leisureFacilities','Which facilities, grounds or equipment were you responsible for?'],
    ['leisureSafety','How did you manage visitor safety, emergencies, risk assessments or incident reporting?'],
    ['leisureMaintenance','Did you inspect facilities, arrange maintenance or check equipment readiness?'],
    ['leisureEvents','Which events, group activities or seasonal programmes did you coordinate?'],
    ['leisureTeam','Which staff, instructors, contractors or volunteers did you coordinate or supervise?'],
    ['leisureStandards','Which operating, hygiene, safeguarding or venue requirements applied?'],
    ['leisureSystems','Which booking, membership, point-of-sale or facility systems did you use?'],
    ['leisureResults','What attendance, satisfaction, retention, revenue or service outcomes can you evidence?'],
    ['leisureAuthority','Which customer, facility or operational decisions could you make independently?']
  ],
  outdoor: [
    ['outdoorEnvironment','Which outdoor environments did you work in: wilderness, trails, parks, mountains, waterways, camps or conservation areas?'],
    ['outdoorRole','What was your exact outdoor role: guide, instructor, ranger, field worker, activity leader or another role?'],
    ['outdoorActivities','Which activities did you lead or support, and what was your level of responsibility?'],
    ['outdoorGroups','What group sizes and participant age or experience levels did you work with?'],
    ['outdoorPlanning','How did you plan routes, trips, sessions, camps or field activities?'],
    ['outdoorEquipment','Which specialist equipment, vehicles or communication devices did you use?'],
    ['outdoorRisk','How did you assess weather, terrain, water, wildlife and other environmental risks?'],
    ['outdoorEmergencies','What first-aid, rescue, evacuation or emergency procedures were you trained to perform?'],
    ['outdoorConservation','Did your work include conservation, environmental education, monitoring or habitat protection?'],
    ['outdoorCompliance','Which permits, access rules, environmental requirements or operating standards applied?'],
    ['outdoorLogistics','How did you manage transport, supplies, accommodation or equipment logistics?'],
    ['outdoorCredentials','Which exact guiding, first-aid, outdoor, boating or other relevant qualifications do you hold?'],
    ['outdoorOutcomes','What safety, visitor, conservation or programme outcomes can you substantiate?'],
    ['outdoorAuthority','Which decisions could you make in the field, and when did you escalate or cancel an activity?']
  ],
  fashion: [
    ['fashionSector','Which part of fashion did you work in: design, garment production, retail, merchandising, styling, buying or another area?'],
    ['fashionRole','What was your exact role and which products or collections did you work with?'],
    ['fashionCustomer','Who was the target customer or market?'],
    ['fashionDesign','Did you create designs, patterns, technical packs or garment specifications?'],
    ['fashionMaterials','Which fabrics, trims, finishes or garment-construction methods did you work with?'],
    ['fashionProduction','Which production stages did you handle, from sampling through manufacture or quality checks?'],
    ['fashionRange','Did you plan product ranges, seasonal collections, size ranges or assortments?'],
    ['fashionSourcing','Did you source fabrics, manufacturers, suppliers or finished products?'],
    ['fashionMerchandising','Did you handle pricing, stock allocation, visual merchandising or sell-through?'],
    ['fashionTools','Which design, pattern-making, production, inventory or retail systems did you use?'],
    ['fashionQuality','How did you check fit, sizing, workmanship and product quality?'],
    ['fashionCompliance','Which labelling, product safety, ethical sourcing or consumer requirements applied?'],
    ['fashionOutcomes','What collection, production, sales, margin, quality or delivery results can you evidence?'],
    ['fashionAuthority','Which design, buying, pricing or production decisions could you make?']
  ],
  beauty: [
    ['beautySetting','Where did you work: a salon, spa, beauty clinic, retail counter, freelance service or another setting?'],
    ['beautyRole','What was your exact beauty role and which treatments or services did you provide?'],
    ['beautyClients','Which client groups did you serve, and how many appointments did you typically handle?'],
    ['beautyTreatments','Which treatments did you personally perform, and at what level of training?'],
    ['beautyConsultation','How did you consult with clients about preferences, suitability and expected results?'],
    ['beautyProducts','Which professional products, brands or treatment ranges did you use or recommend?'],
    ['beautyHygiene','How did you maintain hygiene, sterilisation, sanitation and infection-control standards?'],
    ['beautyContraindications','How did you identify contraindications, allergies or reasons to decline or refer a treatment?'],
    ['beautyEquipment','Which salon, skin, nail, hair or aesthetic equipment were you trained to operate?'],
    ['beautyBookings','Did you manage bookings, client records, payments, retail sales or rebooking?'],
    ['beautyStandards','Which professional standards, permits or scope-of-practice limits applied to your work?'],
    ['beautyTraining','Which exact beauty, skin, nail, hair or aesthetic qualifications and product training have you completed?'],
    ['beautyOutcomes','What client-retention, service, retail or business results can you evidence?'],
    ['beautyAuthority','Which treatments were you qualified to perform independently, and which required another professional?']
  ],
  personalCare: [
    ['personalCareSetting','Where did you provide personal-care services: a salon, home, care facility, retail setting or independently?'],
    ['personalCareRole','What was your exact role and which personal-care services did you provide?'],
    ['personalCareClients','Who were your clients, and what needs or preferences did you support?'],
    ['personalCareServices','Did your work involve hair care, grooming, nail care, hygiene assistance, dressing support or another service?'],
    ['personalCareConsultation','How did you establish client preferences, consent and individual requirements?'],
    ['personalCareProducts','Which products, tools or equipment did you use?'],
    ['personalCareHygiene','What hygiene, cleaning, infection-control or safe-handling procedures did you follow?'],
    ['personalCareSafety','How did you protect client dignity, privacy, comfort and personal safety?'],
    ['personalCareRecords','Did you maintain client notes, preferences, appointments or service records?'],
    ['personalCareBoundaries','Which tasks were within your training and role, and which did you refer to a qualified care or health professional?'],
    ['personalCareTraining','Which relevant personal-care, grooming, hygiene or first-aid training have you completed?'],
    ['personalCareWorkload','How many clients or service appointments did you typically handle?'],
    ['personalCareOutcomes','What service-quality, client-satisfaction or repeat-appointment outcomes can you evidence?']
  ],
  automotive: [
    ['automotiveSector','Which automotive area did you work in: vehicle repair, dealership, parts, fleet, manufacturing, bodywork, tyres or roadside assistance?'],
    ['automotiveRole','What was your exact role and which vehicle types did you work with?'],
    ['automotiveSystems','Which vehicle makes, models, engine types or electrical systems did you work on?'],
    ['automotiveDiagnostics','Which diagnostic tools, scan equipment or fault-finding methods did you use?'],
    ['automotiveWork','Which repair, servicing, inspection or installation tasks did you personally perform?'],
    ['automotiveStandards','Which manufacturer procedures, technical specifications or roadworthiness requirements applied?'],
    ['automotiveEquipment','Which workshop tools, lifts, machines or specialist equipment could you operate?'],
    ['automotiveQuality','How did you test, inspect and document completed work?'],
    ['automotiveSafety','Which workshop, hazardous-material, lifting or vehicle-safety procedures did you follow?'],
    ['automotiveParts','Did you identify, order, receive or manage parts and stock?'],
    ['automotiveCustomers','Did you explain faults, prepare estimates, advise customers or handle service queries?'],
    ['automotiveWorkload','How many vehicles, jobs or service bookings did you typically handle?'],
    ['automotiveCredentials','Which exact trade tests, manufacturer training, licences or automotive qualifications do you hold?'],
    ['automotiveOutcomes','What repair quality, turnaround, productivity or customer outcomes can you evidence?'],
    ['automotiveAuthority','Which diagnoses, repairs or sign-offs could you approve independently?']
  ],
  animal: [
    ['animalSetting','Where did you work with animals: a veterinary practice, shelter, kennel, farm, wildlife facility, stable or client premises?'],
    ['animalRole','What was your exact animal-related role and which species did you work with?'],
    ['animalCare','Which daily feeding, grooming, cleaning, handling or welfare duties did you perform?'],
    ['animalHandling','How did you safely handle, restrain, transport or separate the animals in your care?'],
    ['animalWelfare','How did you monitor animal behaviour, condition, stress or signs of distress?'],
    ['animalHealth','Did you assist with treatment, medication, vaccination or recovery? State exactly what you were trained and authorised to do.'],
    ['animalFacilities','Which kennels, enclosures, stables, equipment or animal-care facilities did you maintain?'],
    ['animalRecords','Did you maintain feeding, breeding, treatment, vaccination, intake or adoption records?'],
    ['animalSafety','Which bite, zoonotic disease, biosecurity or occupational-safety controls did you follow?'],
    ['animalCompliance','Which animal welfare laws, permits, veterinary protocols or facility standards applied?'],
    ['animalWorkload','How many animals did you care for, and what species or age groups?'],
    ['animalTeam','Which veterinarians, animal behaviourists, owners, rescue teams or volunteers did you work with?'],
    ['animalCredentials','Which animal-care, veterinary nursing, training, grooming or handling qualifications do you hold?'],
    ['animalOutcomes','What animal welfare, rehabilitation, placement, service or operational outcomes can you evidence?'],
    ['animalAuthority','Which care decisions could you make, and which required a veterinarian or other authorised professional?']
  ],
  home: [
    ['homeSector','Which home-related area did you work in: interior design, home improvement, repairs, cleaning, staging, home services or property maintenance?'],
    ['homeRole','What was your exact role and what type of homes or residential projects did you handle?'],
    ['homeClient','Who were your clients: homeowners, tenants, landlords, estate agents, developers or businesses?'],
    ['homeAssessment','How did you assess a home, client brief, space, condition or required work?'],
    ['homePlanning','Did you prepare designs, layouts, specifications, schedules or project plans?'],
    ['homeWork','Which installation, repair, decorating, cleaning or improvement tasks did you personally perform or coordinate?'],
    ['homeMaterials','Which materials, finishes, fixtures, appliances or products did you work with?'],
    ['homeBudget','Did you prepare estimates, manage budgets, purchase materials or control project costs?'],
    ['homeSuppliers','Which tradespeople, suppliers, contractors or service providers did you coordinate?'],
    ['homeQuality','How did you inspect workmanship, finish quality and completed work?'],
    ['homeSafety','Which household, electrical, chemical, construction or site-safety requirements applied?'],
    ['homeSystems','Which design, project, property or home-service systems and tools did you use?'],
    ['homeOutcomes','What project, customer, cost, quality or turnaround outcomes can you evidence?'],
    ['homeAuthority','Which work, purchases or changes could you approve, and what required client or owner approval?']
  ],
  garden: [
    ['gardenSetting','Where did you work: private gardens, estates, parks, commercial grounds, nurseries or landscaping projects?'],
    ['gardenRole','What was your exact gardening, horticulture or landscaping role?'],
    ['gardenPlants','Which plants, trees, lawns, crops or garden types did you work with?'],
    ['gardenTasks','Which planting, pruning, mowing, irrigation, landscaping or grounds-maintenance tasks did you perform?'],
    ['gardenDesign','Did you design gardens, prepare planting plans or interpret landscape drawings?'],
    ['gardenEquipment','Which mowers, trimmers, chainsaws, irrigation systems or machinery were you trained to operate?'],
    ['gardenSoil','How did you manage soil preparation, composting, fertilising, drainage or pest control?'],
    ['gardenWater','Which irrigation, water-conservation or drainage methods did you use?'],
    ['gardenSafety','Which machinery, chemical, manual-handling and outdoor safety procedures did you follow?'],
    ['gardenEnvironment','How did you manage invasive species, indigenous plants, waste or environmental requirements?'],
    ['gardenWorkload','What area, number of sites or size of team did you maintain?'],
    ['gardenPlanning','Did you schedule seasonal work, staff, materials or maintenance visits?'],
    ['gardenCredentials','Which horticulture, landscaping, pesticide-handling or machinery qualifications do you hold?'],
    ['gardenOutcomes','What plant-health, grounds-quality, water-use, project or customer outcomes can you evidence?'],
    ['gardenAuthority','Which planting, treatment, purchasing or maintenance decisions could you make independently?']
  ],
  lifestyle: [
    ['lifestyleService','Which lifestyle service or business area did you work in: personal styling, image consulting, lifestyle management, personal shopping or another service?'],
    ['lifestyleRole','What was your exact role and who were your clients or customers?'],
    ['lifestyleNeeds','How did you establish each client’s preferences, goals, budget or practical requirements?'],
    ['lifestyleDelivery','Which services, plans, experiences or recommendations did you personally deliver?'],
    ['lifestyleSuppliers','Which brands, suppliers, venues or service providers did you work with?'],
    ['lifestyleCoordination','Did you coordinate appointments, purchases, travel, events or other personal arrangements?'],
    ['lifestyleBudget','What budgets or spending limits did you work within, and who approved expenditure?'],
    ['lifestylePrivacy','How did you protect client privacy, personal information and confidential arrangements?'],
    ['lifestyleTools','Which booking, client-management, planning or retail systems did you use?'],
    ['lifestyleQuality','How did you maintain service quality and manage feedback or complaints?'],
    ['lifestyleWorkload','How many clients, projects or arrangements did you typically manage?'],
    ['lifestyleOutcomes','What repeat-business, satisfaction, delivery or client outcomes can you evidence?'],
    ['lifestyleAuthority','Which decisions could you make on a client’s behalf, and which always required approval?']
  ],
  care: [
    ['careSetting','Where did you provide care: a private home, childcare centre, school, residential facility, community service or another setting?'],
    ['careRole','What was your exact care role and who did you support?'],
    ['careNeeds','What age groups or support needs did the people in your care have?'],
    ['careDuties','Which daily care duties did you personally perform?'],
    ['carePlans','Did you follow individual care plans or contribute to updating them?'],
    ['careIndependence','How did you support dignity, choice, independence and daily living skills?'],
    ['careSafety','How did you identify risks, prevent harm and respond to safeguarding concerns?'],
    ['careHealth','Were you trained to provide personal care, mobility support, medication assistance or basic observations? Specify exactly.'],
    ['careRecords','Which care notes, handovers, incident reports or records did you maintain?'],
    ['careCommunication','How did you communicate with families, guardians, nurses or other professionals?'],
    ['careWorkload','How many people did you support, and what shifts or routines did you cover?'],
    ['careTraining','Which care, first-aid, safeguarding or other relevant training have you completed?'],
    ['careOutcomes','What improvements in safety, wellbeing, participation or daily support can you describe?'],
    ['careAuthority','Which tasks were you trained and authorised to do, and which required a registered professional?']
  ],
  entertainment: [
    ['entertainmentFormat','Which entertainment area did you work in: live events, music, theatre, dance, comedy, gaming, venues or talent representation?'],
    ['entertainmentRole','What was your exact role in the performance, event or entertainment business?'],
    ['entertainmentProduction','Which production stages did you handle: concept, booking, rehearsal, staging, performance or post-production?'],
    ['entertainmentEvents','What types and scale of shows, events or productions did you deliver?'],
    ['entertainmentAudience','Who was the audience, and what attendance or reach did you achieve?'],
    ['entertainmentTechnical','Which stage, lighting, sound, rigging, broadcast or show-control systems did you operate?'],
    ['entertainmentTalent','Did you book, manage, rehearse or coordinate performers, artists or talent?'],
    ['entertainmentBudget','What production or event budgets, contracts or supplier costs did you manage?'],
    ['entertainmentRights','What permissions, music rights, licences, contracts or content clearances applied?'],
    ['entertainmentSafety','How did you manage crowd safety, venue risks, security or emergency procedures?'],
    ['entertainmentPromotion','Did you promote events or productions, and which channels or partners did you use?'],
    ['entertainmentTeam','Which crew, vendors, venues or production partners did you coordinate?'],
    ['entertainmentOutcomes','What ticket sales, audience, production-quality or delivery outcomes can you evidence?'],
    ['entertainmentAuthority','Which creative, technical or event decisions could you make, and who held final approval?']
  ],
  educational: [
    ['educationalSetting','What type of education or learning provider did you work for: ECD centre, training provider, college, skills programme, tutoring service or another setting?'],
    ['educationalRole','What was your exact role in the learning service?'],
    ['educationalLearners','Which ages, learner groups or qualification levels did you support?'],
    ['educationalProgramme','Which curriculum, course, occupational programme or learning outcomes did you work with?'],
    ['educationalDelivery','Did you teach, tutor, facilitate, coach, assess or provide learning support? Describe your part.'],
    ['educationalMaterials','Which learning resources, lesson materials or digital content did you prepare or adapt?'],
    ['educationalAssessment','How did you assess progress, mark work or record learner achievement?'],
    ['educationalInclusion','How did you support learners with different abilities, languages or learning needs?'],
    ['educationalSafeguarding','What child protection, learner safeguarding or duty-of-care requirements applied?'],
    ['educationalSystems','Which learning platforms, student records or assessment systems did you use?'],
    ['educationalAdministration','Did you handle enrolment, attendance, timetables, learner records or programme coordination?'],
    ['educationalQuality','Which accreditation, quality assurance or education standards applied to your work?'],
    ['educationalOutcomes','What learner progress, completion, placement or programme outcomes can you evidence?'],
    ['educationalCredentials','What exact teaching, ECD, assessor, moderator or training qualifications and registrations do you hold?'],
    ['educationalAuthority','Which learning or assessment decisions could you make, and which required a qualified educator or manager?']
  ],
  wellness: [
    ['wellnessSetting','In what setting did you provide health or wellness services: a gym, clinic, spa, workplace, community or private practice?'],
    ['wellnessDiscipline','Which wellness service did you provide: nutrition support, massage, mental wellbeing, lifestyle coaching, rehabilitation support or another area?'],
    ['wellnessClients','Which client groups did you work with, and how many clients did you typically support?'],
    ['wellnessAssessment','How did you assess client goals, needs or progress within your training and scope?'],
    ['wellnessServices','Which sessions, programmes or services did you personally deliver?'],
    ['wellnessPlans','Did you create individual plans or follow an established programme?'],
    ['wellnessSafety','How did you identify risks, contraindications or situations requiring referral?'],
    ['wellnessRecords','What client records, progress notes or consent records did you maintain?'],
    ['wellnessTools','Which equipment, booking systems or assessment tools did you use?'],
    ['wellnessStandards','Which professional, hygiene, privacy or workplace standards applied?'],
    ['wellnessReferrals','When and how did you refer clients to a registered healthcare professional?'],
    ['wellnessCredentials','What exact qualifications, training, licences or professional registrations do you hold?'],
    ['wellnessOutcomes','What client progress, service quality or programme outcomes can you describe without making unsupported medical claims?'],
    ['wellnessAuthority','Which services could you provide independently, and which required clinical supervision or referral?']
  ],
  lecturer: [
    ['academicDiscipline','Which subject, discipline or modules did you teach?'],
    ['academicModules','Which modules or courses did you teach?'],
    ['academicLevels','At what qualification levels did you teach?'],
    ['teachingLoad','How many students did you typically teach?'],
    ['teachingHours','How many contact or teaching hours did you typically handle each week?'],
    ['curriculumDesign','Did you design or revise curriculum content?'],
    ['learningMaterials','Which lecture notes, learning materials or practical activities did you personally create?'],
    ['teachingMethods','Which teaching methods did you use in your classes?'],
    ['assessmentDesign','Did you set or design student assessments?'],
    ['assessmentMarking','Did you mark assessments and provide feedback?'],
    ['assessmentModeration','Did you moderate assessments or take part in moderation? What was your responsibility?'],
    ['learningPlatforms','Which learning-management systems or classroom technologies did you use?'],
    ['studentSupport','How did you support students outside scheduled teaching?'],
    ['research','What research projects did you contribute to or lead?'],
    ['academicOutputs','Which publications, conference presentations, grants or research outputs can you evidence?'],
    ['postgraduateSupervision','Did you supervise postgraduate students? If yes, at what level and in what capacity?'],
    ['academicGovernance','Did you participate in accreditation, quality assurance, departmental committees or programme reviews?'],
    ['teachingOutcomes','What evidence demonstrates teaching effectiveness or student progression?'],
    ['academicAuthority','Which academic decisions could you make independently?'],
    ['academicApproval','Which decisions required approval from programme leaders, heads of department or faculty?']
  ],
  marketing: [
    ['marketingPortfolio','Which products, services or brands did you market?'],
    ['marketingAudience','Which customer groups or markets did you target?'],
    ['marketingSector','In which industry or sector did you work?'],
    ['marketingStrategy','Did you develop marketing strategy or mainly execute an existing strategy?'],
    ['positioning','Did you work on brand positioning or go-to-market plans?'],
    ['marketingChannels','Which marketing channels did you manage?'],
    ['marketingTools','Which analytics, CRM, advertising or content tools did you use?'],
    ['marketingBudget','What marketing budget or media spend did you manage?'],
    ['budgetAuthority','Could you approve spend, or did you make recommendations?'],
    ['marketingResearch','Did you conduct customer, competitor or market research?'],
    ['marketingCampaigns','Describe one campaign you personally delivered.'],
    ['campaignObjective','What was that campaign\'s objective and target audience?'],
    ['campaignContribution','Which parts of the campaign were your own responsibility?'],
    ['marketingMetrics','Which campaign or marketing KPIs did you track?'],
    ['marketingResults','What measurable results did your campaigns achieve?'],
    ['resultEvidence','How were those results measured?'],
    ['marketingStakeholders','Which agencies, creatives, sales or product teams did you coordinate?'],
    ['marketingOutcomes','What brand, lead-generation, customer or revenue outcomes can you substantiate?'],
    ['marketingApproval','Which campaign or creative decisions could you approve?'],
    ['marketingSignoff','Who approved final campaigns and material expenditure?'],
  ],
  financialAnalysis: [
    ['financeDomain','Which financial-analysis area did you work in: financial analysis, FP&A, investment analysis, credit, treasury or risk?'],
    ['financeOutputs','Which financial reports or outputs did you prepare?'],
    ['financialModels','Did you build or maintain financial models?'],
    ['modelMethods','Which modelling methods or assumptions did you use?'],
    ['financeSystems','Which ERP, accounting, BI or modelling tools did you use?'],
    ['financialStatements','Which financial statements did you analyse?'],
    ['financialRatios','Which financial ratios or performance measures did you calculate?'],
    ['financialReconciliations','Did you perform or review financial reconciliations?'],
    ['budgeting','What was your role in preparing budgets?'],
    ['forecasting','What was your role in preparing forecasts?'],
    ['varianceAnalysis','Did you perform budget or forecast variance analysis?'],
    ['financialPlanning','Which financial planning cycles did you support?'],
    ['riskTypes','Which financial risks did you assess?'],
    ['riskMethodology','Which risk methods or models did you use?'],
    ['riskAuthority','Were you analysing, recommending, reviewing or approving risk decisions?'],
    ['financeStakeholders','Which executives, business units, auditors, lenders or clients used your analysis?'],
    ['financePresentation','How did you present your findings?'],
    ['financialOutcomes','What decisions or measurable improvements did your analysis support?'],
    ['financeControls','Which financial controls or accounting standards applied?'],
    ['financeRegulation','Which regulatory or audit requirements applied?'],
    ['financeAuthority','Were you authorised to approve transactions or financial decisions?'],
  ],
  accounting: [
    ['accountingScope','Which area of accounting did you work in?'],
    ['accountingEntities','How many companies or legal entities did you support?'],
    ['accountingVolume','Approximately how many transactions or accounts did you process in a typical month?'],
    ['accountingCycles','Which monthly, quarterly or annual reporting cycles did you support?'],
    ['accountingProcesses','Which accounting processes did you personally handle: accounts payable, accounts receivable, general ledger, journals, reconciliations or fixed assets?'],
    ['accountingClose','Did you take part in month-end or year-end close? Which tasks did you own?'],
    ['accountingStandards','Which accounting standards did you apply?'],
    ['accountingTax','Which tax rules, returns or statutory filings did you work with?'],
    ['accountingSystems','Which accounting or ERP systems did you use?'],
    ['accountingAudit','What audit preparation or evidence gathering did you handle?'],
    ['accountingControls','Which internal financial controls did you operate or monitor?'],
    ['accountingReporting','Which financial statements, management reports, tax returns or schedules did you prepare or review?'],
    ['accountingOutcomes','What improvements in accuracy, close time, compliance, recovery or cost can you evidence?'],
    ['accountingAuthority','Which entries, reconciliations, returns or payments could you approve independently?'],
    ['accountingSignoff','Which items required review or sign-off by someone else?'],
    ['accountingCredentials','What exact accounting qualifications, professional-body memberships and registration status do you hold?']
  ],
  it: [
    ['itSpecialism','Which IT specialism best describes your work?'],
    ['itEnvironment','Which systems, applications or platforms were you responsible for?'],
    ['itUsers','How many users or devices did your work support?'],
    ['itInfrastructure','Which infrastructure or environments did you administer?'],
    ['itProjects','Which IT projects, products or systems did you work on?'],
    ['itProjectRole','What was your personal role in those projects?'],
    ['itTools','Which programming languages, frameworks, cloud platforms, databases or technical tools did you use?'],
    ['itTicketing','Which service-desk or ticketing systems did you use?'],
    ['itArchitecture','Which architecture, integration or design decisions did you personally make?'],
    ['itOperations','Which deployment or release tasks did you perform?'],
    ['itIncidents','What incident, service-desk or problem-management responsibilities did you hold?'],
    ['itSecurity','Which security, privacy or access-control practices did you apply?'],
    ['itBackupRecovery','Did you handle backups or disaster-recovery processes? What was your role?'],
    ['itMethods','Which software-development or delivery methods did you use?'],
    ['itScale','What system scale, transaction volumes or service levels can you describe?'],
    ['itOutcomes','What reliability, security, performance, delivery or cost outcomes can you evidence?'],
    ['itAuthority','Which technical changes could you approve or deploy independently?'],
    ['itChangeApproval','Which changes required change-management or security approval?']
  ],
  healthcare: [
    ['healthcareSetting','In what type of healthcare setting did you work?'],
    ['healthcareDiscipline','Which clinical or allied-health discipline was your role in?'],
    ['patientGroup','Which patient group or population did you support?'],
    ['clinicalScope','What services or procedures did you personally provide?'],
    ['clinicalCaseload','What was your typical patient caseload or service volume?'],
    ['clinicalResponsibilities','Which assessments or interventions were within your actual scope of practice?'],
    ['clinicalSystems','Which clinical record systems or digital tools did you use?'],
    ['clinicalEquipment','Which diagnostic or treatment equipment did you operate?'],
    ['clinicalStandards','Which clinical guidelines or care standards did you apply?'],
    ['infectionControl','Which infection-prevention and control procedures did you follow?'],
    ['patientSafety','What patient-safety procedures or checks were part of your work?'],
    ['multidisciplinary','Which other healthcare professionals or support teams did you work with?'],
    ['clinicalDocumentation','Which clinical records, reports or handovers did you personally complete?'],
    ['clinicalOutcomes','What quality or service outcomes can you evidence without disclosing patient-identifying information?'],
    ['healthcareCredentials','What exact healthcare qualifications, licences and professional registrations do you hold?'],
    ['clinicalAuthority','Which decisions could you make independently within your scope?'],
    ['clinicalSupervision','Which tasks required supervision, referral or approval by another registered professional?']
  ],
  legal: [
    ['legalPracticeArea','Which area of law did your work mainly support?'],
    ['legalJurisdiction','In which jurisdiction or legal system did you work?'],
    ['legalClientTypes','Who were the clients or users you supported?'],
    ['legalMatterTypes','What types of matters, transactions, cases or files did you handle?'],
    ['legalMatterVolumes','Approximately how many matters or files did you handle in a typical month?'],
    ['legalResearch','What legal research did you personally carry out?'],
    ['legalDrafting','Which legal documents did you personally prepare or format?'],
    ['legalProcedure','Which court, tribunal, regulatory, conveyancing or corporate procedures did you work with?'],
    ['legalClientWork','What direct client communication or coordination did you personally handle?'],
    ['legalNegotiations','Did you take part in negotiations or consultations? If yes, what was your role?'],
    ['legalSystems','Which case-management, document-management, research or e-discovery tools did you use?'],
    ['legalRiskCompliance','What confidentiality, ethics, due-diligence or compliance procedures did you follow?'],
    ['legalOutcomes','What matter outcomes or process improvements can you describe without breaching confidentiality?'],
    ['legalCredentials','What exact law qualifications, admission status, practising certificates or professional memberships do you hold?'],
    ['legalAuthority','Which tasks could you complete independently?'],
    ['legalSupervision','Which tasks required supervision, attorney approval or client approval?']
  ],
  projectManagement: [
    ['pmProjectPortfolio','Which projects or programmes did you work on?'],
    ['pmIndustry','In which industries were those projects?'],
    ['pmProjectScale','What was the approximate scale or value of the projects you managed?'],
    ['pmLifecycle','Which project stages did you personally manage: initiation, planning, delivery, monitoring or close-out?'],
    ['pmBudget','What project budget was within your responsibility?'],
    ['pmSchedule','What project timelines or milestones were you responsible for tracking?'],
    ['pmResources','What staffing or other resources did you plan or coordinate?'],
    ['pmMethodsTools','Which project-management methods did you use?'],
    ['pmSoftware','Which project-management tools or software did you use?'],
    ['pmRisk','How did you identify and manage project risks?'],
    ['pmIssues','How did you manage project issues and dependencies?'],
    ['pmChange','What change-control responsibilities did you hold?'],
    ['pmTeam','How many team members did you coordinate?'],
    ['pmVendors','Did you coordinate contractors or suppliers? What was your role?'],
    ['pmStakeholders','Which sponsors, clients, users or steering committees did you report to?'],
    ['pmDeliveryOutcomes','What project outcomes or delivery results can you evidence?'],
    ['pmAuthority','Which project decisions could you approve independently?'],
    ['pmApproval','Which decisions required sponsor or executive approval?'],
    ['pmCredentials','What project-management qualifications or certifications do you hold, with exact status?']
  ],
  logistics: [
    ['logisticsOperation','Which logistics, transport, warehousing or distribution operation did you work in?'],
    ['logisticsIndustry','Which industry or type of supply chain did it serve?'],
    ['logisticsVolume','What shipment, order or inventory volumes were in your scope?'],
    ['fleetScale','If relevant, how many vehicles or routes did you oversee?'],
    ['warehouseScale','If relevant, what warehouse or storage operation did you support?'],
    ['logisticsTasks','Which logistics tasks did you personally perform?'],
    ['planningDispatch','Did you plan routes, schedules or dispatches?'],
    ['receivingPicking','Did you handle receiving, picking, packing or inventory control?'],
    ['logisticsSystems','Which WMS, TMS, ERP or tracking systems did you use?'],
    ['logisticsCompliance','Which transport, customs or operating requirements applied?'],
    ['safetyDangerousGoods','Did your work involve safety rules or dangerous-goods controls?'],
    ['logisticsPartners','Which carriers, clearing agents, suppliers or customers did you coordinate?'],
    ['logisticsKpis','Which logistics KPIs did you monitor?'],
    ['logisticsResults','What delivery, cost, service or inventory results did you achieve?'],
    ['logisticsEvidence','How were those results measured?'],
    ['logisticsAuthority','Which dispatch, routing or operational decisions could you make?'],
    ['logisticsApproval','Which decisions required management approval?'],
  ],
  sales: [
    ['salesProducts','What products or services did you sell?'],
    ['salesCustomers','Who were your customers: individuals, small businesses, corporate clients, public-sector buyers or another group?'], 
    ['salesProspecting','How did you identify and approach potential customers?'],
    ['salesQualification','Once you had a potential customer, how did you establish whether they were a genuine sales opportunity?'],
    ['salesPresentations','How did you present or demonstrate the product or service to a prospective customer?'],
    ['salesProposals','Did you personally prepare quotations or proposals?'], 
    ['salesNegotiationProcess','How did you handle customer negotiations, pricing or objections?'],
    ['salesClosing','How did you turn an interested prospect into a confirmed sale or order?'],
    ['salesAccountGrowth','After a sale, how did you look after the customer and generate repeat or additional business?'],
    ['salesResults','What sales result or achievement can you support with figures?'],
    ['salesResultsPeriod','Over what period was that result achieved?']
  ],
  education: [
    ['educationLevel','Which learner age groups or qualification levels did you teach?'],
    ['educationSubjects','Which subjects or learning areas did you teach?'],
    ['educationGrades','Which grades or year levels did you teach?'],
    ['educationLoad','How many learners did you typically teach?'],
    ['classCount','How many classes or groups did you handle?'],
    ['lessonPlanning','Did you prepare lesson plans?'],
    ['curriculum','Which curriculum or syllabus did you teach against?'],
    ['learningMaterials','Which learning materials did you create or adapt?'],
    ['teachingMethods','Which teaching methods did you use?'],
    ['classroomManagement','What classroom or group-management responsibilities did you hold?'],
    ['educationAssessment','Did you design or set assessments?'],
    ['marking','Did you mark work and record learner results?'],
    ['learnerFeedback','How did you give learners feedback on progress?'],
    ['learnerSupport','How did you support learners experiencing difficulties?'],
    ['inclusiveLearning','Did you adapt teaching for learners with different needs?'],
    ['educationSystems','Which school systems or learning platforms did you use?'],
    ['educationGovernance','Which curriculum, safeguarding or quality requirements applied?'],
    ['educationOutcomes','What learner or programme outcomes can you evidence?'],
    ['educationCredentials','What exact teaching qualifications and subject specialisations do you hold?'],
    ['teacherRegistration','Do you hold SACE registration or another relevant professional registration?'],
  ],
  trades: [
    ['tradeSpecialism','What trade or technical specialisation do you work in?'],
    ['tradeQualifications','What training or qualifications do you have for this trade?'],
    ['authorisedWork','Which work are you qualified and authorised to perform?'],
    ['tradeProjects','What types of jobs or projects have you completed?'],
    ['jobScale','What is the typical size or value of the jobs you handle?'],
    ['tradeTools','Which tools and equipment do you use?'],
    ['tradeMaterials','Which materials, drawings or technical specifications do you work with?'],
    ['tradeDiagnostics','Which testing or diagnostic methods do you use?'],
    ['tradeStandards','Which safety rules, building codes or technical standards apply?'],
    ['workSetting','Do you work independently, on customer sites, in teams or under supervision?'],
    ['tradeResponsibility','What is your exact responsibility on a typical job?'],
    ['tradeQuoting','Do you inspect jobs or prepare estimates and quotations?'],
    ['materialsOrdering','Do you order materials or manage stock for jobs?'],
    ['workScheduling','Do you schedule or coordinate work?'],
    ['tradeQuality','How do you test or inspect completed work?'],
    ['commissioning','Are you responsible for commissioning or handover?'],
    ['tradeOutcomes','What examples show your workmanship or job turnaround?'],
    ['rework','Have you reduced defects or repeat work? How?'],
    ['tradeCredentials','Which trade tests, licences or registrations do you hold?'],
    ['tradeAuthority','What work can you sign off independently?'],
    ['supervisorApproval','What work requires a supervisor or inspector\'s approval?'],
  ],
  travelTourism: [
    ['travelTourismSetting','Did you work for a travel agency, tour operator, airline, hotel, destination company or another travel business?'],
    ['travelTourismRole','What was your exact role: travel consultant, reservations agent, tour guide, tour coordinator, ticketing agent or another role?'],
    ['travelTourismServices','Which services did you personally handle: bookings, flights, accommodation, tours, transfers, cruises or travel packages?'],
    ['travelTourismClients','Did you serve individual travellers, families, corporate clients, groups or inbound international visitors?'],
    ['travelTourismVolume','Approximately how many bookings, travellers or groups did you handle in a typical week or month?'],
    ['travelTourismSystems','Which booking, reservation or Global Distribution Systems did you use, such as Amadeus, Sabre or Galileo?'],
    ['travelTourismItineraries','Did you prepare travel itineraries or coordinate multi-stop trips?'],
    ['travelTourismTicketing','Did you issue or amend airline tickets, reservations or travel vouchers yourself?'],
    ['travelTourismSuppliers','Which airlines, accommodation providers, transport operators or tour suppliers did you coordinate with?'],
    ['travelTourismDocuments','Did you check travel documents or help clients understand entry-document requirements? Describe your exact role.'],
    ['travelTourismDisruptions','How did you handle cancellations, delays, missed connections, rebookings or other travel disruptions?'],
    ['travelTourismSales','Were you responsible for selling packages, upselling services or meeting booking or revenue targets?'],
    ['travelTourismMoney','Did you prepare quotations, process payments or reconcile booking transactions? What was your responsibility?'],
    ['travelTourismCompliance','Which travel-industry rules, supplier conditions or company procedures did you need to follow?'],
    ['travelTourismGuiding','If you worked as a guide, which destinations, routes, languages and group sizes did you handle?'],
    ['travelTourismEvents','Did you coordinate group tours, conferences, incentives or special travel events?'],
    ['travelTourismService','How did you manage traveller complaints or urgent requests before and during trips?'],
    ['travelTourismOutcomes','What measurable results can you show, such as bookings, repeat clients, sales, service ratings or successful tour delivery?'],
  ],
  hospitality: [
    ['hospitalitySetting','Which hospitality environment did you work in?'],
    ['hospitalityRole','What was your exact role or department?'],
    ['hospitalityFunctions','Which operational functions did you personally handle?'],
    ['hospitalityVolume','How many guests, covers, rooms or bookings did you typically handle?'],
    ['hospitalityEvents','How many events or functions did you coordinate, if applicable?'],
    ['hospitalitySystems','Which booking, POS or property-management systems did you use?'],
    ['hospitalityStockSystems','Did you use stock or inventory systems? Which ones?'],
    ['hospitalityTeam','How many staff did you supervise or coordinate?'],
    ['hospitalityTraining','Did you train or coach hospitality staff?'],
    ['hospitalityScheduling','Did you prepare staff rosters or shift schedules?'],
    ['hospitalityFoodSafety','Which food-safety or hygiene standards did you apply?'],
    ['hospitalityServiceStandards','Which guest-service or quality standards did you work to?'],
    ['hospitalityLicensing','Did your role involve licensing or regulatory compliance?'],
    ['hospitalityBudget','Did you manage or monitor an operating budget?'],
    ['hospitalityPurchasing','Did you handle purchasing or supplier coordination?'],
    ['hospitalityRevenue','Were you responsible for revenue or upselling?'],
    ['hospitalityCostControl','Did you monitor food, beverage, labour or operating costs?'],
    ['hospitalityOutcomes','What guest satisfaction, service, revenue or efficiency results can you evidence?'],
  ],
  fitness: [
    ['fitnessSpecialism','Which fitness role do you perform?'],
    ['fitnessClientGroups','Which client groups did you work with?'],
    ['fitnessClientVolume','How many clients or class participants did you typically support?'],
    ['fitnessAssessment','Did you assess clients\' goals and baseline fitness?'],
    ['fitnessAssessmentMethods','Which assessment methods did you use within your qualifications?'],
    ['fitnessProgramming','Did you design individual training programmes?'],
    ['fitnessClasses','Which group classes or training sessions did you deliver?'],
    ['fitnessAdaptation','How did you adapt programmes to individual needs or progress?'],
    ['fitnessMethods','Which exercise methods and coaching techniques did you use?'],
    ['fitnessEquipment','Which training or testing equipment did you use?'],
    ['fitnessSafety','How did you screen for risk before training?'],
    ['fitnessIncidents','How did you respond to injuries or incidents within your scope?'],
    ['fitnessReferrals','When would you refer a client to a medical or registered professional?'],
    ['fitnessBusiness','Did you manage memberships or client retention?'],
    ['fitnessOperations','Did you manage timetables or facilities?'],
    ['fitnessCredentials','Which fitness qualifications and certifications do you hold?'],
    ['fitnessCredentialStatus','Are those qualifications or certifications current?'],
    ['fitnessOutcomes','What client progress or participation outcomes can you evidence?'],
    ['fitnessAuthority','Which decisions can you make independently within your professional scope?'],
  ],
  property: [
    ['propertyType','What type of property did you manage?'],
    ['propertyPortfolio','What size and composition was your property portfolio?'],
    ['propertyScale','How many units, buildings or properties were in your portfolio?'],
    ['propertyStakeholderVolume','How many tenants, owners or leases did you support?'],
    ['propertyFloorArea','What approximate floor area did you manage, if relevant?'],
    ['propertyOperations','Which property-management duties did you personally handle?'],
    ['tenantOnboarding','Did you manage tenant onboarding?'],
    ['leaseAdministration','Did you administer lease documents or records?'],
    ['propertyInspections','Did you conduct property inspections?'],
    ['rentCollection','Did you manage rent or levy collection?'],
    ['arrears','Did you follow up or manage arrears?'],
    ['leaseRenewals','Did you handle lease renewals?'],
    ['moveOuts','Did you coordinate tenant move-outs?'],
    ['propertyBudgets','Did you prepare or monitor property budgets?'],
    ['ownerReporting','Did you prepare owner statements or property reports?'],
    ['maintenanceCoordination','How did you log and prioritise maintenance requests?'],
    ['contractorManagement','Did you obtain quotations from contractors?'],
    ['contractorSupervision','Did you supervise contractor work?'],
    ['propertyCompliance','Which property laws, lease terms or municipal requirements did you apply?'],
    ['propertySystems','Which property, rental, accounting or facilities systems did you use?'],
    ['propertyStakeholders','Which landlords, tenants, trustees, body corporates or service providers did you coordinate?'],
    ['propertyKpis','Which occupancy, arrears, collection or maintenance measures did you monitor?'],
    ['propertyAuthority','What expenditure or operational decisions could you approve?'],
    ['propertyApproval','Which decisions required owner, trustee or senior approval?'],
    ['propertyCredentials','What exact property qualifications or registrations do you hold?'],
  ],
  sports: [
    ['sportsDiscipline','Which sport, code, discipline or sporting activity did you work in?'],
    ['sportsLevel','At what level did you work?'],
    ['sportsRole','What was your exact role?'],
    ['sportsParticipants','Which age groups or athlete groups did you work with?'],
    ['sportsTeamSize','How many athletes or team members were involved?'],
    ['sportsProgramme','Did you design or deliver training programmes?'],
    ['sportsSeasonPlanning','Did you prepare season plans?'],
    ['sportsTactics','Did you develop or implement tactics or competition plans?'],
    ['sportsPerformance','Which performance measures did you track?'],
    ['sportsAnalysis','Did you conduct match, video or performance analysis?'],
    ['sportsTesting','Which physical or technical testing methods did you use?'],
    ['sportsOperations','Did you coordinate fixtures or sporting events?'],
    ['sportsLogistics','Did you manage travel or venues?'],
    ['sportsEquipment','Did you manage sporting equipment?'],
    ['sportsAdministration','Did you handle registrations or league administration?'],
    ['sportsBudgets','Did you manage sporting budgets?'],
    ['sportsSafeguarding','What safeguarding responsibilities did you hold?'],
    ['sportsInjurySafety','What injury-prevention or concussion protocols did you follow?'],
    ['sportsAntiDoping','Did your role involve anti-doping requirements?'],
    ['sportsTools','Which performance or athlete-management systems did you use?'],
    ['sportsResults','What verified athlete, team or event outcomes can you evidence?'],
    ['sportsCredentials','Which coaching, officiating or sport-science qualifications do you hold?'],
    ['sportsAuthority','Which selection, coaching or event decisions could you make?'],
    ['sportsFinalAuthority','Who held final authority for medical, disciplinary or organisational decisions?'],
  ],
  technology: [
    ['technologyDomain','Which technology field best describes your work?'],
    ['technologyProducts','Which products, platforms or systems did you work on?'],
    ['technologyUsers','Who used those products or systems?'],
    ['technologyLifecycle','Which stages of the technology lifecycle did you personally work on?'],
    ['technologyRequirements','Did you gather or define technical or user requirements?'],
    ['technologyDesign','Did you produce technical designs or architecture?'],
    ['technologyStack','Which programming languages, frameworks, platforms or specialist tools did you use?'],
    ['technologyData','Which databases, data platforms or APIs did you work with?'],
    ['technologyTesting','What testing or quality-assurance work did you perform?'],
    ['technologyDeployment','Did you deploy or release software or system changes?'],
    ['technologyOperations','Did you support live systems or production operations?'],
    ['technologyIncidents','What incident, defect or service problems did you resolve?'],
    ['technologyScale','What user, transaction, data or infrastructure scale did you support?'],
    ['technologySecurity','Which cybersecurity, privacy or access controls did you implement or follow?'],
    ['technologyResilience','Did you manage backups, recovery or service resilience?'],
    ['technologyCollaboration','Which product, design, engineering or business teams did you work with?'],
    ['technologyOutcomes','What measurable reliability, adoption, performance, security or cost improvements can you evidence?'],
    ['technologyAuthority','Which technical or production decisions could you make independently?'],
    ['technologyApproval','Which releases or changes required peer, change-board or security approval?'],
  ],
  realEstate: [
    ['realEstateMarket','Which property market did you work in?'],
    ['realEstatePropertyTypes','Which property types did you handle?'],
    ['realEstateTerritory','Which locations or areas did you cover?'],
    ['realEstateClientSegments','Which client groups did you serve?'],
    ['realEstateTransactionValues','What were the typical transaction or rental values?'],
    ['realEstateLeadGeneration','How did you source prospective clients or property leads?'],
    ['realEstateQualification','How did you qualify buyers, sellers, landlords or tenants?'],
    ['realEstateViewings','Did you conduct property viewings?'],
    ['realEstateListings','Did you list properties or manage listing information?'],
    ['realEstatePipeline','How did you track your sales or leasing pipeline?'],
    ['realEstateTransactions','How many sales, leases or other transactions did you personally complete?'],
    ['realEstatePeriod','Over what period were those transactions completed?'],
    ['realEstateNegotiation','What negotiation work did you personally perform?'],
    ['realEstateDueDiligence','Did you coordinate due diligence or transaction documentation?'],
    ['realEstateSystems','Which CRM, listing portals or transaction systems did you use?'],
    ['realEstateCompliance','Which FICA, mandate, disclosure or consumer-protection requirements applied?'],
    ['realEstateResults','What verified commission, sales, rental or client-retention results can you provide?'],
    ['realEstateCredentials','What exact property practitioner registration or fidelity fund certificate status do you hold?'],
    ['realEstateAuthority','Which mandates, representations or transaction documents were you authorised to sign?'],
  ],
  occupationalSafety: [
    ['safetySector','In which industry and type of workplace did you perform occupational health and safety work?'],
    ['safetyRole','What was your exact safety role and level of responsibility?'],
    ['safetySites','How many sites, facilities or work areas did you cover?'],
    ['safetyWorkforce','Approximately how many employees or contractors were covered by your safety duties?'],
    ['safetyRiskAssessments','Did you conduct or assist with hazard identification and risk assessments? Which methods did you use?'],
    ['safetyInspections','Which workplace, equipment or site inspections did you personally conduct?'],
    ['safetyIncidents','Did you investigate incidents, near misses or occupational injuries? What was your role?'],
    ['safetyLegal','Which OHS laws, regulations, standards or client requirements did you apply?'],
    ['safetySystems','Which safety management systems, registers or reporting tools did you use?'],
    ['safetyTraining','Did you deliver inductions, toolbox talks or other safety training?'],
    ['safetyAudits','Did you conduct or support internal, client or regulatory safety audits?'],
    ['safetyEmergency','What emergency preparedness, evacuation or response duties did you hold?'],
    ['safetyContractors','How did you monitor contractor or subcontractor safety compliance?'],
    ['safetyCorrectiveActions','How did you track corrective actions and verify that hazards were controlled?'],
    ['safetyCredentials','Which exact OHS qualifications, certificates or professional registrations do you hold?'],
    ['safetyAuthority','What could you stop, approve or escalate, and who held final accountability?'],
    ['safetyOutcomes','What measurable improvements in incidents, compliance or risk reduction can you evidence?']
  ],
  mining: [
    ['miningOperation','What type of mining operation did you work in: surface, underground, processing plant, exploration or another area?'],
    ['miningCommodity','Which mineral or commodity was involved?'],
    ['miningRole','What was your exact job title and what work did you personally perform?'],
    ['miningWorkArea','Which section or department did you work in: production, engineering, geology, ventilation, processing, logistics or support?'],
    ['miningScale','What production, equipment, workforce or operational scale did your work support?'],
    ['miningEquipment','Which mining machines, vehicles, tools or plant equipment did you operate or maintain?'],
    ['miningMethods','Which mining, extraction, drilling, blasting or processing methods did you work with?'],
    ['miningSystems','Which mine-planning, fleet, production, maintenance or reporting systems did you use?'],
    ['miningSafety','Which mine health and safety procedures, permits or risk controls applied to your work?'],
    ['miningCompliance','Which mine regulations, standards or site procedures did you follow?'],
    ['miningProduction','Which production, grade, recovery, downtime or cost measures did you monitor?'],
    ['miningMaintenance','What inspections, servicing, breakdown or maintenance duties did you perform?'],
    ['miningEnvironment','What environmental, rehabilitation, water or waste controls applied to your work?'],
    ['miningTeam','Which crews, contractors or technical teams did you work with or supervise?'],
    ['miningAuthority','Which operational or safety decisions could you make independently, and what required authorisation?'],
    ['miningCredentials','Which exact mining-related qualifications, licences, certificates or statutory appointments do you hold?'],
    ['miningOutcomes','What production, safety, quality or cost outcomes can you demonstrate?']
  ],
  infrastructure: [
    ['infrastructureType','Which infrastructure did you work on: roads, bridges, rail, water, sanitation, electricity, telecoms, public buildings or another type?'],
    ['infrastructureRole','What was your exact role and personal responsibility?'],
    ['infrastructureLifecycle','Were you involved in planning, design, construction, operations, maintenance or rehabilitation?'],
    ['infrastructureProjects','Which projects, assets or service areas did you work on?'],
    ['infrastructureScale','What project value, asset size, service area or work volume was within your scope?'],
    ['infrastructureTechnical','Which drawings, specifications, standards, asset records or technical documents did you use?'],
    ['infrastructureDelivery','Which work packages, contractors or delivery activities did you coordinate?'],
    ['infrastructureMaintenance','What inspection, repair, preventative maintenance or fault-response duties did you perform?'],
    ['infrastructureSystems','Which project, GIS, asset-management, engineering or reporting systems did you use?'],
    ['infrastructureQuality','Which quality checks, testing, commissioning or handover activities did you handle?'],
    ['infrastructureSafety','Which public, worker or site safety controls applied to your work?'],
    ['infrastructureStakeholders','Which communities, utilities, consultants, contractors or government bodies did you work with?'],
    ['infrastructureCompliance','Which technical, environmental, procurement or statutory requirements applied?'],
    ['infrastructureAuthority','What could you approve, instruct, certify or sign off, and what required another authority?'],
    ['infrastructureCredentials','Which exact technical qualifications, trade licences or professional registrations do you hold?'],
    ['infrastructureOutcomes','What service-delivery, reliability, quality, cost or completion outcomes can you evidence?']
  ],
  ngo: [
    ['ngoMission','What cause, community or development area did the organisation serve?'],
    ['ngoRole','What was your exact job title and personal responsibility?'],
    ['ngoProgramme','Which programme, project or service did you work on?'],
    ['ngoBeneficiaries','Which communities or beneficiary groups did you support, and at what scale?'],
    ['ngoActivities','Which field, advocacy, training, casework or service-delivery activities did you personally perform?'],
    ['ngoProjectCycle','Were you involved in needs assessment, programme design, implementation, monitoring or close-out?'],
    ['ngoFunding','Did you work with grants, donors, fundraising or proposal development? What was your role?'],
    ['ngoBudget','Did you manage, monitor or report on a programme budget? What value or scope?'],
    ['ngoMonitoring','Which monitoring, evaluation, accountability or learning methods and indicators did you use?'],
    ['ngoReporting','Which donor, funder, board or statutory reports did you prepare?'],
    ['ngoPartnerships','Which community groups, government departments, donors or partner organisations did you coordinate with?'],
    ['ngoSafeguarding','What safeguarding, consent, confidentiality or vulnerable-person protection procedures applied?'],
    ['ngoCompliance','Which grant conditions, organisational policies or regulatory requirements did you follow?'],
    ['ngoSystems','Which project-management, case-management, data-collection or finance systems did you use?'],
    ['ngoTeam','Did you supervise staff, volunteers or community workers? How many?'],
    ['ngoAuthority','Which programme or spending decisions could you make, and what required approval?'],
    ['ngoOutcomes','What measurable community, programme or fundraising outcomes can you evidence?']
  ],
  domesticWork: [
    ['domesticSetting','What type of household or domestic workplace did you work in?'],
    ['domesticRole','What was your exact role: housekeeper, cleaner, nanny, caregiver, cook, gardener or another role?'],
    ['domesticDuties','Which duties did you personally perform?'],
    ['domesticExperience','How long did you work in this role, and was it live-in, live-out, full-time or part-time?'],
    ['domesticPeople','Did you care for children, older persons or anyone needing additional support? Describe your duties without sharing private details.'],
    ['domesticRoutine','What daily, weekly or occasional routines were you responsible for?'],
    ['domesticEquipment','Which cleaning equipment, appliances, garden tools or other equipment could you use safely?'],
    ['domesticFood','Did you plan meals, cook, shop for groceries or manage household supplies?'],
    ['domesticSafety','How did you handle cleaning chemicals, food hygiene, household security and emergencies safely?'],
    ['domesticTrust','Were you entrusted with keys, alarm systems, pets, household purchases or other responsibilities? Which ones?'],
    ['domesticReferences','Can you provide a previous employer or reference who has agreed to be contacted?'],
    ['domesticAvailability','What days, hours and start arrangements can you work?'],
    ['domesticCredentials','Do you have relevant first-aid, childcare, caregiving, cooking or other training?'],
    ['domesticOutcomes','What positive feedback or reliable work outcomes can you describe?']
  ],
  government: [
    ['governmentSphere','Was the employer a national department, provincial department, municipality, public entity, state-owned company or another public institution?'],
    ['governmentDepartment','Which department, directorate or public-service function did you work in?'],
    ['governmentRole','What was your exact job title, occupational level if known, and personal responsibility?'],
    ['governmentMandate','Which public service, statutory mandate or government programme did your work support?'],
    ['governmentServiceUsers','Which members of the public, communities, businesses or internal clients did you serve?'],
    ['governmentWorkload','What volume of applications, cases, transactions, sites or service requests did you handle?'],
    ['governmentProcesses','Which administrative, operational, technical or frontline processes did you personally perform?'],
    ['governmentPolicy','Which legislation, regulations, policies or departmental procedures guided your work?'],
    ['governmentSystems','Which government, case-management, financial, records or service-delivery systems did you use?'],
    ['governmentProcurement','Did your role involve SCM, tenders, quotations, contract administration or supplier monitoring? Describe your exact part.'],
    ['governmentBudget','Did you prepare, monitor or report on public budgets or expenditure? What was your level of responsibility?'],
    ['governmentReporting','Which management, performance, statutory or audit reports did you prepare?'],
    ['governmentStakeholders','Which other departments, municipalities, public entities or community stakeholders did you work with?'],
    ['governmentControls','What records, audit trails, ethics, transparency or access-to-information controls applied?'],
    ['governmentAuthority','Which decisions could you make or recommend, and which required delegated authority or approval?'],
    ['governmentCredentials','Which exact qualifications, public-service training or professional registrations are relevant?'],
    ['governmentOutcomes','What measurable service-delivery, turnaround, compliance or programme outcomes can you evidence?']
  ],
  generalWorker: [
    ['workerEnvironment','What type of workplace did you work in: factory, warehouse, construction site, farm, mine, shop, office, household or another place?'],
    ['workerRole','What was your job title, or what kind of general work did you do?'],
    ['workerTasks','What tasks did you personally do during a normal working day?'],
    ['workerMaterials','What materials, products, stock or items did you handle?'],
    ['workerTools','Which tools, machines, equipment or vehicles did you use?'],
    ['workerPhysicalWork','Did the job involve lifting, carrying, standing, walking, cleaning, loading or outdoor work? Which tasks could you do?'],
    ['workerVolume','Approximately how much work did you handle in a shift or day?'],
    ['workerQuality','How did you check that the work was completed correctly?'],
    ['workerSafety','Which safety rules, protective equipment or hygiene procedures did you follow?'],
    ['workerTeam','Did you work alone or as part of a team? Did you ever guide or train others?'],
    ['workerShifts','Which shifts, hours, weekends or overtime did you work?'],
    ['workerReliability','Were you responsible for opening, closing, keys, stock, attendance records or completing a task by a deadline?'],
    ['workerEquipmentTraining','Did you receive training to operate equipment or perform specific tasks? Which training?'],
    ['workerCredentials','Do you hold any relevant licences, permits, certificates or practical training?'],
    ['workerAchievements','What work were you trusted to do well, or what positive feedback did you receive?']
  ],
  construction: [
    ['constructionSector','Which construction sector did you work in?'],
    ['constructionProjectTypes','What types of projects did you work on?'],
    ['constructionScope','What approximate project value or contract package was within your scope?'],
    ['constructionSiteScale','What site area or work quantities did you oversee, if relevant?'],
    ['constructionRole','What was your exact job title and role?'],
    ['constructionPlanning','Did you prepare or monitor construction programmes?'],
    ['constructionProcurement','Did you handle material or subcontractor procurement?'],
    ['constructionSubcontractors','How many subcontractors or trades did you coordinate?'],
    ['constructionProgress','How did you monitor site progress and productivity?'],
    ['constructionMeasurement','Did you measure completed work or quantities?'],
    ['constructionCertificates','Did you prepare, review or certify payment applications or certificates?'],
    ['constructionHandover','What handover or close-out duties did you perform?'],
    ['constructionTechnical','Which drawings, specifications or bills of quantities did you use?'],
    ['constructionSoftware','Which construction or planning software did you use?'],
    ['constructionSafety','What site safety responsibilities did you hold?'],
    ['constructionQuality','Which quality inspections or environmental controls did you perform?'],
    ['constructionCommercial','Did you manage variations, claims, valuations or cost reports?'],
    ['constructionAuthority','What could you instruct, certify or approve independently?'],
    ['constructionCredentials','Which exact trade, construction or professional registrations do you hold?'],
  ],
  manufacturing: [
    ['manufacturingSector','Which manufacturing sector or industry did you work in?'],
    ['manufacturingProducts','What products were manufactured at your site?'],
    ['manufacturingProcess','Which production processes or technologies were used?'],
    ['manufacturingScale','What production volumes did your operation handle?'],
    ['manufacturingShifts','How many shifts or production lines were in your scope?'],
    ['manufacturingRole','What was your exact role in production or operations?'],
    ['manufacturingResponsibilities','Which production, maintenance, quality or planning tasks did you personally own?'],
    ['manufacturingSystems','Which ERP, MES, SCADA or maintenance systems did you use?'],
    ['manufacturingMethods','Which lean, Six Sigma, 5S or continuous-improvement methods did you apply?'],
    ['manufacturingQuality','Which quality inspections or tests did you perform or manage?'],
    ['manufacturingTraceability','Did you manage traceability or non-conformance records?'],
    ['manufacturingSafety','Which machine-safety or occupational-health controls applied?'],
    ['manufacturingEnvironment','What environmental or hazardous-material controls applied?'],
    ['manufacturingMetrics','Which yield, scrap, downtime, throughput or OEE measures did you monitor?'],
    ['manufacturingOutcomes','What verified productivity, quality, safety or cost improvements did you contribute to?'],
    ['manufacturingAuthority','Which production, maintenance or shutdown decisions could you make independently?'],
  ],
  marine: [
    ['marineSector','Which part of the marine or maritime sector did you work in: shipping, ports, fishing, aquaculture, marine science, offshore operations or vessel services?'],
    ['marineRole','What was your exact role and what were you personally responsible for?'],
    ['marineVessel','Which vessel types, port facilities, marine equipment or offshore assets did you work with?'],
    ['marineOperations','Which operational tasks did you perform: navigation, deck work, engine-room duties, cargo handling, vessel maintenance, port operations or marine research?'],
    ['marineScale','What vessel size, cargo volume, operating area, crew size or project scale was within your responsibility?'],
    ['marineSafety','Which maritime safety procedures, emergency drills or risk controls did you follow?'],
    ['marineCompliance','Which maritime laws, flag-state, port-state, environmental or industry requirements applied to your work?'],
    ['marineCredentials','Which exact maritime licences, certificates, seafarer documents or professional registrations do you hold, and are they current?'],
    ['marineSystems','Which navigation, vessel-management, cargo, monitoring or technical systems did you use?'],
    ['marineMaintenance','Did you inspect, maintain, repair or monitor vessels, engines or marine equipment? Describe your role.'],
    ['marineEnvironment','Did your work involve pollution prevention, marine conservation, environmental monitoring or waste controls?'],
    ['marineCoordination','Which crew, port authorities, shipping agents, contractors or regulators did you coordinate with?'],
    ['marineAuthority','Which operational or safety decisions could you make independently, and what required a master, engineer or supervisor sign-off?'],
    ['marineOutcomes','What measurable operational, safety, research or service results can you evidence?'],
  ],
  aviation: [
    ['aviationSector','Which aviation area did you work in: airline operations, airport services, flight operations, aircraft maintenance, air traffic services, cargo or aviation support?'],
    ['aviationRole','What was your exact job title and what duties did you personally perform?'],
    ['aviationAircraft','Which aircraft types, fleets, airport facilities or aviation systems did you work with?'],
    ['aviationOperations','Which tasks did you handle: flight planning, dispatch, ground handling, passenger services, baggage, cargo, cabin services or maintenance?'],
    ['aviationScale','What flight, passenger, aircraft, cargo or maintenance volumes were in your scope?'],
    ['aviationSafety','Which aviation safety, security and emergency procedures did you follow or administer?'],
    ['aviationCompliance','Which civil aviation regulations, operating manuals or quality standards applied to your work?'],
    ['aviationCredentials','Which exact aviation licences, ratings, permits or professional certificates do you hold, and what is their current status?'],
    ['aviationSystems','Which reservation, departure-control, flight-planning, maintenance or air-traffic systems did you use?'],
    ['aviationTechnical','If you worked in aircraft maintenance or engineering, which aircraft systems and maintenance tasks were within your authorisation?'],
    ['aviationCoordination','Which pilots, cabin crew, engineers, ground teams, airport authorities or regulators did you coordinate with?'],
    ['aviationDisruptions','How did you handle delays, cancellations, diversions, safety incidents or operational disruptions?'],
    ['aviationAuthority','Which decisions could you make independently, and which required licensed or supervisory approval?'],
    ['aviationOutcomes','What measurable safety, punctuality, service, operational or maintenance results can you evidence?'],
  ],
  economics: [
    ['economicsField','Which area of economics did you work or study in: macroeconomics, microeconomics, development, labour, public finance, econometrics, trade or another specialism?'],
    ['economicsRole','What was your exact role, and was your work academic, policy-focused, commercial, public-sector or research-based?'],
    ['economicsQuestions','Which economic questions, markets, sectors or policy issues did you analyse?'],
    ['economicsMethods','Which methods did you use: statistical analysis, econometrics, forecasting, cost-benefit analysis, impact evaluation or qualitative research?'],
    ['economicsData','Which datasets, indicators or sources did you work with, and at what scale?'],
    ['economicsTools','Which analytical tools did you use, such as Stata, R, Python, EViews, MATLAB, Excel or other software?'],
    ['economicsModels','Which economic models, statistical techniques or forecasting methods did you apply?'],
    ['economicsOutputs','What did you produce: economic reports, forecasts, policy briefs, research papers, models or presentations?'],
    ['economicsStakeholders','Who used your analysis: executives, government departments, clients, researchers or the public?'],
    ['economicsImpact','Did your work inform a policy, investment, pricing, budget or business decision? Describe your contribution without overstating authority.'],
    ['economicsCredentials','What exact economics qualifications, research training or professional memberships do you hold?'],
    ['economicsOutcomes','What findings, forecast accuracy, research outputs or decisions influenced can you evidence?'],
  ],
  science: [
    ['scienceDiscipline','Which scientific discipline or subject did you work in?'],
    ['scienceSetting','Where did you do this work: a laboratory, field site, industrial facility, academic institution or regulatory environment?'],
    ['scienceMethods','Which experimental, analytical, sampling or research methods did you personally perform?'],
    ['scienceEquipment','Which laboratory instruments or specialist equipment did you operate?'],
    ['scienceSoftware','Which scientific software, databases or analytical platforms did you use?'],
    ['scienceCalibration','Did you calibrate or verify instruments and equipment?'],
    ['scienceQuality','Which quality-control or validation procedures did you follow?'],
    ['scienceSafety','Which biosafety, chemical-safety or other laboratory safety procedures did you follow?'],
    ['scienceChainCustody','Did your work require sample tracking or chain-of-custody records?'],
    ['scienceDataCollection','How did you collect and record scientific data?'],
    ['scienceDataAnalysis','How did you analyse or interpret the data?'],
    ['scienceDataReporting','How did you document or report your findings?'],
    ['scienceProjects','Which studies, tests or research projects did you contribute to?'],
    ['scienceProjectRole','What was your exact responsibility on those projects?'],
    ['scienceOutputs','Which reports, protocols, publications, datasets or technical deliverables did you produce?'],
    ['scienceCompliance','Which laboratory standards, ethical approvals or regulatory requirements applied to your work?'],
    ['scienceOutcomes','What findings or verified process improvements can you describe?'],
    ['scienceCredentials','What exact scientific qualifications, professional registrations or specialist certifications do you hold?']
  ],
  socialCare: [
    ['careSetting','Which social-care setting did you work in?'],
    ['careClientGroups','Which client groups did you support?'],
    ['careCaseload','What was your typical caseload or number of service users?'],
    ['careAssessments','Did you conduct assessments of service users or families?'],
    ['carePlans','Did you prepare or contribute to care or support plans?'],
    ['careInterventions','Which direct support or intervention activities did you personally perform?'],
    ['caseManagement','Did you manage cases from intake through follow-up or closure?'],
    ['careSafeguarding','What safeguarding responsibilities did you hold?'],
    ['mandatoryReporting','Were you responsible for mandatory reporting or escalating concerns?'],
    ['careConfidentiality','What confidentiality and record-protection duties applied?'],
    ['careCoordination','Which healthcare, education, government or NGO services did you coordinate with?'],
    ['careDocumentation','Which case notes, reports or statutory records did you prepare?'],
    ['careMethods','Which assessment frameworks or support approaches did you use?'],
    ['careOutcomes','What service-user or community outcomes can you describe without identifying anyone?'],
    ['careCredentials','What exact qualifications or professional registrations do you hold?'],
    ['careAuthority','Which decisions could you make within your role?'],
    ['careSupervision','Which decisions required a supervisor, clinician or statutory authority?'],
  ],
  security: [
    ['securityEnvironment','Which security environment did you work in?'],
    ['securitySites','How many sites or locations did you cover?'],
    ['securityShifts','Which shifts or operating hours did you cover?'],
    ['securityPersonnel','How many officers or personnel were within your responsibility?'],
    ['securityAssets','Which premises, access points or assets did you protect?'],
    ['securityDuties','Which patrol, access-control or monitoring duties did you personally perform?'],
    ['securityIncidentResponse','What was your role when a security incident occurred?'],
    ['securityInvestigations','Did you conduct or assist with investigations?'],
    ['securityRiskAssessment','Did you conduct security risk assessments?'],
    ['securitySystems','Which CCTV, alarm or access-control systems did you use?'],
    ['securityEvidence','Did you preserve or handle evidence or incident records?'],
    ['securityProcedures','Which legal requirements or emergency procedures did you follow?'],
    ['securityLeadership','Did you supervise or train security officers?'],
    ['securityReporting','Which incident or client reports did you prepare?'],
    ['securityOutcomes','What verified safety, loss-prevention or response-time outcomes can you evidence?'],
    ['securityCredentials','What exact PSIRA grade or other relevant certificates do you hold?'],
    ['securityAuthority','What actions were you authorised to take, and when were you required to escalate?'],
  ],
  administration: [
    ['adminIndustry','Which industry, department or office did you support?'],
    ['adminDepartment','Which department or office did you support?'],
    ['adminEnvironment','What type of office or service operation was it?'],
    ['adminWorkload','What volume of work did you handle?'],
    ['adminCallsBookings','How many calls, bookings or customer requests did you typically process?'],
    ['adminRecords','What records, invoices, orders or documents did you manage?'],
    ['adminScheduling','Did you manage calendars, appointments or schedules?'],
    ['adminCorrespondence','Did you prepare correspondence or formal documents?'],
    ['adminFiling','What filing or document-control duties did you perform?'],
    ['adminDataCapture','What data capture or database updates did you handle?'],
    ['adminProcurement','Did you raise purchase requests or assist with procurement?'],
    ['adminReception','Did you handle reception or front-desk duties?'],
    ['adminSystems','Which office, CRM, ERP or document systems did you use?'],
    ['adminAccuracy','How did you check data accuracy and protect confidential information?'],
    ['adminStakeholders','Which executives, teams, customers or suppliers did you support?'],
    ['adminReporting','Which minutes, reports or presentations did you prepare?'],
    ['adminImprovements','What process or turnaround improvements can you evidence?'],
    ['adminAuthority','Which tasks could you process independently, and which required approval?'],
  ],
  creativeMedia: [
    ['creativeDiscipline','Which creative or media discipline did you work in?'],
    ['creativeSpecialism','What was your specific specialisation within that discipline?'],
    ['creativePortfolio','Which portfolio pieces or projects best represent your work?'],
    ['creativeContribution','What did you personally create, edit, direct or produce?'],
    ['creativeTools','Which design, editing, production or publishing tools did you use?'],
    ['creativeBriefs','How did you interpret client, brand or editorial briefs?'],
    ['creativeConcepts','Did you develop original concepts or creative directions?'],
    ['creativeRevisions','How did you manage feedback and revision rounds?'],
    ['creativeApproval','Who approved final creative work?'],
    ['creativeDelivery','Which formats or channels did you deliver content for?'],
    ['creativeDeadlines','What deadlines or production schedules did you manage?'],
    ['creativeBudgets','Did you manage production budgets or costs?'],
    ['creativeTeams','Which production or creative specialists did you coordinate?'],
    ['creativeMetrics','Which audience or engagement measures were relevant to your work?'],
    ['creativeOutcomes','What published work, awards or measurable outcomes can be verified?'],
    ['creativeRights','What copyright, licensing, consent or usage-rights duties did you handle?'],
  ],
  agriculture: [
    ['agriSector','Which agricultural sector did you work in?'],
    ['agriOperation','What type of farm or agricultural operation was it?'],
    ['agriScale','What farm area, herd size or production scale was in your scope?'],
    ['agriCrops','Which crops or plant varieties did you work with, if applicable?'],
    ['agriLivestock','Which livestock or animal groups did you work with, if applicable?'],
    ['agriOperations','Which planting, harvesting, animal-care, irrigation or production tasks did you perform?'],
    ['agriMachinery','Which machinery or equipment did you operate?'],
    ['agriMethods','Which farm-management or precision-agriculture methods did you use?'],
    ['agriCompliance','Which animal-welfare, food-safety or chemical-handling standards applied?'],
    ['agriEnvironment','What environmental or water-management requirements did you follow?'],
    ['agriCommercial','Did you manage input costs, yields, procurement or sales?'],
    ['agriSystems','Which farm-management, GPS, inventory or traceability systems did you use?'],
    ['agriOutcomes','What verified yield, quality, animal-health or efficiency outcomes can you evidence?'],
    ['agriAuthority','Which operational or treatment decisions could you make independently?'],
    ['agriEscalation','Which decisions required an agronomist, veterinarian or manager?'],
  ],
  bankingInsurance: [
    ['financialServicesArea','Which financial-services area did you work in?'],
    ['financialServicesClients','Which client types or customer segments did you support?'],
    ['financialServicesVolumes','What account, policy, claim, loan or transaction volumes did you handle?'],
    ['financialServicesTasks','Which onboarding, lending, underwriting, claims or servicing duties did you perform?'],
    ['financialServicesCollections','Did you handle collections or debt recovery?'],
    ['financialServicesSystems','Which core banking, policy, claims, credit or CRM systems did you use?'],
    ['financialServicesCompliance','Which FICA/KYC, FAIS, POPIA or AML requirements applied to your role?'],
    ['financialServicesConduct','Which conduct, credit or insurance rules did you need to follow?'],
    ['financialServicesAnalysis','Did you perform affordability, credit, fraud, risk or claims analysis?'],
    ['financialServicesMethod','Which analysis methods or decision tools did you use?'],
    ['financialServicesService','How did you resolve customer complaints or escalations?'],
    ['financialServicesOutcomes','What verified portfolio, turnaround, loss or service outcomes can you evidence?'],
    ['financialServicesCredentials','What exact regulatory exams, licences or fit-and-proper status do you hold?'],
    ['financialServicesAuthority','What could you recommend or process?'],
    ['financialServicesApproval','Which transactions or decisions could you approve or sign off, and under what authority?'],
  ],
  energyEnvironment: [
    ['energyDomain','Which energy or environmental field did you work in?'],
    ['energyAssets','Which plants, networks, installations or environmental assets did you support?'],
    ['energyProjects','Which projects or sites were within your scope?'],
    ['energyResponsibilities','What was your exact role and personal responsibility?'],
    ['energyDesign','Did you perform design or engineering work?'],
    ['energyOperations','Which day-to-day operating duties did you perform?'],
    ['energyMaintenance','Did you perform or coordinate maintenance?'],
    ['energyMonitoring','What environmental or technical monitoring did you conduct?'],
    ['energyPermitting','Did you prepare or coordinate permits or regulatory submissions?'],
    ['energyAuditing','Did you conduct inspections or compliance audits?'],
    ['energyTools','Which software, monitoring systems, instruments or GIS tools did you use?'],
    ['energyStandards','Which engineering, environmental, safety or regulatory standards did you apply?'],
    ['energyPerformance','Which output, availability, efficiency, emissions, water or waste measures did you monitor?'],
    ['energyStakeholders','Which utilities, regulators, communities or contractors did you coordinate?'],
    ['energyOutcomes','What verified operational, environmental or project outcomes can you evidence?'],
    ['energyCredentials','What exact technical or professional qualifications and registrations do you hold?'],
    ['energyAuthority','Which operational or compliance decisions could you make independently?'],
  ],
  contactCentre: [
    ['contactCentreEmployer','Which contact centre, BPO provider or organisation did you work for?'],
    ['contactCentreDates','What were your employment dates?'],
    ['contactCentreOperation','Was the operation inbound, outbound, blended, email, chat, social support or back-office?'],
    ['contactCentreCampaign','Which campaign, product, service or client account did you support?'],
    ['contactCentreCustomerTypes','Who did you assist: consumers, businesses, public-service users or another group?'],
    ['contactCentreChannels','Which channels did you handle: telephone, email, live chat, messaging or social media?'],
    ['contactCentreVolume','Approximately how many calls, cases or customer interactions did you handle per shift or day?'],
    ['contactCentreSystems','Which CRM, ticketing, dialler, telephony or knowledge-base systems did you use?'],
    ['contactCentreResolution','What types of enquiries, complaints or problems could you resolve yourself?'],
    ['contactCentreEscalation','Which cases did you escalate, and to whom?'],
    ['contactCentreTargets','Which targets applied: handling time, quality score, first-contact resolution, sales, collections, service level or customer satisfaction?'],
    ['contactCentrePerformance','What were your typical results against those targets, if you know them?'],
    ['contactCentreQuality','How was call or case quality assessed, and what feedback or coaching did you receive?'],
    ['contactCentreCompliance','Which scripts, verification, POPIA, FICA, debt-collection or other compliance procedures applied to your work?'],
    ['contactCentreShift','What shifts, hours, weekend or public-holiday coverage did you work?'],
    ['contactCentreSupport','Did you coach colleagues, support new starters or handle team-leader duties? Describe your actual responsibility.'],
    ['contactCentreOutcomes','What service, sales, retention, collections or customer outcomes can you support with examples?'],
  ],
  driver: [
    ['driverEmployer','Which employer or operation did you drive for, and what was your exact job title?'],
    ['driverDates','What were your employment dates?'],
    ['driverWorkType','What did you transport: passengers, parcels, food, general freight, hazardous goods, construction materials or something else?'],
    ['driverVehicle','Which vehicle types did you operate, including size, weight class or configuration where known?'],
    ['driverLicence','Which South African driving licence code did you hold during this work?'],
    ['driverPdp','Did the role require a Professional Driving Permit (PrDP/PDP), and did you hold the relevant category?'],
    ['driverRoutes','Which routes or areas did you cover, and was the work local, long-distance, cross-border or scheduled?'],
    ['driverDistance','Approximately how far did you drive per shift, week or month?'],
    ['driverLoads','What load, passenger or delivery volumes did you handle? Include weights or capacity only if known.'],
    ['driverPlanning','How were routes, schedules, collections and delivery sequences planned?'],
    ['driverInspections','What pre-trip, post-trip, defect-reporting or vehicle inspection duties did you perform?'],
    ['driverSafety','Which road-safety, defensive-driving, fatigue, load-securing or passenger-safety procedures did you follow?'],
    ['driverRecords','Which documents or systems did you complete: trip sheets, logbooks, manifests, proof of delivery, fuel records or vehicle checklists?'],
    ['driverCustomerHandling','Did you interact with passengers, customers, dispatchers or receiving sites? What did you handle personally?'],
    ['driverIncidents','How did you report breakdowns, delays, accidents, route changes or delivery problems?'],
    ['driverEquipment','Did you operate forklifts, tail lifts, cranes, pallet jacks or other loading equipment? State any relevant licence or training.'],
    ['driverPerformance','Which measures applied: on-time delivery, fuel use, route completion, vehicle condition, customer service or incident rates?'],
    ['driverOutcomes','What safe-driving, delivery, passenger-service or operational results can you substantiate?'],
  ],
  emergencyServices: [
    ['emergencyEmployer','Which emergency service, organisation or station did you serve with?'],
    ['emergencyDates','What were your dates of service and your exact rank or job title?'],
    ['emergencyDiscipline','Was your work in firefighting, ambulance/EMS, rescue, emergency dispatch, disaster response or another service?'],
    ['emergencyCoverage','Which communities, facilities, routes or geographic area did your service cover?'],
    ['emergencyIncidents','What types of incidents did you respond to, within your training and authorised scope?'],
    ['emergencyRole','What did you personally do before, during and after an incident?'],
    ['emergencyProtocols','Which incident command, dispatch, triage, fireground, rescue or disaster protocols did you follow?'],
    ['emergencyEquipment','Which vehicles, communications systems and specialist equipment were you trained and authorised to use?'],
    ['emergencyMedicalScope','If you provided patient care, what was your exact registered or certified scope and level of practice?'],
    ['emergencySafety','How did you manage scene safety, PPE, hazards and risks to the public and colleagues?'],
    ['emergencyRecords','Which incident reports, patient records, dispatch logs or statutory records did you complete?'],
    ['emergencyTeamwork','Which agencies, hospitals, police, municipalities or other responders did you coordinate with?'],
    ['emergencyCredentials','Which current registrations, licences, certificates and response training do you hold?'],
    ['emergencyAuthority','Which decisions could you make independently, and which required a senior officer or clinician?'],
    ['emergencyOutcomes','What service improvements, response measures, training or operational outcomes can you evidence?'],
  ],
  telecommunications: [
    ['telecomEmployer','Which telecommunications provider, contractor or organisation did you work for?'],
    ['telecomDates','What were your dates and exact job title?'],
    ['telecomNetwork','Did you work on fibre, fixed-line, mobile, radio, satellite, data networks or customer premises?'],
    ['telecomWork','Did you install, splice, test, maintain, survey, design, configure or repair network infrastructure?'],
    ['telecomScale','What network, site, customer or installation volumes did you handle?'],
    ['telecomEquipment','Which splicing machines, OTDRs, power meters, test sets, routers, access equipment or tools did you use?'],
    ['telecomSystems','Which network management, provisioning, ticketing, GIS or configuration systems did you use?'],
    ['telecomStandards','Which technical standards, installation specifications and safety procedures did you follow?'],
    ['telecomFaults','Which faults or service interruptions could you diagnose and resolve yourself?'],
    ['telecomFieldSafety','What working-at-height, road-reserve, electrical, confined-space or public-safety controls applied?'],
    ['telecomQuality','How did you test, document and hand over completed installations or repairs?'],
    ['telecomCustomers','Did you work at customer premises or coordinate with network operators, municipalities and contractors?'],
    ['telecomAuthority','What work could you sign off or approve, and what required a supervisor?'],
    ['telecomCredentials','Which telecommunications, networking, electrical, working-at-height or industry credentials do you hold?'],
    ['telecomOutcomes','What installation, uptime, fault-resolution or service-quality results can you evidence?'],
  ],
  utilities: [
    ['utilityEmployer','Which electricity, water, sanitation, gas or municipal utility did you work for?'],
    ['utilityDates','What were your dates and exact job title?'],
    ['utilityService','Which service did you support: generation, transmission, distribution, metering, water treatment, wastewater, pipelines or customer operations?'],
    ['utilityAssets','Which plants, substations, networks, pumps, treatment works, meters or field assets did you work on?'],
    ['utilityDuties','What did you personally operate, inspect, maintain, repair, test or monitor?'],
    ['utilityScale','What capacity, service area, customer base or operational volumes were involved?'],
    ['utilitySystems','Which control-room, SCADA, GIS, maintenance, metering or asset-management systems did you use?'],
    ['utilitySafety','Which isolation, lockout/tagout, switching, confined-space, chemical or electrical safety procedures applied?'],
    ['utilityCompliance','Which technical standards, licences, environmental conditions or municipal requirements did you work under?'],
    ['utilityIncidents','How did you respond to outages, leaks, contamination, equipment failures or service interruptions?'],
    ['utilityQuality','Which water-quality, supply continuity, pressure, voltage, loss or reliability measures did you monitor?'],
    ['utilityStakeholders','Which regulators, municipalities, contractors, communities or customers did you coordinate with?'],
    ['utilityAuthority','Which operational decisions or permits were you authorised to approve?'],
    ['utilityCredentials','Which trade tests, licences, registrations, operator certificates or technical qualifications do you hold?'],
    ['utilityOutcomes','What reliability, safety, efficiency, service or maintenance outcomes can you evidence?'],
  ],
  religious: [
    ['religiousOrganisation','Which church, faith community, religious organisation or institution did you serve?'],
    ['religiousDates','What were your dates of service and your exact title or role?'],
    ['religiousTradition','Which faith tradition, denomination or community context is relevant to the role?'],
    ['religiousResponsibilities','What were your regular responsibilities: worship, teaching, pastoral care, counselling, outreach, administration or leadership?'],
    ['religiousCommunity','Which congregation or community did you serve, and approximately how many people were involved?'],
    ['religiousProgrammes','Which services, youth programmes, community projects, events or outreach activities did you organise?'],
    ['religiousPastoral','What pastoral support did you provide, and how did you handle confidentiality and appropriate referrals?'],
    ['religiousGovernance','What governance, safeguarding, financial-control or organisational policies did you follow?'],
    ['religiousTeam','Did you supervise staff, volunteers, ministry teams or committees? Describe your actual authority.'],
    ['religiousAdministration','Which records, schedules, budgets, facilities or communications did you manage?'],
    ['religiousPartnerships','Which community groups, charities, schools or public services did you work with?'],
    ['religiousCredentials','What theological education, ministry training, ordination or other credentials do you hold, if relevant?'],
    ['religiousOutcomes','What community, service, programme or organisational outcomes can you describe without overstating impact?'],
  ],
  corrections: [
    ['correctionsEmployer','Which correctional facility, probation service or public-safety organisation employed you?'],
    ['correctionsDates','What were your dates and exact rank or job title?'],
    ['correctionsSetting','Was your work in custody, rehabilitation, parole, probation, community corrections or community safety?'],
    ['correctionsPopulation','Which population or case types did you work with, within your assigned role?'],
    ['correctionsDuties','What duties did you personally perform during shifts, supervision, case management or rehabilitation?'],
    ['correctionsProcedures','Which legislation, standing orders, operational procedures or case-management frameworks applied?'],
    ['correctionsSafety','What security, search, incident prevention, de-escalation and personal-safety responsibilities did you hold?'],
    ['correctionsRecords','Which occurrence books, case files, reports, risk assessments or electronic systems did you maintain?'],
    ['correctionsRehabilitation','Did you support education, skills development, reintegration, parole conditions or rehabilitation programmes? How?'],
    ['correctionsStakeholders','Which courts, police, social workers, families, service providers or community organisations did you coordinate with?'],
    ['correctionsAuthority','Which decisions could you make independently, and which required a supervisor or authorised official?'],
    ['correctionsCredentials','Which correctional, security, probation, first-aid or other relevant training and credentials do you hold?'],
    ['correctionsOutcomes','What safety, compliance, rehabilitation or case-management outcomes can you evidence?'],
  ],
  consulting: [
    ['consultingEmployer','Which consulting firm, client organisation or independent practice did you work with?'],
    ['consultingDates','What were your dates and exact role?'],
    ['consultingDiscipline','What type of consulting did you provide: management, strategy, operations, technology, finance, HR, engineering, policy or another specialism?'],
    ['consultingClients','Which sectors and types of clients did you serve? Do not disclose confidential client information.'],
    ['consultingProblem','What business or operational problems were clients asking you to solve?'],
    ['consultingMethods','Which diagnostic, research, analytical, process-improvement or change methods did you use?'],
    ['consultingDeliverables','What did you personally produce: analysis, recommendations, business cases, models, designs, implementation plans or reports?'],
    ['consultingTools','Which software, data sources, frameworks or specialist tools did you use?'],
    ['consultingEngagement','What was the duration, scale and scope of a typical engagement?'],
    ['consultingImplementation','Were you responsible for recommendations only, implementation, or measurable benefits after implementation?'],
    ['consultingStakeholders','Which executives, managers, employees, regulators or external partners did you work with?'],
    ['consultingCommercial','Did you contribute to proposals, bids, fees, budgets, account growth or business development? State your role.'],
    ['consultingLeadership','Did you lead workstreams or teams? What decisions and deliverables were yours?'],
    ['consultingOutcomes','What measurable client outcomes can you evidence, and how were they measured?'],
  ],
  executiveLeadership: [
    ['executiveOrganisation','Which organisation, business unit or public entity did you lead?'],
    ['executiveDates','What were your dates and exact title?'],
    ['executiveMandate','What was your formal mandate, reporting line and delegated authority?'],
    ['executiveScale','What was the organisation or division scale: revenue or budget range, headcount, sites and geographic reach?'],
    ['executiveStrategy','Which strategy, business plan or transformation agenda were you accountable for?'],
    ['executivePnl','Were you accountable for profit and loss, budgets, capital allocation or financial performance? Specify the scope.'],
    ['executiveOperations','Which functions, services, products or operations reported to you directly or indirectly?'],
    ['executiveGovernance','Which board, shareholder, audit, risk, regulatory or public-sector governance structures did you report to?'],
    ['executivePeople','How many direct and indirect reports did you lead, and which senior roles reported to you?'],
    ['executiveRisk','Which material operational, financial, legal, people or reputational risks were within your remit?'],
    ['executiveTransformation','Which restructures, growth initiatives, turnarounds, mergers or major change programmes did you lead?'],
    ['executiveStakeholders','Which board members, investors, unions, regulators, government bodies or strategic partners did you engage?'],
    ['executiveDecisions','Which decisions could you approve personally, and which required board, shareholder or delegated approval?'],
    ['executivePerformance','Which KPIs and reporting measures were used to assess your performance?'],
    ['executiveOutcomes','What results did you personally deliver? Include baseline, timeframe and evidence where possible.'],
  ],
  commercialCleaning: [
    ['cleaningSetting','What type of site did you clean or service: offices, malls, hospitals, schools, factories, hotels, public facilities or another environment?'],
    ['cleaningRole','What was your exact cleaning role, and were you employed directly or by a cleaning contractor?'],
    ['cleaningScope','Which areas and surfaces were included in your cleaning schedule?'],
    ['cleaningMethods','Which cleaning methods, machines and equipment did you personally use?'],
    ['cleaningChemicals','Which cleaning products or chemical systems did you use, and how did you follow dilution and safety instructions?'],
    ['cleaningStandards','Which hygiene, infection-control, food-safety or site-specific standards applied to your work?'],
    ['cleaningSchedule','What areas or tasks did you complete per shift, and how was the work scheduled?'],
    ['cleaningWaste','How did you sort, remove or record general, recyclable, clinical or hazardous waste where applicable?'],
    ['cleaningInspections','Who inspected your work, and how were defects or missed tasks recorded and corrected?'],
    ['cleaningMachinery','Were you trained or authorised to operate floor machines, pressure washers, lifts or other specialist equipment?'],
    ['cleaningSupervision','Did you allocate work, supervise cleaners, train staff or check attendance? State the team size.'],
    ['cleaningStock','Did you control cleaning stock, issue supplies or report shortages?'],
    ['cleaningSafety','How did you manage wet-floor risks, PPE, chemical exposure, sharps or other site hazards?'],
    ['cleaningOutcomes','What service quality, inspection, productivity or customer results can you describe?']
  ],
  warehouseOperations: [
    ['warehouseType','What type of warehouse or distribution operation was it: retail, FMCG, manufacturing, cold-chain, e-commerce, pharmaceutical or another sector?'],
    ['warehouseRole','What was your exact warehouse or inventory role?'],
    ['warehouseGoods','What products, materials or stock categories did you handle?'],
    ['warehouseFlow','Which processes did you personally handle: receiving, put-away, replenishment, picking, packing, dispatch or returns?'],
    ['warehouseVolume','What approximate order, item, pallet or shipment volumes did you process per shift or day?'],
    ['warehouseSystems','Which WMS, ERP, barcode-scanning or stock-control systems did you use?'],
    ['warehouseAccuracy','How were picking accuracy, stock accuracy or order completeness measured?'],
    ['warehouseEquipment','Which equipment did you operate, and what licences or authorisations did you hold?'],
    ['warehouseInventory','Did you conduct cycle counts, stocktakes, investigate variances or manage expiry and batch controls?'],
    ['warehouseDispatch','How did you check orders, documents, loading, manifests or proof of delivery before dispatch?'],
    ['warehouseSafety','Which manual-handling, racking, vehicle-separation, cold-chain or workplace safety procedures applied?'],
    ['warehouseTeam','Did you train, allocate or supervise warehouse staff? How many people?'],
    ['warehouseImprovement','Did you help reduce picking errors, stock losses, damage, delays or downtime? Give an example.'],
    ['warehouseAuthority','Which stock adjustments, dispatch holds or operational decisions could you make, and which needed approval?']
  ],
  facilitiesManagement: [
    ['facilitiesPortfolio','What type and scale of facilities did you support: offices, campuses, hospitals, shopping centres, industrial sites, residential buildings or public facilities?'],
    ['facilitiesRole','What was your exact facilities, building-operations or maintenance role?'],
    ['facilitiesAssets','Which building systems and assets were within your scope: HVAC, lifts, generators, electrical, plumbing, fire systems, access control or building fabric?'],
    ['facilitiesServices','Which hard or soft services did you manage or coordinate, such as maintenance, cleaning, security, landscaping or waste?'],
    ['facilitiesMaintenance','How did you plan, log, prioritise and close preventive and reactive maintenance work?'],
    ['facilitiesContractors','Which contractors or service providers did you coordinate, and how did you monitor their performance?'],
    ['facilitiesCompliance','Which statutory inspections, certificates, health and safety requirements or building compliance duties applied?'],
    ['facilitiesBudgets','Did you manage operating budgets, maintenance spend, quotations, purchase orders or service contracts? State your authority.'],
    ['facilitiesSystems','Which CAFM, CMMS, building-management, access-control or helpdesk systems did you use?'],
    ['facilitiesIncidents','How did you respond to breakdowns, outages, leaks, fire-system faults or other facility incidents?'],
    ['facilitiesOccupants','How did you handle tenant, employee, customer or public-service requests and complaints?'],
    ['facilitiesTeam','How many technicians, cleaners, security staff or contractors did you coordinate or supervise?'],
    ['facilitiesPerformance','Which service levels, uptime, response times, energy use or maintenance KPIs did you monitor?'],
    ['facilitiesAuthority','Which work could you approve or sign off, and what required a competent person or senior approval?'],
    ['facilitiesOutcomes','What measurable improvements in uptime, safety, cost, compliance or service did you achieve?']
  ],
  wasteManagement: [
    ['wasteSetting','Which waste operation did you work in: municipal collection, commercial services, landfill, recycling, transfer station, hazardous waste or another setting?'],
    ['wasteRole','What was your exact role, and which duties did you personally perform?'],
    ['wasteStreams','Which waste streams did you handle: general, recyclable, organic, construction, healthcare or hazardous waste?'],
    ['wasteProcess','Which stages did you work on: collection, weighing, sorting, processing, treatment, storage, transport or disposal?'],
    ['wasteScale','What daily or weekly tonnage, routes, sites or customer volumes were within your scope?'],
    ['wasteEquipment','Which vehicles, plant, machinery or specialist equipment did you operate?'],
    ['wasteRecords','Which weighbridge, manifest, tracking or waste-transfer records did you complete?'],
    ['wasteCompliance','Which permits, licences, waste classifications or environmental requirements applied to your work?'],
    ['wasteSafety','How did you manage hazardous materials, PPE, exposure, spills, fire risks or site safety?'],
    ['wasteEnvironmental','How did you prevent pollution, contamination, illegal dumping or damage to the environment?'],
    ['wasteCustomers','Did you coordinate with municipalities, businesses, residents, contractors or recycling partners?'],
    ['wasteTeam','Did you allocate routes, supervise teams or monitor contractor performance? State the team size.'],
    ['wastePerformance','Which collection reliability, diversion, recovery, contamination or service measures did you monitor?'],
    ['wasteAuthority','Which operational, safety or compliance decisions could you make, and what required escalation?'],
    ['wasteOutcomes','What measurable improvements in service, recovery, safety, cost or environmental performance can you evidence?']
  ],
  insuranceOperations: [
    ['insuranceBusiness','Did you work for an insurer, underwriting manager, brokerage, administrator, reinsurer or another insurance business?'],
    ['insuranceClass','Which insurance classes did you handle: life, funeral, health, motor, property, commercial, liability, travel or another class?'],
    ['insuranceRole','What was your exact role and which part of the policy or claims lifecycle did you handle?'],
    ['insuranceProducts','Which products, policy types or client segments did you support?'],
    ['insuranceVolume','Approximately how many policies, quotes, renewals or claims did you process in a typical period?'],
    ['insuranceUnderwriting','Did you gather risk information, assess risks, apply underwriting rules or recommend terms? Describe your authority.'],
    ['insuranceClaims','Did you register, assess, investigate, validate, negotiate or settle claims? Which steps were yours?'],
    ['insuranceBrokerService','If you worked in a brokerage, how did you obtain quotations, compare cover, advise within your authorised role or service renewals?'],
    ['insuranceSystems','Which policy administration, broker, claims, rating or CRM systems did you use?'],
    ['insuranceCompliance','Which FAIS, PPR, TCF, FICA/KYC, POPIA or insurer-specific requirements applied to your work?'],
    ['insuranceConduct','How did you handle disclosures, exclusions, complaints, cancellations or vulnerable customers?'],
    ['insuranceFraud','Did you identify or refer suspected fraud, non-disclosure or unusual claims? What was your role?'],
    ['insuranceTargets','Were you measured on sales, retention, loss ratio, claims turnaround, quality or service targets?'],
    ['insuranceCredentials','What exact RE exams, class-of-business training, product-specific training or regulatory status do you hold?'],
    ['insuranceAuthority','What could you quote, recommend, bind, decline, amend or settle independently, and what needed approval?'],
    ['insuranceOutcomes','What measurable results in retention, turnaround, quality, portfolio performance or customer service can you evidence?']
  ],
  informalTrading: [
    ['informalBusinessType','What kind of informal business or trading did you do: spaza shop, street stall, market trading, food sales, mobile selling, family shop or something else?'],
    ['informalBusinessDuration','For how long did you do this, and was it full-time, part-time or occasional?'],
    ['informalProducts','Which products or services did you sell or provide?'],
    ['informalCustomers','Who were your customers, and roughly how many did you serve on a typical day or week?'],
    ['informalPurchasing','Did you source stock or materials yourself? Where did you buy them, and how did you choose quantities or suppliers?'],
    ['informalStock','How did you track stock, prevent shortages, manage spoilage or handle unsold goods?'],
    ['informalSales','How did you price products, promote the business and handle customer questions or complaints?'],
    ['informalPayments','Which payment methods did you accept, and how did you keep track of sales and money received?'],
    ['informalOperations','Which daily tasks did you personally handle, such as opening, setup, cleaning, preparation, deliveries or closing?'],
    ['informalRecords','Did you keep sales, stock, expense or customer records? What method did you use?'],
    ['informalPeople','Did anyone help you? If so, how many people, and did you allocate or supervise their work?'],
    ['informalChallenges','What problems did you regularly solve, such as supplier delays, cash shortages, stock loss or customer issues?'],
    ['informalResults','What can you honestly quantify: typical sales, customer numbers, stock handled, repeat customers or time operating? Estimates are acceptable if clearly described as estimates.']
  ],
  selfEmployment: [
    ['selfEmploymentService','What service, trade or business did you operate, and what work did customers pay you to do?'],
    ['selfEmploymentDuration','When did you start, and is the business still operating? Was it full-time or alongside other work?'],
    ['selfEmploymentClients','Who were your typical customers, and how did you find or win work?'],
    ['selfEmploymentDelivery','How did you plan, quote, schedule and complete each job or project?'],
    ['selfEmploymentTools','Which tools, equipment, vehicles, software or materials did you use?'],
    ['selfEmploymentFinance','Did you prepare quotes, invoices, track expenses or manage payments? Which tasks did you personally handle?'],
    ['selfEmploymentSuppliers','Did you buy materials or work with suppliers or subcontractors? Describe your role.'],
    ['selfEmploymentQuality','How did you check the quality of your work and handle callbacks, complaints or rework?'],
    ['selfEmploymentCompliance','Were any licences, permits, safety rules, registrations or customer-site requirements relevant? State only those that applied.'],
    ['selfEmploymentCapacity','How many jobs or customers could you typically handle in a week or month?'],
    ['selfEmploymentPeople','Did you employ, subcontract or coordinate anyone? How many, and what did you personally supervise?'],
    ['selfEmploymentEvidence','What completed jobs, repeat customers, references, portfolio items or measurable results demonstrate your work?']
  ],
  freelanceWork: [
    ['freelanceServices','What services did you provide as a freelancer or gig worker, and what deliverables did clients receive?'],
    ['freelanceClients','What types of clients did you serve, and how did you find them?'],
    ['freelanceProjects','Describe a typical assignment from brief to delivery. What parts did you personally complete?'],
    ['freelanceTools','Which professional tools, platforms, equipment or software did you use?'],
    ['freelanceScope','How many projects or clients did you usually handle at once, and what were the typical deadlines?'],
    ['freelanceCommercial','Did you quote fees, agree scope, invoice clients or manage revisions? Which responsibilities were yours?'],
    ['freelanceQuality','How did you manage client feedback, quality checks, confidentiality and changes to the brief?'],
    ['freelanceResults','Which completed projects, repeat clients, testimonials or portfolio examples can demonstrate your capability?']
  ],
  general: [
    ['employerAndTitle','Which employer did you work for, and what was your exact job title?'],
    ['dates','What were your employment dates?'],
    ['workEnvironment','Which industry and type of workplace or operation was it?'],
    ['department','Which department or function did you work in?'],
    ['coreResponsibilities','What were your main day-to-day responsibilities?'],
    ['personalTasks','Which of those tasks did you personally perform?'],
    ['toolsAndSystems','Which specialist tools, equipment, software or systems did you use?'],
    ['independentWork','Which tasks could you perform independently?'],
    ['teamLeadership','Did you lead, supervise, train or coordinate other people?'],
    ['teamSize','How many people did you lead or coordinate?'],
    ['scopeAndScale','What was the scale of your work in terms of customers, cases, projects, budgets, assets or volumes?'],
    ['qualityStandards','Which quality or operational standards did you apply?'],
    ['safetyCompliance','Which safety or regulatory requirements applied to your work?'],
    ['decisionAuthority','Which decisions could you make independently?'],
    ['approvalLimits','Which decisions required a manager or another authorised person to approve?'],
    ['stakeholders','Which internal or external stakeholders did you work with?'],
    ['personalContribution','What did you personally handle in those working relationships?'],
    ['achievements','What results, improvements, recognition or awards did you achieve?'],
    ['achievementEvidence','What figures or other evidence support those results?'],
  ]
};

export function getWorkHistoryQuestions(state = {}) {
  const profile = state.data || {};
  // Specialist question banks are selected from the intended occupation only.
  // Candidate answers describe duties, not a change of profession.
  const role = String(profile.targetRole || '');
  const rules = [
    ['architecture', /\b(architect|architecture|architectural technologist|sacap)\b/i],
    ['engineering', /\b(engineer|engineering|civil|mechanical|electrical|structural|chemical|mining engineer)\b/i],
    ['retail', /\b(retail|store|shop|supermarket|wholesale|fmcg|department manager|store manager|branch manager|merchandis)\b/i],
    ['hr', /\b(hr|human resources|people and culture|talent acquisition|recruiter|recruitment|employee relations|hr business partner)\b/i],
    ['procurement', /\b(procurement|purchasing|buyer|sourcing|supply officer|category manager|tender specialist)\b/i],
    ['fashion', /\b(fashion|fashion designer|fashion stylist|fashion buyer|fashion merchandiser|garment technologist|pattern maker|pattern cutter|fashion production|clothing designer)\b/i],
    ['beauty', /\b(beauty therapist|beautician|esthetician|aesthetician|skin therapist|nail technician|lash technician|brow technician|makeup artist|make-up artist|salon therapist|spa therapist)\b/i],
    ['personalCare', /\b(personal care|groomer|barber|hairdresser|hairstylist|hair stylist|personal grooming|pedicurist|manicurist)\b/i],
    ['automotive', /\b(automotive|auto mechanic|car mechanic|motor mechanic|motor technician|vehicle technician|auto electrician|panel beater|spray painter|tyre technician|wheel alignment|service advisor|parts interpreter|vehicle assessor|diesel mechanic)\b/i],
    ['animal', /\b(animal care|animal welfare|animal attendant|animal handler|animal technician|veterinary|vet nurse|veterinary nurse|kennel attendant|kennel hand|animal shelter|animal trainer|dog trainer|dog groomer|horse groomer|stable hand|equine|wildlife rehabilitat|zookeeper|zoo keeper)\b/i],
    ['home', /\b(interior designer|interior decorator|home stager|home improvement|home maintenance|handyman|domestic cleaner|residential maintenance|home services|home organiser|home organizer)\b/i],
    ['garden', /\b(gardener|garden maintenance|landscaper|landscaping|groundskeeper|groundsman|horticulturist|arborist|tree surgeon|irrigation technician|nursery worker)\b/i],
    ['leisure', /\b(leisure|recreation|recreation officer|recreation manager|resort activities|club activities|leisure centre|recreation centre|visitor attraction)\b/i],
    ['outdoor', /\b(outdoor|adventure guide|adventure instructor|outdoor instructor|field guide|nature guide|trail guide|hiking guide|wilderness guide|park ranger|conservation guide|camp leader)\b/i],
    ['lifestyle', /\b(lifestyle|lifestyle manager|lifestyle consultant|personal stylist|image consultant|personal shopper|wardrobe consultant|lifestyle coordinator)\b/i],
    ['entertainment', /\b(entertainment|performer|musician|actor|actress|dancer|theatre|theater|stage manager|sound technician|lighting technician|stage technician|event production|concert|talent manager|artist manager|gaming host|venue manager)\b/i],
    ['educational', /\b(early childhood development|ecd|tutor|tutoring|facilitator|learning support|education assistant|teaching assistant|training facilitator|skills development|vocational trainer|assessor|moderator|training officer|instructional designer|learning designer)\b/i],
    ['academia', /\b(academic|professor|dean|faculty|university tutor|academic administrator|research fellow|postdoctoral|postdoc|higher education)\b/i],
    ['media', /\b(journalist|editor|subeditor|newsreader|presenter|broadcaster|broadcast|producer|film|television|radio|podcast|videographer|video editor|camera operator|sound engineer|media officer|media producer|photojournalist|photographer|production assistant)\b/i],
    ['research', /\b(researcher|research analyst|research assistant|research officer|research coordinator|research manager|market researcher|social researcher|policy researcher|field researcher|research consultant|principal investigator)\b/i],
    ['factory', /\b(factory|production operator|machine operator|plant operator|assembly operator|line operator|process operator|production worker|production supervisor|production manager|plant manager|factory manager|packaging operator|quality controller|quality inspector)\b/i],
    ['wellness', /\b(wellness|wellbeing|well-being|nutrition coach|nutritionist|massage therapist|holistic therapist|wellness practitioner|lifestyle coach|health coach|rehabilitation assistant)\b/i],
    ['lecturer', /\b(lecturer|university lecturer)\b/i],
    ['marketing', /\b(marketer|marketing|brand manager|digital marketing|communications|public relations|content strategist)\b/i],
    ['financialAnalysis', /\b(financial analyst|finance analyst|fp&a|investment analyst|credit analyst|treasury analyst|risk analyst|financial planning)\b/i],
    ['accounting', /\b(accountant|accounting|bookkeeper|auditor|tax practitioner|payroll officer|financial controller)\b/i],
    ['it', /\b(software developer|software engineer|application developer|web developer|programmer|it specialist|systems analyst|data analyst|data engineer|cybersecurity|network engineer|cloud engineer|devops|qa engineer|it support)\b/i],
    ['healthcare', /\b(nurse|doctor|medical officer|clinician|physiotherapist|occupational therapist|pharmacist|radiographer|registered dietitian|dietitian|clinical|healthcare|paramedic)\b/i],
    ['legal', /\b(attorney|lawyer|advocate|paralegal|legal assistant|legal secretary|legal adviser|legal counsel|conveyancer)\b/i],
    ['projectManagement', /\b(project manager|programme manager|program manager|project coordinator|scrum master|pmo)\b/i],
    ['driver', /\b(driver|driving|truck driver|bus driver|taxi driver|minibus driver|delivery driver|courier driver|chauffeur|forklift operator|heavy vehicle operator|professional driver)\b/i],
    ['commercialCleaning', /\b(commercial cleaner|office cleaner|industrial cleaner|school cleaner|hospital cleaner|cleaning supervisor|cleaning team leader|janitorial|contract cleaning|commercial cleaning|industrial cleaning|cleaning services manager)\b/i],
    ['warehouseOperations', /\b(warehouse operative|warehouse assistant|warehouse clerk|warehouse supervisor|warehouse team leader|warehouse manager|inventory controller|stock controller|stock clerk|picker packer|pick packer|order picker|dispatch clerk|receiving clerk|goods receiving|goods receiver|stores controller|stores assistant|distribution centre operative)\b/i],
    ['facilitiesManagement', /\b(facilities manager|facilities coordinator|facilities officer|facilities supervisor|building manager|building operations|maintenance planner|maintenance coordinator|maintenance supervisor|property facilities|hard services|soft services|estate facilities)\b/i],
    ['wasteManagement', /\b(waste management|waste collector|waste collection|waste operations|waste officer|waste manager|waste supervisor|recycling operator|recycling supervisor|recycling manager|landfill operator|landfill manager|weighbridge operator|refuse collector|refuse removal|waste treatment|hazardous waste|waste minimisation|waste minimization)\b/i],
    ['insuranceOperations', /\b(insurance broker|broker consultant|insurance consultant|insurance underwriter|underwriting assistant|underwriting manager|claims assessor|claims handler|claims administrator|claims manager|insurance administrator|policy administrator|policy servicing|insurance sales|short[- ]term insurance|long[- ]term insurance|funeral policy|reinsurance)\b/i],
    ['logistics', /\b(logistics|supply chain|warehouse manager|fleet manager|dispatcher|transport manager|distribution)\b/i],
    ['contactCentre', /\b(call centre|call center|contact centre|contact center|bpo|customer support agent|customer service representative|customer care agent|collections agent|telesales agent|telemarketing agent)\b/i],
    ['emergencyServices', /\b(firefighter|fire service|fire and rescue|paramedic|emergency medical|ems|ambulance officer|emergency dispatcher|emergency call taker|rescue technician|disaster response|search and rescue)\b/i],
    ['telecommunications', /\b(telecommunications|telecoms|fibre technician|fiber technician|fibre installer|fiber installer|fibre splicer|network installer|radio network|cellular network|mobile network|broadband technician|field service technician)\b/i],
    ['utilities', /\b(utility|utilities|water operator|wastewater operator|water treatment operator|sewerage|electricity distribution|power line|lineworker|linesman|meter technician|substation operator|electricity technician|gas network)\b/i],
    ['religious', /\b(pastor|minister|priest|imam|rabbi|faith leader|religious leader|chaplain|church administrator|ministry leader|worship leader|youth pastor)\b/i],
    ['corrections', /\b(correctional|prison officer|correctional officer|warder|probation officer|parole officer|community corrections|corrections supervisor|community safety officer)\b/i],
    ['consulting', /\b(consultant|consulting|management consultant|strategy consultant|business analyst|organisational development|organizational development|change consultant|process improvement consultant|transformation consultant)\b/i],
    ['executiveLeadership', /\b(ceo|chief executive|chief financial officer|cfo|chief operating officer|coo|managing director|executive director|non[- ]executive director|general manager|group executive|chief technology officer|cto|chief information officer|cio|chief human resources officer|chro)\b/i],
    ['sales', /\b(sales|account executive|business development|key account manager|sales representative)\b/i],
    ['fitness', /\b(personal trainer|fitness instructor|fitness coach|strength and conditioning|gym manager|group exercise|wellness coach)\b/i],
    ['property', /\b(property manager|property portfolio manager|property management|facilities manager|building manager|estate manager|body corporate|sectional title|residential portfolio|commercial property manager)\b/i],
    ['technology', /\b(product manager|product owner|ux designer|ui designer|user experience|user interface|machine learning|artificial intelligence|ai engineer|data scientist|database administrator|solutions architect|technical architect|telecommunications|telecoms|platform engineer|site reliability|technical support)\b/i],
    ['sports', /\b(sports|sports coach|coach|athlete|sports administrator|sports manager|referee|umpire|scout|performance analyst|sports scientist|sports development)\b/i],
    ['realEstate', /\b(real estate|estate agent|property practitioner|property broker|letting agent|leasing consultant|property sales|commercial broker|property valuer)\b/i],
    ['occupationalSafety', /\b(occupational health and safety|ohs officer|health and safety officer|safety officer|safety manager|safety supervisor|hse officer|hseq|sheq|safety coordinator|safety practitioner|safety representative)\b/i],
    ['mining', /\b(mining|mine worker|mining operator|miner|underground worker|shaft|mine supervisor|mine manager|rock drill operator|stoping|mineral processing|metallurgy|ventilation officer|mine surveyor|mine geologist)\b/i],
    ['infrastructure', /\b(infrastructure|roads? maintenance|roadworks|water infrastructure|water treatment|sanitation|sewerage|electricity distribution|power distribution|rail infrastructure|bridge maintenance|public works|civil infrastructure|municipal infrastructure)\b/i],
    ['ngo', /\b(ngo|npo|non[- ]profit|non[- ]governmental|development organisation|development organization|community organisation|community organization|humanitarian|programme officer|program officer|fundraising officer|donor relations|monitoring and evaluation|m\\&e officer|fieldworker|field worker)\b/i],
    ['domesticWork', /\b(domestic worker|housekeeper|household worker|nanny|au pair|home cleaner|domestic cleaner|garden worker|household cook)\b/i],
    ['government', /\b(government|public service|public servant|civil servant|municipal|municipality|provincial department|national department|public entity|state[- ]owned|public administration|ward clerk|licensing officer|community development worker)\b/i],
    ['generalWorker', /\b(general worker|general labourer|general laborer|labourer|laborer|cleaner|cleaning staff|packer|picker|loader|offloader|store assistant|factory hand|production worker|farm worker|groundsman|groundskeeper|handyman assistant)\b/i],
    ['construction', /\b(construction|quantity surveyor|site agent|site manager|foreman|contracts manager|estimator|construction supervisor|construction planner)\b/i],
    ['manufacturing', /\b(manufactur|production manager|production supervisor|process technician|quality controller|quality assurance|plant manager|industrial engineer)\b/i],
    ['science', /\b(scientist|laboratory|lab technician|research scientist|chemist|biologist|microbiologist|geologist|environmental scientist|researcher)\b/i], 
    ['marine', /\b(marine|maritime|seafarer|seaman|deck officer|ship engineer|port operations|harbour|harbor|shipping|naval architect|aquaculture|fishing vessel)\b/i],
    ['droneAviation', /\b(drone|uav|uas|unmanned aerial|remote pilot|drone pilot|drone operator|rpas)\b/i],
    ['aviation', /\b(aviation|pilot|flight attendant|cabin crew|aircraft|airline operations|flight dispatcher|air traffic controller|ground handling|airport operations|avionics|aeronautical)\b/i],
    ['economics', /\b(economist|economics|economic analyst|econometrician|development economist|labour economist|policy economist)\b/i],
    ['care', /\b(care worker|caregiver|childcare worker|child minder|nanny|au pair|elderly care|home-based care|home carer|disability support worker|personal care assistant|early childhood development practitioner|ecd practitioner)\b/i],
    ['socialCare', /\b(social worker|counsellor|counselor|community development|case worker|child protection|youth worker)\b/i],
    ['security', /\b(security officer|security manager|security supervisor|control room operator|loss prevention|psira|close protection)\b/i],
    ['administration', /\b(administrator|administrative assistant|office manager|personal assistant|executive assistant|receptionist|office coordinator|data capturer)\b/i],
    ['creativeMedia', /\b(graphic designer|designer|copywriter|writer|content creator|ux writer)\b/i],
    ['agriculture', /\b(farm manager|farmer|agricultur|agronomist|horticulturist|horticulture|livestock|forestry|aquaculture)\b/i],
    ['bankingInsurance', /\b(bank|banking|banker|insurance|underwriter|claims|credit controller|loan officer|financial adviser|financial advisor|wealth manager|compliance officer|fraud analyst|debt collector)\b/i],
    ['energyEnvironment', /\b(renewable energy|solar|wind energy|power plant|utilities|water treatment|waste management|sustainability|environmental officer|environmental manager|esg|energy engineer)\b/i],
    ['education', /\b(teacher|educator|school principal|education|school administrator|teaching)\b/i],
    ['trades', /\b(electrician|plumber|welder|carpenter|handyman|artisan|mechanic|technician|fitter|boilermaker|maintenance technician)\b/i],
    ['travelTourism', /\b(travel consultant|travel agent|travel agency|tour operator|tourism|tour guide|tourist guide|travel coordinator|ticketing agent|reservations consultant|travel desk|destination management|inbound tourism|outbound tourism)\b/i],
    ['hospitality', /\b(hotel|hospitality|chef|cook|restaurant|waiter|waitress|bartender|barista|food and beverage|f&b|housekeeping|room attendant|hotel receptionist|front office|guest relations|reservations agent|banqueting|catering|event manager|conference coordinator|lodge|resort|guesthouse|accommodation manager)\b/i],
  ];
  // Hybrid roles can belong to more than one profession. Include each
  // clearly matched specialist module rather than silently dropping disciplines.
  const matchedBanks = [...new Set(rules.filter(([, pattern]) => pattern.test(role)).map(([bank]) => bank))];
  const context = [profile.employmentContext, profile.workArrangement, profile.experienceAndSkills]
    .filter(Boolean).join(' ');
  const hasInformalTradingContext = /\b(informal|spaza|street trader|market trader|hawker|vendor|tuck shop|family shop|informal trader)\b/i.test(context);
  const hasFreelanceContext = /\b(freelance|freelancer|gig work|gig worker|independent client)\b/i.test(context);
  const hasSelfEmploymentContext = /\b(self.?employ|own business|business owner|sole trader|entrepreneur|independent contractor)\b/i.test(context);
  const contextBanks = [];
  if (hasInformalTradingContext) contextBanks.push('informalTrading');
  else if (hasSelfEmploymentContext) contextBanks.push('selfEmployment');
  if (hasFreelanceContext) contextBanks.push('freelanceWork');
  const bankNames = [...new Set([...(matchedBanks.length ? matchedBanks : ['general']), ...contextBanks])];
  const seenFields = new Set();
  const selectedQuestions = bankNames.flatMap(bank => WORK_HISTORY_BANKS[bank])
    .filter(([field]) => {
      if (seenFields.has(field)) return false;
      seenFields.add(field);
      return true;
    });
  // Preserve the complete matched profession-specific question bank.
  // Relevance and follow-up logic should control interview depth; a fixed
  // nine-question slice silently discarded important professional evidence.
  const questions = selectedQuestions.map(([field, prompt], index) => ({
    field,
    prompt: bankNames.includes('droneAviation') && field === 'droneAircraft'
      ? 'For your target role as ' + String(profile.targetRole || 'drone specialist pilot') + ': ' + prompt
      : prompt
  }));

  // Work experience includes formal, informal and unpaid routes into work.
  const workArrangementQuestion = {
    field: 'workArrangement',
    prompt: 'How was this work arranged: permanent or temporary employment, contract, self-employment or your own business, freelance or gig work, seasonal work, informal work, apprenticeship, internship, volunteering or unpaid work? You can describe another arrangement.'
  };
  const datesIndex = questions.findIndex(item => item.field === 'dates');
  questions.splice(datesIndex >= 0 ? datesIndex + 1 : 1, 0, workArrangementQuestion);

  if (!matchedBanks.length) {
    const roleName = String(profile.targetRole || 'your role').trim();
    questions.splice(3, 0, {
      field: 'roleSpecificWork',
      prompt: 'For your role as ' + roleName + ', what specialist tasks, deliverables or professional responsibilities were central to your work? Describe what you personally did.'
    });
    questions.splice(5, 0, {
      field: 'roleSpecificTools',
      prompt: 'Which role-specific tools, systems, methods, standards or technical knowledge did you use in this work? Give the names and explain how you used them.'
    });
    questions.splice(8, 0, {
      field: 'roleSpecificEvidence',
      prompt: 'What are the strongest examples that demonstrate your capability in ' + roleName + '? Include scope, outcomes and evidence where known.'
    });
  }
  return questions;
}

const GUIDED_INTERVIEW_PROMPTS = {
  departmentAndProducts: 'Which department or product areas did you look after?',
  accountManagement: 'Which wholesale or business-account duties did you personally handle: quotations, bulk orders, discounts, credit queries or invoicing?',
  achievements: 'What result can you support with an example or figure: sales, stock losses, margin, service, efficiency or staff performance?',
  teamAndLeadership: 'Did you supervise other employees? Reply YES or NO. If yes, I will ask how many.',
  salesTargets: 'Were you responsible for sales targets? Reply YES, NO, or PARTLY.',
  targetPerformance: 'Did your area usually meet its sales targets? Reply YES, NO, or SOMETIMES.',
  dailySalesMonitoring: 'Did you check sales figures every day? Reply YES or NO.',
  commercialTurnover: 'Did you know the approximate monthly turnover for your area? Reply YES, NO, or NOT SURE.',
  productRange: 'Did you manage a specific product range or stock list? Reply YES or NO.',
  grossMargin: 'Were you involved in monitoring selling prices or gross profit? Reply YES, NO, or PARTLY.',
  stockManagement: 'Which stock activities did you personally handle: ordering, receiving, stock counts, replenishment, or checking losses?',
  supplierManagement: 'Did you deal directly with suppliers? Reply YES or NO.',
  financialControls: 'Did you handle cash-ups, reconciliations or expense controls? Reply YES, NO, or PARTLY.',
  customerService: 'Did you personally resolve customer complaints? Reply YES or NO.',
  peopleManagement: 'Did you handle staff attendance, performance or disciplinary issues? Reply YES, NO, or PARTLY.',
  storeOperations: 'Were you responsible for daily opening, closing or general store operations? Reply YES or NO.',
  reporting: 'Did you prepare or present reports to management? Reply YES or NO.',
  decisionAuthority: 'Could you make some decisions yourself, or did most decisions need a manager’s approval? Reply SELF, APPROVAL, or BOTH.',
  coreResponsibilities: 'Which best describes your work: doing the task yourself, helping someone else, supervising others, or being accountable for the result?',
  industryAndEnvironment: 'Which type of operation was it: FMCG wholesaler, supermarket, convenience retailer, factory, office or something else?',
  customerSegments: 'Did you mainly serve business customers, walk-in customers, or both?',
  workEnvironment: 'Was this a shop, supermarket, FMCG wholesaler, factory, office, site or another workplace?'
};
function isRetailTarget(profile = {}) {
  const role = String(profile.targetRole || '').toLowerCase();
  return /\b(retail|store|shop|supermarket|wholesale|fmcg|department manager|store manager|branch manager|merchandis)\b/i.test(role);
}

const HR_SPECIALIST_FIELDS = new Set([
  'hrWorkforceScope', 'hrLifecycle', 'hrEmployeeRelations', 'hrRecruitment',
  'hrPoliciesCompliance', 'hrSystemsAnalytics', 'hrLearningPerformance',
  'hrBusinessPartnering', 'hrOutcomes', 'hrAuthority'
]);

function removeOutOfScopeQuestions(interview, profile = {}) {
  if (!isRetailTarget(profile) || !Array.isArray(interview.questions)) return false;
  const oldIndex = Math.max(0, Number(interview.index) || 0);
  const removedBefore = interview.questions.slice(0, oldIndex).filter(q => HR_SPECIALIST_FIELDS.has(q?.field)).length;
  const activeWasRemoved = HR_SPECIALIST_FIELDS.has(interview.questions[oldIndex]?.field);
  const filtered = interview.questions.filter(q => !HR_SPECIALIST_FIELDS.has(q?.field));
  if (filtered.length === interview.questions.length) return false;
  interview.questions = filtered;
  interview.index = Math.max(0, oldIndex - removedBefore);
  return activeWasRemoved;
}

function getGuidedFollowUp(question) {
  if (/(?:Guided)$/.test(String(question?.field || ''))) return null;
  const field = String(question?.field || '').replace(/(?:Example|Detail|Boundary|Frequency|Evidence|PersonalScope|DirectReports|Guided)$/,'');
  const prompt = GUIDED_INTERVIEW_PROMPTS[field];
  return prompt ? { field: field + 'Guided', prompt } : null;
}

function getResponsibilityAreaProbes(question, answer, existingAnswers = {}) {
  const field = String(question?.field || '');
  if (/^responsibilityArea_/.test(field)) return [];
  const value = String(answer || '').toLowerCase();
  const alreadyCovered = (fieldPattern, valuePattern) =>
    Object.entries(existingAnswers).some(([answeredField, answeredValue]) =>
      answeredField !== field && (fieldPattern.test(answeredField) || valuePattern.test(String(answeredValue || '')))
    );
  const probes = [];
  if (!/stockManagement/i.test(field) &&
      /\b(stock|inventory|stocktaking|replenish|ordering)\b/.test(value) &&
      !alreadyCovered(/stockManagement|responsibilityArea_stock/i, /\b(stock|inventory|stocktaking|replenish|ordering)\b/i)) {
    probes.push({ field: 'responsibilityArea_stock', prompt: 'For stock, which duties did you personally handle: ordering, receiving, stock counts, replenishment, or checking stock losses and discrepancies? You can name more than one.' });
  }
  if (!/(peopleManagement|teamAndLeadership|hr)/i.test(field) &&
      /\b(hr|human resources|staff|employees|disciplin|attendance|recruit)\b/.test(value) &&
      !alreadyCovered(/peopleManagement|teamAndLeadership|responsibilityArea_hr/i, /\b(hr|human resources|staff|employees|disciplin|attendance|recruit)\b/i)) {
    probes.push({ field: 'responsibilityArea_hr', prompt: 'For HR and staff, did you handle attendance, disciplinary issues, recruitment, training, or staff performance? Which ones did you personally handle?' });
  }
  if (!/(salesTargets|targetPerformance|dailySalesMonitoring|commercialTurnover)/i.test(field) &&
      /\b(sales|turnover|targets|revenue)\b/.test(value) &&
      !alreadyCovered(/salesTargets|targetPerformance|dailySalesMonitoring|commercialTurnover|responsibilityArea_sales/i, /\b(sales|turnover|targets|revenue)\b/i)) {
    probes.push({ field: 'responsibilityArea_sales', prompt: 'For sales, did you track daily turnover against targets, report results, or take action when sales were behind? Which did you do?' });
  }
  return probes;
}

function getAdaptiveFollowUp(question, answer, profile = {}) {
  const value = String(answer || '').trim();
  if (!value || SKIP.test(value) || /^(no|n|none|not applicable|n\/a)$/i.test(value)) return null;
  const roleName = String(profile.targetRole || profile.intent || 'this occupation').trim();
  if (question.field === 'salesProposals' && YES.test(value)) {
    return { field: 'salesProposalDetails', prompt: 'What information did you include in the quotations or proposals you prepared?' };
  }
  const yesOnly = /^(yes|y|yeah|yep|occasionally|sometimes|assisted|helped)$/i.test(value);
  if (yesOnly) {
    const prompts = {
      teamAndLeadership: 'How many people were in the team, how many reported directly to you, and what did you personally supervise or coordinate?',
      technicalDesign: 'Which specific designs, calculations or technical documents did you personally produce, and which were reviewed or signed off by someone else?',
      standardsAndCodes: 'Name one standard or code you applied and describe how you used it in your work.',
      siteAndDelivery: 'Which site or delivery activities did you personally carry out, and what was your exact responsibility?',
      qualityAndSafety: 'Give one practical example of a quality, safety or compliance check you personally completed.',
      designStages: 'Which stage did you personally contribute to, and what deliverable did you produce at that stage?',
      designAndDocumentation: 'Which drawing or document types did you personally prepare, and who checked or approved them?',
      codesAndApprovals: 'Which approval or submission did you personally prepare or coordinate, and who had final authority?',
      siteAndContractAdmin: 'What did you personally do on site, and were you authorised to inspect, instruct, certify or only report issues?',
      supplierManagement: 'What did you personally negotiate or recommend, and who had final approval?',
      peopleManagement: 'Which people-management tasks did you perform regularly, and which did you only assist with occasionally?',
      customerService: 'Describe one difficult complaint you personally resolved and the outcome.',
      financialControls: 'Which financial controls did you personally operate, and who approved or reconciled the final figures?'
    };
    return { field: question.field + 'Detail', prompt: prompts[question.field] || 'Please give one specific example, explain exactly what you personally did, how often you did it, and who reviewed or approved the work.' };
  }
  if (question.field === 'teamAndLeadership' && !/direct|reported|reporting/i.test(value)) {
    return { field: 'directReports', prompt: 'How many people reported directly to you, as distinct from the wider team you coordinated or supervised?' };
  }
  if (/\b(occasionally|sometimes|once in a while)\b/i.test(value)) {
    return { field: question.field + 'Frequency', prompt: 'How often did that happen, and was it a supporting duty rather than one of your regular responsibilities?' };
  }
  if (/\b(assist(?:ed)?|help(?:ed)?|support(?:ed)?|contribut(?:ed|ing))\b/i.test(value) &&
      !/\b(final|approval|approved|sign.?off|authority|senior|manager)\b/i.test(value)) {
    return { field: question.field + 'Boundary', prompt: 'To describe your contribution accurately, what did you personally do, what did the senior person or team do, and who held final responsibility or approval?' };
  }
  if (/(?:\bR\s?\d|\b\d[\d,]*\s?(?:million|thousand)|\b\d+(?:\.\d+)?\s?%|\b\d[\d,]*\s?(?:employees|staff|people|skus|projects))/i.test(value)) {
    return { field: question.field + 'Evidence', prompt: 'Is that figure approximate or exact, and does it describe a typical result, a peak, a target or a one-off? Please clarify only what you know.' };
  }
  if (question.field === 'decisionAuthority' && /\b(assist|help|recommend|insight|senior)\b/i.test(value)) {
    return { field: 'approvalBoundary', prompt: 'Which decisions did senior management retain final approval over, and what decisions could you make without asking them?' };
  }
  // Short or generic descriptions deserve a concrete, supportive probe.
  if (value.split(/\s+/).filter(Boolean).length <= 2) {
    const nonProbeFields = new Set(['employerAndTitle', 'dates', 'workArrangement', 'industryAndEnvironment', 'directReports']);
    if (nonProbeFields.has(question.field) || /Guided$/.test(String(question.field || ''))) return null;
    const guided = getGuidedFollowUp(question);
    if (guided) return guided;
    return {
      field: question.field + 'Example',
      prompt: 'Let me make that easier. What is one specific task you personally handled in ' + roleName + '? You can answer in a few words.'
    };
  }
  if (/\b(managed|handled|responsible for|in charge of|oversaw|worked on)\b/i.test(value) &&
      !/\b(i personally|i independently|my responsibility|i was authorised|i approved)\b/i.test(value)) {
    return {
      field: question.field + 'PersonalScope',
      prompt: 'When you say "' + value.slice(0, 180) + '", what did you personally do in ' + roleName + '? Which parts did you own, support or escalate to someone else?'
    };
  }
  return null;
}

export function isWorkHistoryInterviewCommand(value) {
  return /^(?:update|add|complete) my work experience$|^update my employment history$/i
    .test(String(value || '').trim().replace(/[.!?]+$/, ''));
}

const INTERVIEW_ANSWER_OPTIONS = {
  customerSegments: 'business/wholesale customers; walk-in retail customers; both',
  teamAndLeadership: 'team size; number of direct reports; shifts or departments supervised; training; scheduling; performance',
  salesTargets: 'set targets; allocate targets; monitor targets; report results; contribute to targets only',
  targetPerformance: 'usually met; sometimes exceeded; sometimes missed; varied by season or period',
  dailySalesMonitoring: 'POS/till reports; daily turnover reports; compare actual sales with targets; identify slow-moving products; brief staff or take corrective action',
  commercialTurnover: 'average monthly turnover; peak month; target turnover; approximate range; not responsible for turnover figures',
  productRange: 'number of SKUs; product categories; department range; approximate number of lines',
  grossMargin: 'monitor selling prices; check gross profit; apply approved mark-ups; report margin changes; no pricing authority',
  stockManagement: 'ordering; receiving; stock counts; replenishment; expiry dates; stock rotation; losses or discrepancies',
  supplierManagement: 'place orders; check supplier prices; negotiate terms; check invoices; follow up deliveries; recommend suppliers for approval',
  financialControls: 'cash-ups; banking; reconciliations; expense checks; invoice controls; credit controls',
  customerService: 'complaints; returns; pricing disputes; delivery problems; escalations; customer retention',
  peopleManagement: 'attendance; staff schedules; training; performance; discipline; recruitment; onboarding',
  storeOperations: 'opening; closing; daily operations; health and safety; housekeeping; compliance; incident handling',
  reporting: 'daily sales; stock; staff; finance; operational reports; verbal updates; written reports',
  decisionAuthority: 'made decisions independently; recommended and senior approved; worked within delegated limits; a combination',
  coreResponsibilities: 'performed tasks personally; assisted; supervised others; managed the process; accountable for the outcome',
  industryAndEnvironment: 'FMCG wholesaler; supermarket; convenience retailer; specialist store; factory; office; site; another setting',
  workArrangement: 'permanent; temporary; contract; self-employed; freelance/gig; seasonal; informal; apprenticeship; internship; volunteering',
  employerAndTitle: 'company or business name; exact job title; department or branch; acting or relief title if applicable',
  dates: 'start month and year; end month and year; approximate dates if exact months are not remembered',
  departmentAndProducts: 'grocery; fresh produce; liquor; general merchandise; building materials; wholesale/cash-and-carry; multiple departments; entire store',
  accountManagement: 'wholesale accounts; business customers; quotations; bulk orders; customer discounts; credit accounts; invoicing; key accounts',
  engineeringDiscipline: 'civil; mechanical; electrical; structural; chemical; mining; software; another discipline',
  toolsAndSoftware: 'software; instruments; machinery; systems; technical methods; standards or codes actually used',
  achievements: 'sales targets met or exceeded; improved stock availability; reduced losses or wastage; maintained gross margin; improved customer service; improved operating efficiency; trained or developed staff; recognition or awards, with evidence where available',
  salesProspecting: 'referrals; walk-ins; cold calling; networking; online or social media leads; existing customer referrals; assigned leads',
  salesQualification: 'customer need; budget; decision-maker; timing; product fit; purchase readiness',
  salesNegotiationProcess: 'price; discounts; product specifications; delivery terms; payment terms; objections; approval required',
  salesClosing: 'purchase order; signed agreement; deposit or payment; confirmed booking; repeat order; handed over to fulfilment',
  salesResults: 'number of sales; revenue; target achievement; conversion rate; new accounts; repeat business; average deal size',
  projectScope: 'project type; approximate value or scale; project stage; my personal role; team size',
  technicalDesign: 'designs; calculations; specifications; drawings; models; technical reviews',
  toolsAndSoftware: 'software; instruments; modelling tools; programming languages; technical systems',
  procurementSpend: 'monthly spend; annual spend; number of suppliers; purchase orders; sourcing events',
  marketingCampaigns: 'campaign objective; target audience; channels used; my personal contribution; measurable outcome',
  pmMethodsTools: 'Agile; Scrum; Waterfall; PRINCE2; MS Project; Jira; another method or tool',
  tradeProjects: 'installations; repairs; maintenance; inspections; new projects; approximate job size',
  realEstatePipeline: 'lead generation; client qualification; property listings; viewings; offers; negotiations; sales or leases'
};
function getInterviewChoiceOptions(question) {
  const field = String(question?.field || '').replace(/(?:Example|Detail|Boundary|Frequency|Evidence|PersonalScope|DirectReports|Guided)$/,'');
  if (INTERVIEW_ANSWER_OPTIONS[field]) {
    return INTERVIEW_ANSWER_OPTIONS[field].split(';').map(value => value.trim()).filter(Boolean);
  }
  // Do not turn a compound question into a misleading yes/no prompt.
  // Yes/no is offered only for short, genuinely closed questions.
  const prompt = String(question?.prompt || '').trim();
  if (/^(?:do|does|did|are|is|was|were|have|has|can|could|would|will)\b/i.test(prompt) &&
      prompt.length <= 105 &&
      !/[,;:]|\b(?:and|or|which|what|how|who|when|where|why)\b/i.test(prompt.replace(/\?$/, '')) &&
      /\?$/.test(prompt)) {
    return ['Yes', 'No', 'Not sure'];
  }
  return [];
}

function normaliseInterviewChoice(input, question) {
  const options = getInterviewChoiceOptions(question);
  if (!options.length) return input;
  const parts = String(input || '').split(/[,;]\s*/).map(value => value.trim()).filter(Boolean);
  if (!parts.every(value => /^\d+$/.test(value))) return input;
  const selected = [...new Set(parts.map(value => Number(value)))];
  if (selected.some(value => value < 1 || value > options.length)) return input;
  return selected.map(value => options[value - 1]).join('; ');
}

export function getWorkHistoryInterviewQuestion(state = {}) {
  const interview = state?.data?.workHistoryInterview || { index: 0, questions: [] };
  const questions = interview.questions?.length ? interview.questions : getWorkHistoryQuestions(state);
  const item = questions[interview.index];
  if (!item) return null;
  const options = getInterviewChoiceOptions(item);
  const choices = options.length
    ? `\n\n${options.map((option, index) => `${index + 1}. ${option}`).join('\n')}\n\nReply with the number(s), or type your own answer.`
    : '\n\nYou can answer in your own words.';
  return `Work experience: ${item.prompt}${choices}\n\nReply SKIP to leave this detail out, or DONE to save what we have.`;
}

const EDUCATION_UPDATE_QUESTION = 'What exact qualification should appear on your CV, which institution awarded it, and what year did you complete it? Include an NQF level only if you have verified it. You can reply SKIP if you do not want to change the saved education details.';

export function isEducationUpdateCommand(value) {
  return /^(?:update|add|correct) my education$|^update my qualification$/i
    .test(String(value || '').trim().replace(/[.!?]+$/, ''));
}

export function isAcademicCvUpdateCommand(text) {
  return /^(?:update|add|complete) my academic (?:cv|profile|details)$/i.test(
    String(text || '').trim().replace(/[.!?]+$/, '')
  );
}

export function isCvReplacementCommand(text) {
  return /^(?:replace|update) my cv$/i.test(String(text || '').trim().replace(/[.!?]+$/, ''));
}

export function isDeterministicJobSearchRequest(text) {
  const input = String(text || '').replace(/[.!?]+/g, ' ').replace(/\s+/g, ' ').trim();
  return /^(?:i(?:['’]?m| am) looking for (?:a )?jobs?|looking for (?:a )?jobs?|i need (?:a )?jobs?|find me (?:a )?jobs?|help me find (?:a )?jobs?|i want to find (?:a )?jobs?|job search)$/i.test(input) ||
    /\b(?:find|get|look for|search for|help me find)\b.*\b(?:job|jobs|work|employment|vacanc(?:y|ies))\b/i.test(input);
}

export function getJobSearchTargetRole(text) {
  const input = String(text || '').replace(/[.!?]+/g, ' ').replace(/\s+/g, ' ').trim();
  const match = input.match(/\b(?:job|work|employment|vacanc(?:y|ies))\b\s+(?:as|for)\s+(?:an?\s+)?(.+)$/i) ||
    input.match(/\b(?:as|for)\s+(?:an?\s+)?(.+)$/i);
  const role = String(match?.[1] || '').replace(/[.!?]+$/g, '').trim();
  return role && role.length <= 100 ? role : null;
}

export function getJobSeekerCurrentQuestion(step) {
  return QUESTIONS[String(step || '')] || null;
}

// These are answer contracts for constrained fields, not message/command vocabularies.
export function getJobSeekerAnswerContract(step) {
  if (step === 'CONSTRAINT_WEEKENDS') return { type: 'choice', values: ['yes', 'no', 'depends', 'skip'] };
  if (step === 'DRIVER_PDP') return { type: 'choice', values: ['yes', 'no', 'skip'] };
  if (step === 'EMPLOYMENT_MANDATE') return { type: 'choice', values: ['yes', 'no', 'skip'] };
  if (step === 'AWAITING_CV') return { type: 'choice', values: ['yes', 'no', 'skip'] };
  if (step === 'AWAITING_CV_CONFIRMATION') return { type: 'choice', values: ['cv', 'other'] };
  if (step === 'AWAITING_CV_PROFILE_CONFIRMATION') return { type: 'choice', values: ['yes', 'no'] };
  return { type: 'free_text' };
}

const SKIP = /^(skip|none|not applicable|n\/a|prefer not to say|prefer not to disclose)$/i;
const YES = /^(yes|y|yeah|yep|i do|i have)$/i;
const NO = /^(no|n|nope|i don't|i do not|i have not)$/i;

/**
 * CV-first onboarding is for genuinely new candidates. A durable candidate
 * profile or a previously generated CV draft means mrAI already has work to
 * continue; do not ask that returning candidate to upload a CV as a new user.
 */
export function shouldAskForExistingCv({ hasDurableCandidate = false, state = {} } = {}) {
  if (hasDurableCandidate) return false;
  const approval = String(state?.data?.cvApproval || '').trim().toUpperCase();
  const hasGeneratedCv = ['PENDING_REVIEW', 'APPROVED', 'CHANGES_REQUESTED'].includes(approval) ||
    Boolean(state?.data?.cvGeneratedAt);
  return !hasGeneratedCv;
}

/** Restore the next missing profile field for a returning candidate. */
export function getReturningCandidateStep(state = {}) {
  const data = state?.data && typeof state.data === 'object' ? state.data : {};
  if (!String(data.targetRole || '').trim()) return 'TARGET_ROLE';
  if (!String(data.experienceAndSkills || '').trim()) return 'EXPERIENCE_SKILLS';
  return 'COMPLETED';
}

export class JobSeekerOnboardingEngine {
  constructor(kvUsers) {
    this.kvUsers = kvUsers;
    this.inMemoryStates = new Map();
  }

  async getOnboardingState(waId) {
    const key = `job_onboard:${waId}`;
    if (this.kvUsers) {
      const data = await this.kvUsers.get(key);
      if (data) {
        try {
          const parsed = JSON.parse(data);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) &&
              typeof parsed.step === 'string' && parsed.data && typeof parsed.data === 'object' &&
              !Array.isArray(parsed.data)) return parsed;
        } catch {}
        // Corrupt or structurally invalid state must not trap ordinary WhatsApp
        // messages inside a broken onboarding flow. Remove only this bad state.
        await this.kvUsers.delete(key);
      }
    }
    return this.inMemoryStates.get(key) || { step: 'AWAITING_INTENT', data: {} };
  }

  async saveOnboardingState(waId, state) {
    const key = `job_onboard:${waId}`;
    if (this.kvUsers) await this.kvUsers.put(key, JSON.stringify(state), { expirationTtl: 86400 * 90 });
    else this.inMemoryStates.set(key, state);
  }

  async handleJobSeekerMessage(waId, text = '') {
    const input = String(text || '').trim();
    let state = await this.getOnboardingState(waId);
    state.data ||= {};

    if (/^(pause)$/i.test(input)) {
      state.isPaused = true;
      await this.saveOnboardingState(waId, state);
      return { text: '⏸️ Your progress is saved. Reply RESUME when you are ready to continue.' };
    }
    if (state.isPaused) {
      if (!/^(resume|continue)$/i.test(input)) return { text: 'Your job profile is paused. Reply RESUME to continue.' };
      state.isPaused = false;
      await this.saveOnboardingState(waId, state);
      return { text: `▶️ Welcome back. ${QUESTIONS[state.step] || QUESTIONS.AWAITING_INTENT}` };
    }
    // A greeting is not an onboarding answer. Keep the saved step unchanged
    // and show the user the question they still need to answer.
    if (/^(hi|hello|hey|hiya|howzit|good morning|good afternoon|good evening)[!.?, ]*$/i.test(input)) {
      return { text: `Hi! 👋 Your job profile progress is saved. ${QUESTIONS[state.step] || QUESTIONS.AWAITING_INTENT}` };
    }
    if (!input) return { text: QUESTIONS[state.step] || QUESTIONS.AWAITING_INTENT };



    if (state.step === 'EDUCATION_UPDATE') {
      if (!SKIP.test(input)) {
        state.data.qualification = input;
        state.data.highestEducation = input;
      }
      state.step = 'COMPLETED';
      state.completedAt = Date.now();
      await this.saveOnboardingState(waId, state);
      return {
        completed: true,
        profileUpdateCompleted: true,
        educationUpdateCompleted: true,
        candidateProfile: { ...state.data },
        text: 'Your education details have been saved.'
      };
    }

    if (state.step === 'WORK_HISTORY_INTERVIEW') {
      const interview = state.data.workHistoryInterview || { index: 0, answers: {}, questions: getWorkHistoryQuestions(state) };
      interview.answers ||= {};
      interview.questions ||= getWorkHistoryQuestions(state);
      // Repair legacy interviews that stored an oversized multi-profession bank
      // (including the old bundled salesCycle prompt). Rebuild only the pending
      // role-specific questions; candidate answers remain untouched.
      const canonicalQuestions = getWorkHistoryQuestions(state);
      // Length alone does not make a saved interview corrupt: legitimate
      // specialist and hybrid-role interviews can exceed twelve questions.
      // Rebuild only sessions containing the retired bundled sales prompt.
      const hasLegacyQuestionDump = interview.questions.some(item => item?.field === 'salesCycle');
      if (hasLegacyQuestionDump) {
        interview.questions = canonicalQuestions.filter(item =>
          !Object.prototype.hasOwnProperty.call(interview.answers, item.field)
        );
        // Resume a legacy bundled sales-cycle interview at prospecting first;
        // the remaining sales stages still follow as separate questions.
        if (String(state.data.targetRole || '').match(/\bsales\b/i)) {
          interview.questions.sort((a, b) =>
            Number(b.field === 'salesProspecting') - Number(a.field === 'salesProspecting')
          );
        }
        interview.index = 0;
        delete interview.pendingAreaProbes;
      }
      // Older sessions may contain specialist HR questions appended when a
      // Store Manager mentioned routine staff duties. Remove those stale items
      // without losing completed answers or consuming the candidate's message.
      const activeQuestionWasOutOfScope = removeOutOfScopeQuestions(interview, state.data);
      if (activeQuestionWasOutOfScope) {
        state.data.workHistoryInterview = interview;
        await this.saveOnboardingState(waId, state);
        return { text: getWorkHistoryInterviewQuestion(state) || 'Your Store Manager interview is complete. Reply DONE to save your answers.' };
      }
      const finish = async () => {
        state.data.employmentHistory = { ...(state.data.employmentHistory || {}), ...interview.answers, updatedAt: Date.now() };
        delete state.data.workHistoryInterview;
        state.step = 'COMPLETED';
        state.completedAt = Date.now();
        await this.saveOnboardingState(waId, state);
        return { completed: true, profileUpdateCompleted: true, candidateProfile: { ...state.data }, text: 'Your work-history details have been saved to your job profile. I have kept your responsibilities and approval limits exactly as you described them.' };
      };
      if (/^done$/i.test(input)) return finish();
      if (/^(give me options|options|help me answer|i don't know how to answer|i do not know how to answer|not sure how to answer)$/i.test(input)) {
        const current = interview.questions[interview.index];
        if (!current) return finish();
        interview.communicationStyle = 'GUIDED';
        state.data.workHistoryInterview = interview;
        await this.saveOnboardingState(waId, state);
        return { text: getWorkHistoryInterviewQuestion(state) };
      }
      if (/^(guide me|guided|help me)$/i.test(input)) {
        interview.communicationStyle = 'GUIDED';
        interview.communicationStyleLocked = true;
        state.data.workHistoryInterview = interview;
        await this.saveOnboardingState(waId, state);
        const current = interview.questions[interview.index];
        const guided = getGuidedFollowUp(current);
        return { text: (guided ? guided.prompt : 'No problem. I will break the next questions into simpler steps. ' + (current?.prompt || '')) + ' You can also explain in your own words.' };
      }
      if (/^(own words|open interview|let me explain)$/i.test(input)) {
        interview.communicationStyle = 'OPEN';
        interview.communicationStyleLocked = true;
        state.data.workHistoryInterview = interview;
        await this.saveOnboardingState(waId, state);
        const current = interview.questions[interview.index];
        return { text: current ? current.prompt + ' You can explain in your own words.' : 'Please continue in your own words.' };
      }
      const question = interview.questions[interview.index];
      if (!question) return finish();
      const recordedAnswer = normaliseInterviewChoice(input, question);
      interview.answers[question.field] = SKIP.test(input) ? '' : recordedAnswer;
      if (!SKIP.test(input) && !interview.pendingAreaProbes?.length) {
        interview.pendingAreaProbes = getResponsibilityAreaProbes(question, input, interview.answers);
      }
      const answerWords = input.split(/\s+/).filter(Boolean).length;
      if (!interview.communicationStyleLocked) {
        const factualFields = new Set(['employerAndTitle', 'dates', 'workArrangement', 'industryAndEnvironment', 'directReports']);
        const yesNoOrUncertain = /^(yes|no|y|n|yeah|yep|nope|sometimes|partly|not sure)$/i.test(input);
        interview.communicationStyle = yesNoOrUncertain || (answerWords <= 2 && !factualFields.has(question.field)) ? 'GUIDED' : 'OPEN';
      }
      const queuedAreaProbe = interview.pendingAreaProbes?.shift() || null;
      const shortOrYesAnswer = /^(yes|y|yeah|yep|no|n|nope|sometimes|partly|not sure)$/i.test(input.trim()) ||
        input.trim().split(/\s+/).filter(Boolean).length <= 2;
      const followUp = queuedAreaProbe || (interview.communicationStyle === 'GUIDED' && shortOrYesAnswer
        ? (getGuidedFollowUp(question) || getAdaptiveFollowUp(question, input, state.data))
        : getAdaptiveFollowUp(question, input, state.data));
      interview.index += 1;
      if (followUp && !Object.prototype.hasOwnProperty.call(interview.answers, followUp.field) &&
          !interview.questions.some(item => item.field === followUp.field)) {
        interview.questions.splice(interview.index, 0, followUp);
      }
      state.data.workHistoryInterview = interview;
      if (interview.index >= interview.questions.length) return finish();
      await this.saveOnboardingState(waId, state);
      return { text: getWorkHistoryInterviewQuestion(state) };
    }

    const answer = SKIP.test(input) ? '' : input;
    const setAnswer = (field) => { state.data[field] = answer; };
    const nextStep = {
      DRIVER_LICENSE_CODE: 'DRIVER_PDP',
      DRIVER_PDP: 'TARGET_ROLE',
      GRAD_QUALIFICATION: 'TARGET_ROLE',
      FIRST_TIME_EDUCATION: 'FIRST_TIME_INTERESTS',
      FIRST_TIME_INTERESTS: 'FIRST_TIME_EVIDENCE',
      FIRST_TIME_EVIDENCE: 'FIRST_TIME_EVIDENCE_DETAIL',
      FIRST_TIME_EVIDENCE_DETAIL: 'TARGET_ROLE',
      TARGET_ROLE: 'EXPERIENCE_SKILLS',
      CONSTRAINT_WEEKENDS: 'TARGET_ROLE',
      EXPERIENCE_SKILLS: 'EMPLOYMENT_CONTEXT',
      EMPLOYMENT_CONTEXT: state.seekerType === 'GRADUATE' || state.seekerType === 'FIRST_TIME' ? 'LANGUAGES' : 'EDUCATION',
      EDUCATION: 'LANGUAGES',
      LANGUAGES: 'EMAIL',
      EMAIL: 'CONSTRAINT_LOCATION',
      CONSTRAINT_LOCATION: 'WORK_ELIGIBILITY',
      WORK_ELIGIBILITY: 'WORK_TYPE',
      WORK_TYPE: 'WORK_MODE',
      WORK_MODE: 'EMPLOYER_SCOPE',
      EMPLOYER_SCOPE: 'WORK_ADJUSTMENTS',
      WORK_ADJUSTMENTS: 'PROFESSIONAL_CREDENTIALS',
      PROFESSIONAL_CREDENTIALS: 'AVAILABILITY',
      AVAILABILITY: 'SALARY_EXPECTATION',
      SALARY_EXPECTATION: 'EMPLOYMENT_MANDATE',
      EMPLOYMENT_MANDATE: 'COMPLETED',
      ACADEMIC_RESEARCH_PROFILE: 'ACADEMIC_RESEARCH_EXPERIENCE',
      ACADEMIC_RESEARCH_EXPERIENCE: 'ACADEMIC_TEACHING',
      ACADEMIC_TEACHING: 'ACADEMIC_PUBLICATIONS',
      ACADEMIC_PUBLICATIONS: 'ACADEMIC_BOOKS',
      ACADEMIC_BOOKS: 'ACADEMIC_WORKS',
      ACADEMIC_WORKS: 'ACADEMIC_FUNDING',
      ACADEMIC_FUNDING: 'ACADEMIC_PRESENTATIONS',
      ACADEMIC_PRESENTATIONS: 'ACADEMIC_SERVICE',
      ACADEMIC_SERVICE: 'ACADEMIC_SKILLS',
      ACADEMIC_SKILLS: 'ACADEMIC_CREDENTIALS',
      ACADEMIC_CREDENTIALS: 'COMPLETED',
      AWAITING_CV: 'CONSTRAINT_WEEKENDS'
    };
    const stepField = {
      DRIVER_LICENSE_CODE: 'licenseCode', DRIVER_PDP: 'hasPdp',
      GRAD_QUALIFICATION: 'qualification', FIRST_TIME_EDUCATION: 'highestEducation',
      FIRST_TIME_INTERESTS: 'interests', FIRST_TIME_EVIDENCE: 'nonFormalExperience', FIRST_TIME_EVIDENCE_DETAIL: 'nonFormalExperienceExample', TARGET_ROLE: 'targetRole',
      CONSTRAINT_WEEKENDS: 'workWeekends', EXPERIENCE_SKILLS: 'experienceAndSkills',
      EMPLOYMENT_CONTEXT: 'employmentContext', WORK_ELIGIBILITY: 'workEligibility', WORK_MODE: 'workMode',
      EMPLOYER_SCOPE: 'employerScope', WORK_ADJUSTMENTS: 'workAdjustments', PROFESSIONAL_CREDENTIALS: 'professionalCredentials',
      EDUCATION: 'highestEducation', LANGUAGES: 'languages', EMAIL: 'email',
      CONSTRAINT_LOCATION: 'locationAndTransport', WORK_TYPE: 'workType',
      AVAILABILITY: 'availability', SALARY_EXPECTATION: 'salaryExpectation',
      EMPLOYMENT_MANDATE: 'applicationMandate',
      ACADEMIC_RESEARCH_PROFILE: 'academicResearchProfile',
      ACADEMIC_RESEARCH_EXPERIENCE: 'academicResearchExperience',
      ACADEMIC_TEACHING: 'academicTeachingExperience',
      ACADEMIC_PUBLICATIONS: 'academicPublications',
      ACADEMIC_BOOKS: 'academicBooks',
      ACADEMIC_WORKS: 'academicWorks',
      ACADEMIC_FUNDING: 'academicFunding',
      ACADEMIC_PRESENTATIONS: 'academicPresentations',
      ACADEMIC_SERVICE: 'academicService',
      ACADEMIC_SKILLS: 'academicSkills',
      ACADEMIC_CREDENTIALS: 'academicCredentials'
    };
    const ask = async (requestedStep, message = QUESTIONS[requestedStep]) => {
      let candidateStep = requestedStep;
      const visited = new Set();
      while (candidateStep && candidateStep !== 'COMPLETED' && !visited.has(candidateStep)) {
        visited.add(candidateStep);
        const field = stepField[candidateStep];
        if (!field || !Object.prototype.hasOwnProperty.call(state.data, field)) break;
        candidateStep = nextStep[candidateStep] || 'COMPLETED';
      }
      if (candidateStep === 'COMPLETED') {
        state.step = 'COMPLETED';
        state.completedAt ||= Date.now();
        await this.saveOnboardingState(waId, state);
        return {
          completed: true,
          seekerType: state.seekerType || 'GENERAL',
          candidateProfile: { ...state.data },
          text: 'Your saved job-seeker profile is up to date.'
        };
      }
      state.step = candidateStep;
      await this.saveOnboardingState(waId, state);
      return { text: candidateStep === requestedStep ? message : QUESTIONS[candidateStep] };
    };

    if (state.step === 'AWAITING_INTENT') {
      if (!answer) return { text: QUESTIONS.AWAITING_INTENT };
      state.data.intent = answer;
      const lower = answer.toLowerCase();
      if (/\b(driver|driving|truck|taxi|delivery|code\s*(8|10|14)|pdp)\b/.test(lower)) {
        state.seekerType = 'DRIVER';
        return ask('AWAITING_CV', QUESTIONS.AWAITING_CV);
      }
      if (/\b(graduate|degree|diploma|bsc|bcom|honours|masters|engineer|advocate)\b/.test(lower)) {
        state.seekerType = 'GRADUATE';
        return ask('AWAITING_CV', QUESTIONS.AWAITING_CV);
      }
      if (/\b(first.?time|never worked|no work experience|matric|grade 12|school leaver)\b/.test(lower)) {
        state.seekerType = 'FIRST_TIME';
        return ask('AWAITING_CV', QUESTIONS.AWAITING_CV);
      }
      state.seekerType = 'GENERAL';
      return ask('AWAITING_CV', QUESTIONS.AWAITING_CV);
    }


    if (state.step === 'AWAITING_CV') {
      if (!YES.test(input) && !NO.test(input) && !SKIP.test(input)) {
        return { text: 'Please answer yes or no. Do you already have a CV?' };
      }
      state.data.hasExistingCv = YES.test(input);
      if (state.data.hasExistingCv) {
        state.step = 'AWAITING_CV_UPLOAD';
        await this.saveOnboardingState(waId, state);
        return { text: QUESTIONS.AWAITING_CV_UPLOAD };
      }
      const next = state.seekerType === 'DRIVER' ? 'DRIVER_LICENSE_CODE'
        : state.seekerType === 'GRADUATE' ? 'GRAD_QUALIFICATION'
          : state.seekerType === 'FIRST_TIME' ? 'FIRST_TIME_EDUCATION' : 'CONSTRAINT_WEEKENDS';
      return ask(next);
    }
    if (state.step === 'AWAITING_CV_UPLOAD') {
      if (SKIP.test(input)) {
        state.data.hasExistingCv = false;
        const next = state.seekerType === 'DRIVER' ? 'DRIVER_LICENSE_CODE'
          : state.seekerType === 'GRADUATE' ? 'GRAD_QUALIFICATION'
            : state.seekerType === 'FIRST_TIME' ? 'FIRST_TIME_EDUCATION' : 'CONSTRAINT_WEEKENDS';
        return ask(next);
      }
      return { text: QUESTIONS.AWAITING_CV_UPLOAD };
    }
    if (state.step === 'AWAITING_CV_CONFIRMATION') {
      if (!/^cv$/i.test(input) && !/^other$/i.test(input)) {
        return { text: QUESTIONS.AWAITING_CV_CONFIRMATION };
      }
      if (state.data.cvReplacementPending === true && /^other$/i.test(input)) {
        delete state.data.cvReplacementPending;
        delete state.data.pendingCvDocument;
        state.step = 'COMPLETED';
        await this.saveOnboardingState(waId, state);
        return { text: 'No problem. I have cancelled the CV replacement. Your existing saved CV and its approval status are unchanged.' };
      }
      state.data.hasExistingCv = /^cv$/i.test(input);
      if (state.data.hasExistingCv) state.data.cvDocumentConfirmed = true;
      else delete state.data.cvDocumentConfirmed;
      const next = state.seekerType === 'DRIVER' ? 'DRIVER_LICENSE_CODE'
        : state.seekerType === 'GRADUATE' ? 'GRAD_QUALIFICATION'
          : state.seekerType === 'FIRST_TIME' ? 'FIRST_TIME_EDUCATION' : 'CONSTRAINT_WEEKENDS';
      return ask(next);
    }

    if (state.step === 'DRIVER_LICENSE_CODE') {
      setAnswer('licenseCode');
      return ask('DRIVER_PDP', QUESTIONS.DRIVER_PDP);
    }
    if (state.step === 'DRIVER_PDP') {
      if (!YES.test(input) && !NO.test(input) && !SKIP.test(input)) return { text: 'Please answer yes or no. Do you currently have a valid PDP?' };
      state.data.hasPdp = YES.test(input) ? true : NO.test(input) ? false : null;
      return ask('TARGET_ROLE');
    }
    if (state.step === 'GRAD_QUALIFICATION') {
      setAnswer('qualification');
      return ask('TARGET_ROLE');
    }
    if (state.step === 'FIRST_TIME_EDUCATION') {
      setAnswer('highestEducation');
      return ask('FIRST_TIME_INTERESTS');
    }
    if (state.step === 'FIRST_TIME_EVIDENCE') {
      state.data.nonFormalExperience = answer || 'No examples provided';
      if (NO.test(input) || /^(none|not yet)$/i.test(input.trim())) {
        state.data.nonFormalExperienceExample = '';
        return ask('TARGET_ROLE');
      }
      return ask('FIRST_TIME_EVIDENCE_DETAIL');
    }
    if (state.step === 'FIRST_TIME_EVIDENCE_DETAIL') {
      setAnswer('nonFormalExperienceExample');
      return ask('TARGET_ROLE');
    }
    if (state.step === 'FIRST_TIME_INTERESTS') {
      setAnswer('interests');
      return ask('FIRST_TIME_EVIDENCE');
    }
    if (state.step === 'CV_REPAIR_TARGET_ROLE') {
      if (!answer) return { text: QUESTIONS.TARGET_ROLE };
      setAnswer('targetRole');
      if (state.cvRepairNeedsExperience) {
        state.step = 'CV_REPAIR_EXPERIENCE_SKILLS';
        await this.saveOnboardingState(waId, state);
        return { text: QUESTIONS.EXPERIENCE_SKILLS };
      }
      state.step = 'COMPLETED';
      delete state.cvRepairNeedsExperience;
      state.completedAt = Date.now();
      await this.saveOnboardingState(waId, state);
      return { completed: true, cvRepairCompleted: true, seekerType: state.seekerType || 'GENERAL', candidateProfile: { ...state.data }, text: 'Your corrected job title has been saved.' };
    }
    if (state.step === 'CV_REPAIR_EXPERIENCE_SKILLS') {
      if (!answer) return { text: QUESTIONS.EXPERIENCE_SKILLS };
      setAnswer('experienceAndSkills');
      state.step = 'COMPLETED';
      delete state.cvRepairNeedsExperience;
      state.completedAt = Date.now();
      await this.saveOnboardingState(waId, state);
      return { completed: true, cvRepairCompleted: true, seekerType: state.seekerType || 'GENERAL', candidateProfile: { ...state.data }, text: 'Your corrected work history and skills have been saved.' };
    }
    if (state.step === 'TARGET_ROLE') {
      setAnswer('targetRole');
      return ask('EXPERIENCE_SKILLS');
    }
    if (state.step === 'CONSTRAINT_WEEKENDS') {
      if (!YES.test(input) && !NO.test(input) && !/^(depends|maybe)$/i.test(input) && !SKIP.test(input)) {
        return { text: 'Please answer yes, no or depends. Are weekends and public holidays possible for you?' };
      }
      state.data.workWeekends = YES.test(input) ? true : NO.test(input) ? false : null;
      return ask('TARGET_ROLE');
    }
    if (state.step === 'EXPERIENCE_SKILLS') {
      setAnswer('experienceAndSkills');
      return ask('EMPLOYMENT_CONTEXT');
    }
    if (state.step === 'EMPLOYMENT_CONTEXT') {
      setAnswer('employmentContext');
      return state.seekerType === 'GRADUATE' || state.seekerType === 'FIRST_TIME' ? ask('LANGUAGES') : ask('EDUCATION');
    }
    if (state.step === 'WORK_ELIGIBILITY') {
      setAnswer('workEligibility');
      return ask('WORK_TYPE');
    }
    if (state.step === 'WORK_MODE') {
      setAnswer('workMode');
      return ask('EMPLOYER_SCOPE');
    }
    if (state.step === 'EMPLOYER_SCOPE') {
      setAnswer('employerScope');
      return ask('WORK_ADJUSTMENTS');
    }
    if (state.step === 'WORK_ADJUSTMENTS') {
      setAnswer('workAdjustments');
      return ask('PROFESSIONAL_CREDENTIALS');
    }
    if (state.step === 'PROFESSIONAL_CREDENTIALS') {
      setAnswer('professionalCredentials');
      return ask('AVAILABILITY');
    }
    if (state.step === 'EDUCATION') {
      setAnswer('highestEducation');
      return ask('LANGUAGES');
    }
    if (state.step === 'LANGUAGES') {
      setAnswer('languages');
      return ask('EMAIL');
    }
    if (state.step === 'EMAIL') {
      if (answer && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(answer)) {
        return { text: 'That email address does not look complete. Please enter it again, or reply SKIP.' };
      }
      setAnswer('email');
      return ask('CONSTRAINT_LOCATION');
    }
    if (state.step === 'CONSTRAINT_LOCATION') {
      setAnswer('locationAndTransport');
      return ask('WORK_ELIGIBILITY');
    }
    if (state.step === 'WORK_TYPE') {
      setAnswer('workType');
      return ask('WORK_MODE');
    }
    if (state.step === 'AVAILABILITY') {
      setAnswer('availability');
      return ask('SALARY_EXPECTATION');
    }
    if (state.step === 'SALARY_EXPECTATION') {
      setAnswer('salaryExpectation');
      state.step = 'COMPLETED';
      state.completedAt = Date.now();
      await this.saveOnboardingState(waId, state);
      return await ask('EMPLOYMENT_MANDATE');
    }

    if (state.step.startsWith('ACADEMIC_')) {
      const field = stepField[state.step];
      state.data.academicCv ||= {};
      const academicField = {
        ACADEMIC_RESEARCH_PROFILE: 'thesis',
        ACADEMIC_RESEARCH_EXPERIENCE: 'researchExperience',
        ACADEMIC_TEACHING: 'teachingExperience',
        ACADEMIC_PUBLICATIONS: 'peerReviewedPublications',
        ACADEMIC_BOOKS: 'booksAndChapters',
        ACADEMIC_WORKS: 'worksInProgress',
        ACADEMIC_FUNDING: 'grants',
        ACADEMIC_PRESENTATIONS: 'presentations',
        ACADEMIC_SERVICE: 'academicService',
        ACADEMIC_SKILLS: 'academicSkills',
        ACADEMIC_CREDENTIALS: 'referencesAndCredentials'
      }[state.step];
      if (field && academicField) {
        state.data[field] = answer;
        if (answer) state.data.academicCv[academicField] = answer;
      }
      if (state.step === 'ACADEMIC_CREDENTIALS') {
        state.step = 'COMPLETED';
        state.completedAt = Date.now();
        await this.saveOnboardingState(waId, state);
        return {
          completed: true,
          seekerType: state.seekerType || 'GENERAL',
          candidateProfile: { ...state.data },
          text: 'Your academic profile is saved. I can now prepare a role-specific academic CV. I will keep publication status and all supplied details exactly as provided.'
        };
      }
      const next = nextStep[state.step];
      state.step = next;
      await this.saveOnboardingState(waId, state);
      return { text: QUESTIONS[next] };
    }

    if (state.step === 'EMPLOYMENT_MANDATE') {
      if (!YES.test(input) && !NO.test(input) && !SKIP.test(input)) {
        return { text: 'Please reply YES or NO. May mrAI search for suitable jobs and prepare applications for your approval? You will approve each application separately.' };
      }
      const authorised = YES.test(input);
      state.data.employerOutreachConsent = false;
      state.data.applicationMandate = authorised;
      state.data.consentAt = authorised ? Date.now() : null;
      state.data.consentVersion = 'employment-search-and-prepare-v2';
      const needsAcademicCv = /\b(phd|doctorate|doctoral|dphil)\b/i.test([state.data.qualification, state.data.highestEducation, state.data.intent].filter(Boolean).join(' ')) ||
        /\b(lecturer|professor|postdoctoral|postdoc|research fellow|researcher|academic|faculty)\b/i.test(String(state.data.targetRole || ''));
      if (needsAcademicCv) {
        state.step = 'ACADEMIC_RESEARCH_PROFILE';
        await this.saveOnboardingState(waId, state);
        return { text: QUESTIONS.ACADEMIC_RESEARCH_PROFILE };
      }
      state.step = 'COMPLETED';
      state.completedAt = Date.now();
      await this.saveOnboardingState(waId, state);
      return {
        completed: true,
        seekerType: state.seekerType || 'GENERAL',
        candidateProfile: { ...state.data },
        text: authorised
          ? '✅ Your job-seeker profile is saved. mrAI can now search credible opportunities and prepare applications. Before any CV is shared or application is submitted, we will show you the specific vacancy and ask for your separate YES. A job is never guaranteed.'
          : '✅ Your job-seeker profile is saved. We can build your CV and show you opportunities. We will not prepare applications for submission or share your profile unless you enable that service later.'
      };
    }

    return { text: QUESTIONS[state.step] || 'Tell me what kind of work you are looking for.' };
  }
}
