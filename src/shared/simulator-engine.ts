import type {
  AuditVerdict,
  DailyManifestRecord,
  IceboxItemRecord,
  IntakeTask,
} from './types';

export const DEFAULT_NORTH_STAR =
  'Ship Stripe Checkout MVP & complete 3 user interviews before Friday 17:00';

export const DEFAULT_WORKSPACE_ID = '11111111-1111-4111-8111-111111111101';
export const DEFAULT_WORKSPACE_SLUG = 'core-product-w50';
export const DEFAULT_WORKSPACE_NAME = 'CORE PRODUCT TEAM / W50';

export const INITIAL_MORNING_TASKS: IntakeTask[] = [
  {
    id: 'tsk-01',
    title: 'Wire Stripe PaymentIntent webhook to order confirmation state',
    score: 96,
    category: 'ALIGNED',
    diagnosis:
      'Directly unblocks end-to-end checkout verification for Friday’s MVP milestone.',
    audited: true,
  },
  {
    id: 'tsk-02',
    title: 'Conduct 2 scheduled 20-min beta onboarding interviews & log friction',
    score: 92,
    category: 'ALIGNED',
    diagnosis:
      'Fulfils 2 of 3 required user interviews tied to your Weekly Goal.',
    audited: true,
  },
  {
    id: 'tsk-03',
    title: 'Build custom multi-currency PDF receipt generator with QR codes',
    score: 18,
    category: 'SCOPE_CREEP',
    diagnosis:
      'Unrequested post-MVP feature expansion; defer until core checkout ships.',
    audited: true,
  },
  {
    id: 'tsk-04',
    title: 'Audit and replace 14 sidebar SVG icons with custom stroke weights',
    score: 12,
    category: 'BUSYWORK',
    diagnosis:
      'Low-leverage cosmetic polish that delays critical payment flow testing.',
    audited: true,
  },
  {
    id: 'tsk-05',
    title: 'Resolve Safari mobile viewport overlap on checkout submit CTA',
    score: 88,
    category: 'ALIGNED',
    diagnosis:
      'Prevents conversion drop-off on mobile devices during Friday beta testing.',
    audited: true,
  },
  {
    id: 'tsk-06',
    title: 'Prototype AI-powered upsell recommendation banner for thank-you page',
    score: 21,
    category: 'SCOPE_CREEP',
    diagnosis:
      'Net-new scope outside current sprint; route to Icebox for Week 52 review.',
    audited: true,
  },
];

function makeUnauditedTask(
  id: string,
  title: string,
  ownerRole?: string
): IntakeTask {
  return {
    id,
    title,
    score: null,
    category: 'UNAUDITED',
    diagnosis: 'Awaiting Bouncer scan against your Weekly Goal.',
    audited: false,
    ownerRole,
  };
}

export const MESSY_MORNING_BATCH: IntakeTask[] = [
  makeUnauditedTask(
    'messy-1',
    'Finish idempotency key validation on Stripe checkout endpoint',
    'SYSTEMS ENG'
  ),
  makeUnauditedTask(
    'messy-2',
    'Verify Stripe webhook signature handling in staging checkout flow',
    'SYSTEMS ENG'
  ),
  makeUnauditedTask(
    'messy-3',
    'Wire Stripe Elements card error feedback on mobile checkout sheet',
    'FRONTEND ENG'
  ),
  makeUnauditedTask(
    'messy-4',
    'Synthesize notes from yesterday’s beta user interview #1',
    'PRODUCT DESIGN'
  ),
  makeUnauditedTask(
    'messy-5',
    'Send calendar invites for remaining 2 user interviews before Friday',
    'PRODUCT DESIGN'
  ),
  makeUnauditedTask(
    'messy-6',
    'Run end-to-end Stripe checkout declined-card QA checklist in staging',
    'QA AUDITOR'
  ),
  makeUnauditedTask(
    'messy-7',
    'Record 3-minute checkout MVP walkthrough for Friday user testing',
    'QA AUDITOR'
  ),
  makeUnauditedTask(
    'messy-8',
    'Sign off Stripe Checkout MVP launch readiness checklist before Friday',
    'TEAM LEADER'
  ),
  makeUnauditedTask(
    'messy-8b',
    'Unblock Friday Stripe Checkout webhook dependency between Systems and Frontend',
    'TEAM LEADER'
  ),
  makeUnauditedTask(
    'messy-8c',
    'Review all 3 beta user interview notes and approve final checkout scope',
    'TEAM LEADER'
  ),
  makeUnauditedTask(
    'messy-9',
    'Compare 5 headless CMS options for future changelog blog'
  ),
  makeUnauditedTask(
    'messy-10',
    'Build custom multi-currency PDF receipt generator with QR codes'
  ),
  makeUnauditedTask(
    'messy-11',
    'Refactor entire folder structure to domain-driven modules'
  ),
  makeUnauditedTask(
    'messy-12',
    'Add subtle spring physics micro-animation to navbar dropdown'
  ),
];

export const INITIAL_ICEBOX_SEED: IceboxItemRecord[] = [
  {
    id: '33333333-3333-4333-8333-333333333101',
    workspace_id: DEFAULT_WORKSPACE_ID,
    title: 'Dark mode high-contrast theme switcher',
    bounce_category: 'BUSYWORK',
    alignment_score: 14,
    diagnosis: 'Deferred during W50 Tuesday Gate — cosmetic enhancement.',
    parked_label: 'DEC 04 • 08:45',
    created_at: '2026-12-04T08:45:00.000Z',
  },
  {
    id: '33333333-3333-4333-8333-333333333102',
    workspace_id: DEFAULT_WORKSPACE_ID,
    title: 'Automated Slack webhook digest for failed charges',
    bounce_category: 'SCOPE_CREEP',
    alignment_score: 26,
    diagnosis: 'Deferred during W50 Wednesday Gate — post-launch ops tooling.',
    parked_label: 'DEC 04 • 09:12',
    created_at: '2026-12-04T09:12:00.000Z',
  },
];

export const TEAM_MANIFESTS_SEED: DailyManifestRecord[] = [
  {
    id: '22222222-2222-4222-8222-222222222101',
    workspace_id: DEFAULT_WORKSPACE_ID,
    member_name: 'Maya Lin',
    member_role: 'PRODUCT DESIGN',
    manifest_date: '2026-12-05',
    is_sealed: true,
    sealed_at: '2026-12-05T08:34:00.000Z',
    bounced_count: 4,
    focus_score: 94,
    created_at: '2026-12-05T08:30:00.000Z',
    updated_at: '2026-12-05T08:34:00.000Z',
    slots: [
      {
        id: '44444444-4444-4444-8444-444444444101',
        manifest_id: '22222222-2222-4222-8222-222222222101',
        slot_order: 1,
        task_title: 'Finalize mobile checkout error-state hierarchy',
        alignment_score: 95,
        completed: true,
        proof_url: 'https://www.figma.com/file/nottoday-checkout-error-states',
        proof_note: 'Published mobile error-state frames & handoff specs in Figma.',
        completed_at: '2026-12-05T10:15:00.000Z',
        created_at: '2026-12-05T08:34:00.000Z',
      },
      {
        id: '44444444-4444-4444-8444-444444444102',
        manifest_id: '22222222-2222-4222-8222-222222222101',
        slot_order: 2,
        task_title: 'Co-lead beta user interview #2 with Alex',
        alignment_score: 94,
        completed: true,
        proof_url: 'https://www.loom.com/share/beta-interview-02-notes',
        proof_note: 'Logged 4 checkout friction clips + timestamped takeaways.',
        completed_at: '2026-12-05T11:20:00.000Z',
        created_at: '2026-12-05T08:34:00.000Z',
      },
      {
        id: '44444444-4444-4444-8444-444444444103',
        manifest_id: '22222222-2222-4222-8222-222222222101',
        slot_order: 3,
        task_title: 'QA touch-target spacing on payment sheet',
        alignment_score: 93,
        completed: false,
        created_at: '2026-12-05T08:34:00.000Z',
      },
    ],
  },
  {
    id: '22222222-2222-4222-8222-222222222102',
    workspace_id: DEFAULT_WORKSPACE_ID,
    member_name: 'Rafi Pratama',
    member_role: 'SYSTEMS ENG',
    manifest_date: '2026-12-05',
    is_sealed: true,
    sealed_at: '2026-12-05T08:51:00.000Z',
    bounced_count: 6,
    focus_score: 91,
    created_at: '2026-12-05T08:45:00.000Z',
    updated_at: '2026-12-05T08:51:00.000Z',
    slots: [
      {
        id: '44444444-4444-4444-8444-444444444201',
        manifest_id: '22222222-2222-4222-8222-222222222102',
        slot_order: 1,
        task_title: 'Deploy Postgres connection pooler config to production',
        alignment_score: 92,
        completed: true,
        proof_url: 'https://github.com/acme/checkout/pull/418',
        proof_note: 'Merged PR #418 enabling pooled Postgres connections in prod.',
        completed_at: '2026-12-05T10:42:00.000Z',
        created_at: '2026-12-05T08:51:00.000Z',
      },
      {
        id: '44444444-4444-4444-8444-444444444202',
        manifest_id: '22222222-2222-4222-8222-222222222102',
        slot_order: 2,
        task_title: 'Verify webhook retry backoff on 502 responses',
        alignment_score: 90,
        completed: false,
        created_at: '2026-12-05T08:51:00.000Z',
      },
    ],
  },
  {
    id: '22222222-2222-4222-8222-222222222103',
    workspace_id: DEFAULT_WORKSPACE_ID,
    member_name: 'Sinta Wijaya',
    member_role: 'FRONTEND ENG',
    manifest_date: '2026-12-05',
    is_sealed: true,
    sealed_at: '2026-12-05T09:08:00.000Z',
    bounced_count: 3,
    focus_score: 89,
    created_at: '2026-12-05T09:02:00.000Z',
    updated_at: '2026-12-05T09:08:00.000Z',
    slots: [
      {
        id: '44444444-4444-4444-8444-444444444301',
        manifest_id: '22222222-2222-4222-8222-222222222103',
        slot_order: 1,
        task_title: 'Hook up Stripe Elements card validation feedback',
        alignment_score: 91,
        completed: true,
        proof_url: 'https://github.com/acme/checkout/pull/421',
        proof_note: 'Wired inline card error messages & verified declined test cards.',
        completed_at: '2026-12-05T11:05:00.000Z',
        created_at: '2026-12-05T09:08:00.000Z',
      },
      {
        id: '44444444-4444-4444-8444-444444444302',
        manifest_id: '22222222-2222-4222-8222-222222222103',
        slot_order: 2,
        task_title: 'Eliminate layout shift on order summary drawer',
        alignment_score: 89,
        completed: true,
        proof_url: 'https://github.com/acme/checkout/pull/424',
        proof_note: 'Reserved drawer skeleton height; CLS dropped from 0.14 to 0.00.',
        completed_at: '2026-12-05T11:50:00.000Z',
        created_at: '2026-12-05T09:08:00.000Z',
      },
      {
        id: '44444444-4444-4444-8444-444444444303',
        manifest_id: '22222222-2222-4222-8222-222222222103',
        slot_order: 3,
        task_title: 'Run Lighthouse accessibility pass on checkout route',
        alignment_score: 87,
        completed: false,
        created_at: '2026-12-05T09:08:00.000Z',
      },
    ],
  },
];

export interface ScenarioRoleOption {
  role: string;
  memberName: string;
  summary: string;
  handoffChain: string;
}

export interface MessyMorningScenario {
  id: string;
  label: string;
  tagline: string;
  weeklyObjective: string;
  roles: ScenarioRoleOption[];
  tasks: IntakeTask[];
}

export const MESSY_MORNING_SCENARIOS: MessyMorningScenario[] = [
  {
    id: 'saas-checkout',
    label: 'SaaS Checkout Launch',
    tagline: 'Product & Engineering sprint shipping Stripe Checkout MVP',
    weeklyObjective: DEFAULT_NORTH_STAR,
    roles: [
      {
        role: 'TEAM LEADER',
        memberName: 'Alex Rivera',
        summary: 'Coordinates Friday launch readiness, unblocks dependencies, and reviews proofs.',
        handoffChain: 'Receives all completions & sends team nudges',
      },
      {
        role: 'SYSTEMS ENG',
        memberName: 'Rafi Pratama',
        summary: 'Owns Stripe webhooks, idempotency keys, and Postgres pooler reliability.',
        handoffChain: 'Hands off to Frontend Eng, QA Auditor & Team Leader',
      },
      {
        role: 'FRONTEND ENG',
        memberName: 'Sinta Wijaya',
        summary: 'Wires Stripe Elements validation, mobile payment sheet, and order summary.',
        handoffChain: 'Hands off to QA Auditor, Product Design & Team Leader',
      },
      {
        role: 'PRODUCT DESIGN',
        memberName: 'Maya Lin',
        summary: 'Finalizes mobile checkout error states and runs beta user interviews.',
        handoffChain: 'Hands off to Frontend Eng, QA Auditor & Team Leader',
      },
      {
        role: 'QA AUDITOR',
        memberName: 'Bagas Pratama',
        summary: 'Audits declined-card edge cases and end-to-end staging checkout flows.',
        handoffChain: 'Clears launch sign-off for Team Leader & Frontend Eng',
      },
    ],
    tasks: MESSY_MORNING_BATCH,
  },
  {
    id: 'creator-cohort',
    label: 'Cohort Course Launch',
    tagline: 'Creator education team shipping a 6-lesson paid cohort',
    weeklyObjective:
      'Publish 6-lesson cohort curriculum and enroll 40 paid students before Saturday',
    roles: [
      {
        role: 'TEAM LEADER',
        memberName: 'Arman Hakim',
        summary: 'Oversees Saturday cohort kickoff, 40-student target, and cross-role handoffs.',
        handoffChain: 'Receives all completions & sends team nudges',
      },
      {
        role: 'CURRICULUM',
        memberName: 'Dina Lestari',
        summary: 'Publishes Lesson 5 & 6 walkthrough videos and student workbook exercises.',
        handoffChain: 'Hands off to QA Auditor, Social Media & Community',
      },
      {
        role: 'QA AUDITOR',
        memberName: 'Rama Wijaya',
        summary: 'Audits lesson video playback, workbook links, and paid student checkout.',
        handoffChain: 'Clears launch for Social Media, Community & Team Leader',
      },
      {
        role: 'SOCIAL MEDIA',
        memberName: 'Laras Putri',
        summary: 'Launches 48-hour enrollment reels and lesson previews from published modules.',
        handoffChain: 'Drives incoming waitlist traffic to Community & Team Leader',
      },
      {
        role: 'COMMUNITY',
        memberName: 'Toby Vance',
        summary: 'Hosts live Q&A enrollment sessions and verifies student welcome emails.',
        handoffChain: 'Feeds student questions back to Curriculum & Team Leader',
      },
    ],
    tasks: [
      makeUnauditedTask(
        'crs-01',
        'Record and publish Lesson 5 & 6 walkthrough videos to cohort portal',
        'CURRICULUM'
      ),
      makeUnauditedTask(
        'crs-02',
        'Upload cohort curriculum workbook and exercises before Saturday kickoff',
        'CURRICULUM'
      ),
      makeUnauditedTask(
        'crs-03',
        'Audit Lesson 5 & 6 playback and cohort workbook download links',
        'QA AUDITOR'
      ),
      makeUnauditedTask(
        'crs-04',
        'Verify paid student checkout and automated welcome email delivery',
        'QA AUDITOR'
      ),
      makeUnauditedTask(
        'crs-05',
        'Send launch reminder email to 220 waitlisted students with enrollment link',
        'SOCIAL MEDIA'
      ),
      makeUnauditedTask(
        'crs-06',
        'Publish 48-hour cohort enrollment reels using Lesson 5 preview clips',
        'SOCIAL MEDIA'
      ),
      makeUnauditedTask(
        'crs-07',
        'Host 20-minute live Q&A session to enroll final 10 paid students',
        'COMMUNITY'
      ),
      makeUnauditedTask(
        'crs-08',
        'Review Saturday cohort curriculum readiness and 40-student enrollment tracker',
        'TEAM LEADER'
      ),
      makeUnauditedTask(
        'crs-08b',
        'Unblock Lesson 5 & 6 handoff between Curriculum, QA Auditor, and Social Media',
        'TEAM LEADER'
      ),
      makeUnauditedTask(
        'crs-08c',
        'Approve final Saturday cohort kickoff schedule and student onboarding checklist',
        'TEAM LEADER'
      ),
      makeUnauditedTask(
        'crs-09',
        'Build a custom mobile app and Slack community bot for alumni'
      ),
      makeUnauditedTask(
        'crs-10',
        'Launch a weekly newsletter blog for future alumni referrals'
      ),
      makeUnauditedTask(
        'crs-11',
        'Polish thumbnail font spacing and redesign 12 slide bullet icons'
      ),
      makeUnauditedTask(
        'crs-12',
        'Reorganize raw B-roll video folders by color label'
      ),
    ],
  },
  {
    id: 'coffee-popup',
    label: 'Specialty Coffee Pop-Up',
    tagline: 'Local F&B crew opening Kopi Senja Sunday pop-up stall',
    weeklyObjective:
      'Open Kopi Senja pop-up stall this Sunday and serve 100 paying customers',
    roles: [
      {
        role: 'TEAM LEADER',
        memberName: 'Raka Pratama',
        summary: 'Coordinates Sunday opening readiness across bar, ops, promo, and finance.',
        handoffChain: 'Receives all completions & sends team nudges',
      },
      {
        role: 'HEAD BARISTA',
        memberName: 'Nadia Kusuma',
        summary: 'Dials in espresso recipe, oat milk stock, and Sunday cup packing.',
        handoffChain: 'Hands off menu lock to Ops Lead & Social Media',
      },
      {
        role: 'OPS LEAD',
        memberName: 'Bimo Hartono',
        summary: 'Sets up cashless payment stand, generator power hookup, and ice delivery.',
        handoffChain: 'Hands off hardware readiness to Head Barista & Finance Ops',
      },
      {
        role: 'SOCIAL MEDIA',
        memberName: 'Sari Dewi',
        summary: 'Publishes Sunday stall map pin, menu teasers, and 100-customer promo.',
        handoffChain: 'Drives Sunday foot traffic for Ops Lead & Team Leader',
      },
      {
        role: 'FINANCE OPS',
        memberName: 'Hendra Putra',
        summary: 'Audits cashless payout settlement account and Sunday supplier invoices.',
        handoffChain: 'Confirms settlement readiness to Ops Lead & Team Leader',
      },
    ],
    tasks: [
      makeUnauditedTask(
        'coffee-01',
        'Finalize Kopi Senja espresso dial-in recipe and confirm 15kg oat milk',
        'HEAD BARISTA'
      ),
      makeUnauditedTask(
        'coffee-02',
        'Pack 120 branded cups, lids, and straws for Sunday paying customers',
        'HEAD BARISTA'
      ),
      makeUnauditedTask(
        'coffee-03',
        'Print cashless payment stand and test stall checkout with 3 staff',
        'OPS LEAD'
      ),
      makeUnauditedTask(
        'coffee-04',
        'Confirm Sunday stall generator power hookup and ice delivery',
        'OPS LEAD'
      ),
      makeUnauditedTask(
        'coffee-05',
        'Post Sunday Kopi Senja stall map pin and opening hours on Instagram',
        'SOCIAL MEDIA'
      ),
      makeUnauditedTask(
        'coffee-06',
        'Schedule countdown teaser for Sunday 100 paying customers promo',
        'SOCIAL MEDIA'
      ),
      makeUnauditedTask(
        'coffee-07',
        'Audit cashless payout settlement and Sunday supplier invoices',
        'FINANCE OPS'
      ),
      makeUnauditedTask(
        'coffee-08',
        'Run final Sunday Kopi Senja opening readiness walkthrough with staff',
        'TEAM LEADER'
      ),
      makeUnauditedTask(
        'coffee-08b',
        'Unblock Sunday oat milk stock and cashless stall checkout handoff',
        'TEAM LEADER'
      ),
      makeUnauditedTask(
        'coffee-08c',
        'Approve Sunday Kopi Senja 100-customer opening promo and shift roster',
        'TEAM LEADER'
      ),
      makeUnauditedTask(
        'coffee-09',
        'Design a mobile loyalty app with blockchain reward points'
      ),
      makeUnauditedTask(
        'coffee-10',
        'Compare 6 custom merch tote bag vendors for next quarter'
      ),
      makeUnauditedTask(
        'coffee-11',
        'Iron all staff aprons twice and reorganize storage shelf by color'
      ),
      makeUnauditedTask(
        'coffee-12',
        'Polish menu typography font spacing on backup wall poster'
      ),
    ],
  },
  {
    id: 'mobile-v2',
    label: 'Mobile App v2.0 Release',
    tagline: 'Cross-platform mobile squad shipping iOS & Android v2.0',
    weeklyObjective:
      'Submit iOS & Android v2.0 release build and fix top 2 crash reports by Thursday',
    roles: [
      {
        role: 'TEAM LEADER',
        memberName: 'Rina Kartika',
        summary: 'Coordinates Thursday store submission and unblocks crash regressions.',
        handoffChain: 'Receives all completions & sends team nudges',
      },
      {
        role: 'IOS ENG',
        memberName: 'Kiki Tan',
        summary: 'Patches iOS push crash and uploads TestFlight v2.0 release candidate.',
        handoffChain: 'Hands off TestFlight build to QA Auditor & Release Mgr',
      },
      {
        role: 'ANDROID ENG',
        memberName: 'Arif Nugroho',
        summary: 'Generates signed Android AAB and fixes offline login token refresh.',
        handoffChain: 'Hands off AAB build to QA Auditor & Release Mgr',
      },
      {
        role: 'QA AUDITOR',
        memberName: 'Nia Rahma',
        summary: 'Runs cross-platform crash parity and offline login regression checks.',
        handoffChain: 'Clears store submission for Release Mgr & Team Leader',
      },
      {
        role: 'RELEASE MGR',
        memberName: 'Kevin Lee',
        summary: 'Approves App Store & Play Store v2.0 release notes and staged rollout.',
        handoffChain: 'Confirms final store submission to Team Leader',
      },
    ],
    tasks: [
      makeUnauditedTask(
        'mob-01',
        'Patch null-pointer crash in iOS push notification background handler',
        'IOS ENG'
      ),
      makeUnauditedTask(
        'mob-02',
        'Upload iOS v2.0 release candidate to TestFlight for crash verification',
        'IOS ENG'
      ),
      makeUnauditedTask(
        'mob-03',
        'Upload signed Android v2.0 AAB and submit Play Store review checklist',
        'ANDROID ENG'
      ),
      makeUnauditedTask(
        'mob-04',
        'Verify offline login crash fix across Android & iOS cold restarts',
        'ANDROID ENG'
      ),
      makeUnauditedTask(
        'mob-05',
        'Run smoke test on Android & iOS v2.0 release build push notifications',
        'QA AUDITOR'
      ),
      makeUnauditedTask(
        'mob-06',
        'Approve cross-platform v2.0 crash regression sign-off before Thursday',
        'QA AUDITOR'
      ),
      makeUnauditedTask(
        'mob-07',
        'Draft v2.0 release notes and submit App Store metadata before Thursday',
        'RELEASE MGR'
      ),
      makeUnauditedTask(
        'mob-08',
        'Review final iOS & Android v2.0 release go/no-go checklist by Thursday',
        'TEAM LEADER'
      ),
      makeUnauditedTask(
        'mob-08b',
        'Unblock iOS & Android crash fix handoff between Mobile Eng and QA Auditor',
        'TEAM LEADER'
      ),
      makeUnauditedTask(
        'mob-08c',
        'Approve Thursday App Store & Play Store v2.0 staged release rollout',
        'TEAM LEADER'
      ),
      makeUnauditedTask(
        'mob-09',
        'Build an AI-powered social leaderboard dashboard for v3'
      ),
      makeUnauditedTask(
        'mob-10',
        'Add a referral newsletter widget inside profile settings'
      ),
      makeUnauditedTask(
        'mob-11',
        'Redesign 18 settings SVG icons with custom micro-animation springs'
      ),
      makeUnauditedTask(
        'mob-12',
        'Refactor entire folder structure into clean-architecture layers'
      ),
    ],
  },
  {
    id: 'enterprise-pilot',
    label: 'B2B Enterprise Pilot',
    tagline: 'B2B launch crew onboarding 2 paying enterprise teams',
    weeklyObjective:
      'Onboard 2 paying enterprise pilot teams and keep API uptime above 99.9% this week',
    roles: [
      {
        role: 'TEAM LEADER',
        memberName: 'Dimas Saputra',
        summary: 'Oversees both enterprise pilot kickoffs and 99.9% API SLO readiness.',
        handoffChain: 'Receives all completions & sends team nudges',
      },
      {
        role: 'INFRA LEAD',
        memberName: 'Rafi Pratama',
        summary: 'Configures Postgres pool limits, uptime alerts, and failover load tests.',
        handoffChain: 'Clears infrastructure for Solutions Eng & Team Leader',
      },
      {
        role: 'SOLUTIONS ENG',
        memberName: 'Clara Chen',
        summary: 'Provisions Acme SSO SAML mapping and leads pilot admin onboarding.',
        handoffChain: 'Hands off pilot readiness to Billing Ops & Account Exec',
      },
      {
        role: 'BILLING OPS',
        memberName: 'Fajar Sidik',
        summary: 'Verifies enterprise pilot billing invoices and signed PO approvals.',
        handoffChain: 'Clears contract go-live for Account Exec & Team Leader',
      },
      {
        role: 'ACCOUNT EXEC',
        memberName: 'Dewi Anggraini',
        summary: 'Confirms Friday pilot go-live sign-off with both enterprise sponsors.',
        handoffChain: 'Reports executive sign-off to Team Leader',
      },
    ],
    tasks: [
      makeUnauditedTask(
        'b2b-01',
        'Set up automated API uptime alerts and Postgres connection pool limits',
        'INFRA LEAD'
      ),
      makeUnauditedTask(
        'b2b-02',
        'Run failover load test to keep API uptime above 99.9% during rollout',
        'INFRA LEAD'
      ),
      makeUnauditedTask(
        'b2b-03',
        'Provision SSO SAML credentials for Acme Corp enterprise pilot kickoff',
        'SOLUTIONS ENG'
      ),
      makeUnauditedTask(
        'b2b-04',
        'Run live 30-min onboarding walkthrough with second pilot team admins',
        'SOLUTIONS ENG'
      ),
      makeUnauditedTask(
        'b2b-05',
        'Verify billing invoice setup for both paying enterprise pilot teams',
        'BILLING OPS'
      ),
      makeUnauditedTask(
        'b2b-06',
        'Confirm signed PO approval for both paying enterprise pilot teams',
        'BILLING OPS'
      ),
      makeUnauditedTask(
        'b2b-07',
        'Confirm Friday enterprise pilot go-live sign-off with both sponsors',
        'ACCOUNT EXEC'
      ),
      makeUnauditedTask(
        'b2b-08',
        'Review 99.9% API uptime report and enterprise pilot kickoff status',
        'TEAM LEADER'
      ),
      makeUnauditedTask(
        'b2b-08b',
        'Unblock Acme Corp enterprise pilot SSO SAML handoff between Infra Lead and Solutions Eng',
        'TEAM LEADER'
      ),
      makeUnauditedTask(
        'b2b-08c',
        'Approve Friday paying enterprise pilot go-live sign-off across all teams',
        'TEAM LEADER'
      ),
      makeUnauditedTask(
        'b2b-09',
        'Build a self-serve referral blog and newsletter CMS portal'
      ),
      makeUnauditedTask(
        'b2b-10',
        'Compare 5 enterprise analytics dashboard themes for next year'
      ),
      makeUnauditedTask(
        'b2b-11',
        'Tweak dark mode font spacing and color tokens across internal docs'
      ),
      makeUnauditedTask(
        'b2b-12',
        'Reorganize old sales slide folders by region color label'
      ),
    ],
  },
];

export function pickRandomMessyScenario(
  excludeId?: string | null
): MessyMorningScenario {
  const pool = excludeId
    ? MESSY_MORNING_SCENARIOS.filter((s) => s.id !== excludeId)
    : MESSY_MORNING_SCENARIOS;
  const chosen = pool[Math.floor(Math.random() * pool.length)] ?? MESSY_MORNING_SCENARIOS[0];
  return {
    ...chosen,
    roles: chosen.roles.map((r) => ({ ...r })),
    tasks: chosen.tasks.map((t) => ({ ...t })),
  };
}

const SCOPE_CREEP_KEYWORDS = [
  'multi-currency',
  'pdf',
  'qr',
  'upsell',
  'ai-powered',
  'cms',
  'blog',
  'analytics',
  'dashboard',
  'slack',
  'referral',
  'mobile app',
  'blockchain',
  'loyalty app',
  'merch',
  'newsletter',
];

const BUSYWORK_KEYWORDS = [
  'icon',
  'animation',
  'spring',
  'refactor',
  'folder',
  'dark mode',
  'font',
  'color',
  'spacing',
  'compare',
  'polish',
  'svg',
  'iron',
  'reorganize',
];

export function evaluateTaskAgainstNorthStar(
  title: string,
  northStar: string
): { score: number; category: AuditVerdict; diagnosis: string } {
  const lower = title.toLowerCase();
  const northTokens = northStar
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 3);

  // Critical precedence: check scopeCreepKeywords BEFORE busyworkKeywords
  if (SCOPE_CREEP_KEYWORDS.some((k) => lower.includes(k))) {
    const score = 17 + (title.length % 12);
    return {
      score,
      category: 'SCOPE_CREEP',
      diagnosis:
        'Net-new feature expansion outside your Weekly Goal; route to Icebox.',
    };
  }

  if (BUSYWORK_KEYWORDS.some((k) => lower.includes(k))) {
    const score = 11 + (title.length % 9);
    return {
      score,
      category: 'BUSYWORK',
      diagnosis:
        'Low-leverage aesthetic or structural tinkering; park to protect Friday deadline.',
    };
  }

  const matchesNorthStar = northTokens.some((token) => lower.includes(token));
  if (
    matchesNorthStar ||
    lower.includes('stripe') ||
    lower.includes('checkout') ||
    lower.includes('interview') ||
    lower.includes('user') ||
    lower.includes('fix') ||
    lower.includes('bug')
  ) {
    const score = 86 + (title.length % 12);
    return {
      score,
      category: 'ALIGNED',
      diagnosis:
        'High-leverage execution directly advancing your Weekly Goal.',
    };
  }

  const fallbackScore = 24 + (title.length % 10);
  return {
    score: fallbackScore,
    category: 'SCOPE_CREEP',
    diagnosis:
      'Insufficient alignment with this week’s primary milestone; defer to Icebox.',
  };
}

function buildScenarioManifest(
  id: string,
  memberName: string,
  memberRole: string,
  bouncedCount: number,
  slots: Array<{ title: string; score: number; completed: boolean; proofNote?: string }>
): DailyManifestRecord {
  const now = new Date().toISOString();
  return {
    id,
    workspace_id: DEFAULT_WORKSPACE_ID,
    member_name: memberName,
    member_role: memberRole,
    manifest_date: now.slice(0, 10),
    is_sealed: true,
    sealed_at: now,
    bounced_count: bouncedCount,
    focus_score: 92,
    created_at: now,
    updated_at: now,
    slots: slots.map((s, idx) => ({
      id: `${id}-slot-${idx + 1}`,
      manifest_id: id,
      slot_order: (idx + 1) as 1 | 2 | 3,
      task_title: s.title,
      alignment_score: s.score,
      completed: s.completed,
      proof_note: s.proofNote ?? null,
      completed_at: s.completed ? now : null,
      created_at: now,
    })),
  };
}

/**
 * Returns scenario-matched teammate manifests so Team Check-In, Step 2 claim badges,
 * and Smart Overlap Detector stay 100% cohesive with whichever scenario + role is active.
 * Pass `excludeRole` to omit the role the user chose to play so only the OTHER roles are simulated.
 */
export function getScenarioTeamManifests(
  scenarioId: string,
  excludeRole?: string | null
): DailyManifestRecord[] {
  let allRoles: DailyManifestRecord[];

  if (scenarioId === 'coffee-popup') {
    allRoles = [
      buildScenarioManifest('team-coffee-0', 'Raka Pratama', 'TEAM LEADER', 3, [
        {
          title: 'Lock Sunday Kopi Senja booth layout and staff shift roster',
          score: 94,
          completed: true,
          proofNote: 'Confirmed 4-person Sunday shift schedule & venue check-in pass.',
        },
        {
          title: 'Run final Sunday Kopi Senja opening readiness walkthrough with staff',
          score: 92,
          completed: false,
        },
      ]),
      buildScenarioManifest('team-coffee-1', 'Nadia Kusuma', 'HEAD BARISTA', 4, [
        {
          title: 'Calibrate espresso dial-in recipe and taste-test oat milk latte batch',
          score: 95,
          completed: true,
          proofNote: 'Dialed 18g in / 36g out in 27s; oat milk microfoam holds clean.',
        },
        {
          title: 'Confirm 15kg oat milk and coffee bean delivery with supplier',
          score: 92,
          completed: false,
        },
      ]),
      buildScenarioManifest('team-coffee-2', 'Bimo Hartono', 'OPS LEAD', 3, [
        {
          title: 'Test cashless payment stand and receipt printer with venue Wi-Fi',
          score: 94,
          completed: true,
          proofNote: 'Verified 3 test payments under 4 seconds on backup hotspot.',
        },
        {
          title: 'Confirm Sunday stall generator power hookup and ice delivery',
          score: 90,
          completed: false,
        },
      ]),
      buildScenarioManifest('team-coffee-3', 'Sari Dewi', 'SOCIAL MEDIA', 2, [
        {
          title: 'Publish Sunday pop-up menu cards and venue map story teaser',
          score: 91,
          completed: false,
        },
        {
          title: 'Schedule countdown teaser for Sunday 100 paying customers promo',
          score: 89,
          completed: false,
        },
      ]),
      buildScenarioManifest('team-coffee-4', 'Hendra Putra', 'FINANCE OPS', 2, [
        {
          title: 'Audit cashless payout settlement account and Sunday supplier invoices',
          score: 92,
          completed: false,
        },
      ]),
    ];
  } else if (scenarioId === 'mobile-v2') {
    allRoles = [
      buildScenarioManifest('team-mobile-0', 'Rina Kartika', 'TEAM LEADER', 3, [
        {
          title: 'Unblock Apple & Google store reviewer test account credentials',
          score: 94,
          completed: true,
          proofNote: 'Shared fresh demo credentials for both App Store & Play review teams.',
        },
        {
          title: 'Review final iOS & Android v2.0 release go/no-go checklist by Thursday',
          score: 92,
          completed: false,
        },
      ]),
      buildScenarioManifest('team-mobile-1', 'Kiki Tan', 'IOS ENG', 5, [
        {
          title: 'Patch null-pointer crash in iOS push notification background handler',
          score: 95,
          completed: true,
          proofNote: 'Zero crashes across 50 background push cycles in Instruments.',
        },
        {
          title: 'Upload iOS v2.0 release candidate to TestFlight for crash verification',
          score: 92,
          completed: false,
        },
      ]),
      buildScenarioManifest('team-mobile-2', 'Arif Nugroho', 'ANDROID ENG', 3, [
        {
          title: 'Generate signed Android v2.0 AAB and run Play Store pre-launch report',
          score: 95,
          completed: true,
          proofNote: 'Uploaded build 204 to internal track with 0 policy warnings.',
        },
        {
          title: 'Verify offline login crash fix across Android & iOS cold restarts',
          score: 90,
          completed: false,
        },
      ]),
      buildScenarioManifest('team-mobile-3', 'Nia Rahma', 'QA AUDITOR', 4, [
        {
          title: 'Run smoke test on Android & iOS v2.0 release build push notifications',
          score: 93,
          completed: false,
        },
        {
          title: 'Approve cross-platform v2.0 crash regression sign-off before Thursday',
          score: 91,
          completed: false,
        },
      ]),
      buildScenarioManifest('team-mobile-4', 'Kevin Lee', 'RELEASE MGR', 2, [
        {
          title: 'Draft v2.0 release notes and submit App Store metadata before Thursday',
          score: 91,
          completed: false,
        },
      ]),
    ];
  } else if (scenarioId === 'enterprise-pilot') {
    allRoles = [
      buildScenarioManifest('team-ent-0', 'Dimas Saputra', 'TEAM LEADER', 3, [
        {
          title: 'Align Acme Corp & Globex pilot milestones with engineering and AE',
          score: 94,
          completed: true,
          proofNote: 'Locked Friday 14:00 joint pilot kickoff call with both sponsors.',
        },
        {
          title: 'Review 99.9% API uptime report and enterprise pilot kickoff status',
          score: 92,
          completed: false,
        },
      ]),
      buildScenarioManifest('team-ent-1', 'Rafi Pratama', 'INFRA LEAD', 4, [
        {
          title: 'Configure Postgres connection pool limits and API uptime alerts',
          score: 94,
          completed: true,
          proofNote: 'PagerDuty threshold set at 99.9% SLO with auto-failover check.',
        },
        {
          title: 'Run failover load test to keep API uptime above 99.9% during rollout',
          score: 91,
          completed: false,
        },
      ]),
      buildScenarioManifest('team-ent-2', 'Clara Chen', 'SOLUTIONS ENG', 3, [
        {
          title: 'Provision SSO SAML credentials for Acme Corp enterprise pilot kickoff',
          score: 95,
          completed: true,
          proofNote: 'Verified Okta SAML login flow for 2 admin test accounts.',
        },
        {
          title: 'Run live 30-min onboarding walkthrough with second pilot team admins',
          score: 92,
          completed: false,
        },
      ]),
      buildScenarioManifest('team-ent-3', 'Fajar Sidik', 'BILLING OPS', 2, [
        {
          title: 'Verify billing invoice setup for both paying enterprise pilot teams',
          score: 90,
          completed: false,
        },
        {
          title: 'Confirm signed PO approval for both paying enterprise pilot teams',
          score: 89,
          completed: false,
        },
      ]),
      buildScenarioManifest('team-ent-4', 'Dewi Anggraini', 'ACCOUNT EXEC', 2, [
        {
          title: 'Confirm Friday enterprise pilot go-live sign-off with both sponsors',
          score: 91,
          completed: false,
        },
      ]),
    ];
  } else if (scenarioId === 'creator-cohort') {
    allRoles = [
      buildScenarioManifest('team-course-0', 'Arman Hakim', 'TEAM LEADER', 3, [
        {
          title: 'Approve cohort pricing tier and 40-student enrollment cap in portal',
          score: 95,
          completed: true,
          proofNote: 'Confirmed early-bird seat counter & Saturday kickoff agenda.',
        },
        {
          title: 'Review Saturday cohort curriculum readiness and 40-student enrollment tracker',
          score: 92,
          completed: false,
        },
      ]),
      buildScenarioManifest('team-course-1', 'Dina Lestari', 'CURRICULUM', 4, [
        {
          title: 'Upload cohort curriculum workbook and exercises before Saturday kickoff',
          score: 95,
          completed: true,
          proofNote: 'Published Notion workbook + Lesson 1-4 templates in portal.',
        },
        {
          title: 'Record and publish Lesson 5 & 6 walkthrough videos to cohort portal',
          score: 93,
          completed: false,
        },
      ]),
      buildScenarioManifest('team-course-2', 'Rama Wijaya', 'QA AUDITOR', 3, [
        {
          title: 'Audit Lesson 5 & 6 playback and cohort workbook download links',
          score: 92,
          completed: false,
        },
      ]),
      buildScenarioManifest('team-course-3', 'Laras Putri', 'SOCIAL MEDIA', 3, [
        {
          title: 'Publish 48-hour cohort enrollment reels using Lesson 5 preview clips',
          score: 90,
          completed: false,
        },
      ]),
      buildScenarioManifest('team-course-4', 'Toby Vance', 'COMMUNITY', 2, [
        {
          title: 'Verify paid student checkout and automated welcome email delivery',
          score: 94,
          completed: true,
          proofNote: 'Tested paid enrollment flow; welcome email arrived in 3s.',
        },
        {
          title: 'Host 20-minute live Q&A session to enroll final 10 paid students',
          score: 91,
          completed: false,
        },
      ]),
    ];
  } else {
    allRoles = [
      buildScenarioManifest('team-saas-0', 'Alex Rivera', 'TEAM LEADER', 4, [
        {
          title: 'Lock Friday Stripe Checkout MVP launch criteria with Design & Eng',
          score: 95,
          completed: true,
          proofNote: 'Signed off 3-slot scope boundary; deferred PDF receipts to W52.',
        },
        {
          title: 'Sign off Stripe Checkout MVP launch readiness checklist before Friday',
          score: 92,
          completed: false,
        },
      ]),
      ...TEAM_MANIFESTS_SEED.map((m) => ({
        ...m,
        slots: m.slots.map((s) => ({ ...s })),
      })),
      buildScenarioManifest('team-saas-4', 'Bagas Pratama', 'QA AUDITOR', 3, [
        {
          title: 'Run end-to-end Stripe checkout declined-card QA checklist in staging',
          score: 92,
          completed: false,
        },
      ]),
    ];
  }

  const normalizedExclude = excludeRole?.trim().toUpperCase();
  if (!normalizedExclude) {
    return allRoles;
  }

  return allRoles.filter(
    (m) => m.member_role.trim().toUpperCase() !== normalizedExclude
  );
}

/**
 * Builds a role-tailored Morning Dump for Demo Mode:
 * - Pulls the chosen role's own 3-4 dedicated tasks (merging scenario tasks + that role's manifest slots)
 * - Keeps 3 cross-role teammate tasks so Step 2 still demonstrates Taken/Related & Done badges
 * - Includes the scenario's 4 distractions (SCOPE_CREEP & BUSYWORK) for the AI Bouncer to catch
 */
export function getScenarioTasksForRole(
  scenarioId: string,
  chosenRole?: string | null
): IntakeTask[] {
  const scenario =
    MESSY_MORNING_SCENARIOS.find((s) => s.id === scenarioId) ??
    MESSY_MORNING_SCENARIOS[0];
  const roleUpper = chosenRole?.trim().toUpperCase();
  if (!roleUpper) {
    return scenario.tasks.map((t) => ({ ...t }));
  }

  const seenTitles = new Set<string>();
  const myRoleTasks: IntakeTask[] = [];

  const pushUnique = (target: IntakeTask[], task: IntakeTask) => {
    const key = task.title.trim().toLowerCase();
    if (!key || seenTitles.has(key)) return;
    seenTitles.add(key);
    target.push({ ...task });
  };

  // 1. Add scenario tasks explicitly owned by this role
  for (const t of scenario.tasks) {
    if (t.ownerRole?.trim().toUpperCase() === roleUpper) {
      pushUnique(myRoleTasks, t);
    }
  }

  // 2. Also pull this role's own dedicated slots from the full 5-role scenario team
  const fullTeam = getScenarioTeamManifests(scenario.id);
  const myManifest = fullTeam.find(
    (m) => m.member_role.trim().toUpperCase() === roleUpper
  );
  if (myManifest) {
    for (const slot of myManifest.slots) {
      pushUnique(myRoleTasks, {
        id: `role-${scenario.id}-${slot.id}`,
        title: slot.task_title,
        score: null,
        category: 'UNAUDITED',
        diagnosis: 'Awaiting Bouncer scan against your Weekly Goal.',
        audited: false,
        ownerRole: roleUpper,
      });
    }
  }

  // 3. Add up to 3 aligned tasks from other roles for specialist roles
  // (Team Leader only sees their own review/sign-off tasks + distractions, never specialist execution tasks)
  const crossRoleTasks: IntakeTask[] = [];
  if (roleUpper !== 'TEAM LEADER') {
    for (const t of scenario.tasks) {
      if (crossRoleTasks.length >= 3) break;
      if (t.ownerRole && t.ownerRole.trim().toUpperCase() !== roleUpper) {
        pushUnique(crossRoleTasks, t);
      }
    }
  }

  // 4. Add the 4 distractions (tasks without ownerRole)
  const distractions: IntakeTask[] = [];
  for (const t of scenario.tasks) {
    if (!t.ownerRole) {
      pushUnique(distractions, t);
    }
  }

  return [...myRoleTasks.slice(0, 4), ...crossRoleTasks, ...distractions];
}
